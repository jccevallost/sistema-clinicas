import { PortalPhone } from './application/portal-phone';
import { createHash, timingSafeEqual } from 'node:crypto';
import {
  Body,
  Controller,
  Get,
  Headers,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { ClinicConfig } from '../../common/config/clinic-config';
import { Throttle } from '@nestjs/throttler';
import { effectiveGrant } from '@dental/domain';
import { addDays, localDay, type PracticeData } from '@dental/shared';
import { z } from 'zod';
import { PrismaService } from '../../common/database/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { AppError } from '../../common/http/app-error';
import { currentTenant } from '../../common/tenancy/tenant-context';
import { Public, RequirePermission } from '../identity/decorators';
import {
  activeClinic,
  available,
  lockSchedule,
  publicContext,
  signBooking,
  type Slot,
} from './booking';
import { managementToken } from './booking';
import { BookingController } from './booking.controller';
import { AdTags, recordTouch, attachTouch } from './marketing';
import { MarketingController } from './marketing.controller';
import { candidates } from './reactivation';
import { OutreachService } from './outreach.service';

const Inbound = z.object({
  channel: z.enum(['WhatsApp', 'Instagram', 'Messenger']),
  siteId: z.uuid().optional(),
  contactId: z.string().trim().min(1).max(120),
  name: z.string().trim().min(1).max(80),
  text: z.string().trim().min(1).max(1200),
  eventId: z.string().min(1).max(160),
  adTags: AdTags.optional(),
  trackingConsent: z.boolean().optional(),
});
type Inbound = z.infer<typeof Inbound>;
type Message = { at: string; input: string; reply: string; eventId: string };
type Thread = {
  offer?: { slot: Slot; expires: number };
  bookedId?: string;
  touchId?: string;
  name: string;
  channel: string;
  human: boolean;
  urgent: boolean;
  patientId?: string;
  memo: string;
  messages: Message[];
  period: 'morning' | 'afternoon' | 'any';
  demo: boolean;
};
const Tracking = z.object({
  status: z.enum(['OPEN', 'REVIEW', 'PAUSED', 'CLOSED', 'OPT_OUT']),
  reason: z.enum([
    'Sin respuesta registrada',
    'Costo',
    'Horario',
    'Cambio de clínica',
    'Tratamiento finalizado',
    'Prefiere no recibir mensajes',
    'Otro',
  ]),
  note: z.string().trim().max(400),
});
const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
function canManageContact(write = false) {
  const ctx = currentTenant();
  return [
    write ? ('schedule:write' as const) : ('schedule:read' as const),
    'patient:read_demographics' as const,
  ].every((permission) => {
    const grant = effectiveGrant(ctx.role, permission, ctx.permissionsOverride);
    return grant?.scope === 'ALL' || grant?.scope === 'SITE';
  });
}
function fullAccess(write = false) {
  if (!canManageContact(write))
    throw new AppError(
      403,
      'CONTACT_SCOPE',
      'La bandeja de recepción requiere acceso a la agenda completa y a los datos de contacto.',
    );
  return currentTenant();
}
function portal(id: string, origin = '', extra = '') {
  return origin + '/reservar/' + id + extra;
}
export function interest(text: string) {
  const s = normalize(text);
  if (/urgenc|emergenc|sangr|golpe|trauma|respirar|hinchaz|dolor fuerte/.test(s)) return 'urgent';
  if (/no (me )?(escrib|contact)|no quiero (mensajes|recibir)|dame de baja|\bstop\b/.test(s))
    return 'stop';
  if (/persona|humano|recepcion|asesor|doctor me llam/.test(s)) return 'human';
  if (/reprogram|confirm|cambiar mi cita|mover mi cita|cancelar/.test(s)) return 'manage';
  if (/disponib|agenda|reserv|hora|turno|cita|mañana|manana|tarde|temprano/.test(s)) return 'book';
  return 'other';
}

@Controller('contact')
export class ContactController {
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditService,
    private readonly config: ClinicConfig,
    private readonly outreach: OutreachService,
  ) {}
  @Get('status')
  @RequirePermission('schedule:read')
  async status() {
    const ctx = currentTenant();
    const fullAccess = canManageContact();
    const urgent = fullAccess
      ? await this.db.tenant((tx) =>
          tx.engagementEntry.count({
            where: {
              kind: 'THREAD',
              AND: [
                { data: { path: ['urgent'], equals: true } },
                { data: { path: ['demo'], equals: false } },
              ],
            },
          }),
        )
      : 0;
    return {
      ...this.outreach.status(ctx.clinicId),
      fullAccess,
      urgent,
      ownId: ctx.membershipId,
      ownSchedule:
        effectiveGrant(ctx.role, 'schedule:write', ctx.permissionsOverride)?.scope === 'OWN',
    };
  }
  @Get('workspace')
  @RequirePermission('schedule:read')
  workspace() {
    const ctx = fullAccess();
    return this.db.tenant(async (tx) => {
      const [threads, rows, reminders] = await Promise.all([
        tx.engagementEntry.findMany({
          where: { kind: 'THREAD' },
          orderBy: { updatedAt: 'desc' },
          take: 200,
          select: { id: true, data: true, updatedAt: true },
        }),
        candidates(tx),
        tx.engagementEntry.findMany({
          where: { kind: 'APPOINTMENT_REMINDER' },
          orderBy: { updatedAt: 'desc' },
          take: 20,
          select: { id: true, updatedAt: true, data: true },
        }),
      ]);
      await this.audit.record(tx, {
        action: 'READ',
        entity: 'contact.workspace',
        diff: { threads: threads.length, patients: rows.length },
      });
      return {
        threads,
        reminders: reminders.map((r) => {
          const { state, patientId, appointmentId } = r.data as {
            state: string;
            patientId: string;
            appointmentId: string;
          };
          return { id: r.id, updatedAt: r.updatedAt, state, patientId, appointmentId };
        }),
        patients: rows.map(({ phone: _phone, firstName: _name, campaignKey: _key, ...r }) => r),
        clinicId: ctx.clinicId,
      };
    });
  }
  @Put('tracking/:patientId')
  @RequirePermission('schedule:write')
  track(@Param('patientId', ParseUUIDPipe) patientId: string, @Body() body: unknown) {
    const ctx = fullAccess(true),
      data = Tracking.parse(body);
    return this.db.tenant(async (tx) => {
      if (!(await tx.patient.findFirst({ where: { id: patientId, deletedAt: null } })))
        throw new AppError(404, 'NOT_FOUND', 'Paciente no encontrado.');
      const key = { clinicId: ctx.clinicId, kind: 'TRACK', key: patientId };
      await tx.engagementEntry.upsert({
        where: { clinicId_kind_key: key },
        create: { ...key, data },
        update: { data },
      });
      if (data.status === 'OPT_OUT') await this.revoke(tx, ctx.clinicId, patientId);
      await this.audit.record(tx, {
        action: 'UPDATE',
        entity: 'reactivation.tracking',
        patientId,
        diff: { status: data.status, reason: data.reason },
      });
      return { saved: true };
    });
  }
  @Post('simulate')
  @RequirePermission('schedule:write')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  simulate(@Body() body: unknown) {
    const ctx = fullAccess(true);
    return this.respond(ctx.clinicId, Inbound.parse(body), true);
  }
  @Public()
  @Post('manychat')
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  manychat(@Headers('authorization') authorization: string | undefined, @Body() body: unknown) {
    const secret = this.config.get<string>('MANYCHAT_BRIDGE_SECRET'),
      clinicId = this.config.get<string>('CHANNEL_CLINIC_ID');
    if (
      !clinicId ||
      !secret ||
      !this.outreach.status(clinicId).manychat ||
      !authorization ||
      !timingSafeEqual(
        createHash('sha256').update(authorization).digest(),
        createHash('sha256')
          .update('Bearer ' + secret)
          .digest(),
      )
    )
      throw new AppError(403, 'BRIDGE_DISABLED', 'Canal no disponible.');
    return this.respond(clinicId, Inbound.parse(body), false);
  }

  private async revoke(
    tx: Parameters<Parameters<PrismaService['tenant']>[0]>[0],
    clinicId: string,
    patientId: string,
  ) {
    await tx.patient.update({ where: { id: patientId }, data: { marketingOptIn: false } });
    await tx.dataConsent.create({
      data: {
        clinicId,
        patientId,
        kind: 'MARKETING',
        granted: false,
        revokedAt: new Date(),
        scope: { source: 'centro-contacto' },
      },
    });
  }

  @Put('thread/:id')
  @RequirePermission('schedule:write')
  updateThread(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const ctx = fullAccess(true),
      dto = z
        .object({
          memo: z.string().trim().max(500),
          human: z.boolean(),
          patientId: z.uuid().nullable(),
          verified: z.boolean(),
          revision: z.string(),
        })
        .parse(body);
    return this.db.tenant(async (tx) => {
      const row = await tx.engagementEntry.findFirst({ where: { kind: 'THREAD', id } });
      if (!row) throw new AppError(404, 'NOT_FOUND', 'Conversación no encontrada.');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${ctx.clinicId + ':' + row.key},0))`;
      const fresh = await tx.engagementEntry.findUniqueOrThrow({ where: { id } }),
        d = fresh.data as unknown as Thread;
      if (fresh.updatedAt.toISOString() !== dto.revision)
        throw new AppError(
          409,
          'THREAD_CHANGED',
          'Llegó un mensaje nuevo. Abra de nuevo la conversación.',
        );
      if (
        dto.patientId &&
        d.patientId !== dto.patientId &&
        (!dto.verified ||
          !(await tx.patient.findFirst({
            where: { id: dto.patientId, deletedAt: null, status: 'ACTIVE' },
          })))
      )
        throw new AppError(
          400,
          'VERIFY_CONTACT',
          'Verifique la identidad del contacto antes de vincularlo.',
        );
      if (d.touchId && dto.patientId && dto.verified && !d.demo)
        await attachTouch(tx, d.touchId, dto.patientId);
      const { patientId: _prior, ...rest } = d;
      if (d.patientId !== dto.patientId) {
        delete rest.offer;
        delete rest.bookedId;
      }
      await tx.engagementEntry.update({
        where: { id },
        data: {
          data: {
            ...rest,
            ...(dto.patientId ? { patientId: dto.patientId } : {}),
            memo: dto.memo,
            human: dto.human,
            urgent: dto.human && d.urgent,
          },
        },
      });
      await this.audit.record(tx, {
        action: 'UPDATE',
        entity: 'contact.thread',
        entityId: id,
        patientId: dto.patientId,
        diff: { human: dto.human, linkChanged: d.patientId !== dto.patientId },
      });
      return { saved: true };
    });
  }

  private async respond(clinicId: string, input: Inbound, demo: boolean) {
    const legacyKey = createHash('sha256')
      .update(JSON.stringify([demo, input.channel, input.contactId]))
      .digest('hex');
    const origin = demo ? '' : this.config.getOrThrow<string>('PATIENT_BOOKING_ORIGIN');
    const classifier = interest(input.text);
    const intent = classifier === 'other' ? await this.modelIntent(input.text) : classifier;
    return this.db.tenant(async (tx) => {
      const clinic = await activeClinic(tx, clinicId);
      const scope = demo ? currentTenant().branches?.scope : input.siteId;
      const site = await tx.site.findFirst({
        where: { status: 'ACTIVE', id: scope && scope !== 'all' ? scope : undefined },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      if (!site) throw new AppError(400, 'SITE_INVALID', 'Seleccione una sucursal activa.');
      await tx.$executeRaw`SELECT set_config('app.site_scope',${site.id},true)`;
      const prior = await tx.engagementEntry.findFirst({
        where: { kind: 'THREAD', key: legacyKey },
      });
      const key = prior
        ? legacyKey
        : createHash('sha256')
            .update(site.id + ':' + legacyKey)
            .digest('hex');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${clinicId + ':' + key},0))`;
      const where = { clinicId, kind: 'THREAD', key };
      const row = await tx.engagementEntry.findUnique({ where: { clinicId_kind_key: where } });
      const thread: Thread = row
        ? (row.data as unknown as Thread)
        : {
            name: input.name,
            channel: input.channel,
            human: false,
            urgent: false,
            memo: '',
            messages: [],
            period: 'any',
            demo,
          };
      const receiptKey = {
        clinicId,
        kind: 'INBOUND_RECEIPT',
        key: createHash('sha256')
          .update(key + ':' + input.eventId)
          .digest('hex'),
      };
      const receipt = await tx.engagementEntry.findUnique({
        where: { clinicId_kind_key: receiptKey },
      });
      if (receipt) return receipt.data;
      const ref = input.text.match(/\bRef\. ([a-f0-9-]{36})\b/i)?.[1]?.toLowerCase();
      if (ref && !demo) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${clinicId + ':handoff:' + ref},0))`;
        const hand = await tx.engagementEntry.findFirst({
          where: { kind: 'AD_HANDOFF', key: ref },
        });
        if (hand) {
          const d = hand.data as {
            tags: z.infer<typeof AdTags>;
            expires: number;
            claimed?: string;
            click?: string;
          };
          if (d.expires > Date.now() && !d.claimed) {
            const touch = await recordTouch(tx, clinicId, 'handoff:' + ref, d.tags, {
              thread: key,
              ...(thread.patientId ? { patientId: thread.patientId } : {}),
            });
            if (touch) thread.touchId = touch.id;
            await tx.engagementEntry.update({
              where: { id: hand.id },
              data: { data: { ...d, claimed: key } },
            });
          }
        }
      }
      if (input.trackingConsent && !demo && input.adTags && !ref) {
        const touch = await recordTouch(tx, clinicId, key + ':' + input.eventId, input.adTags, {
          thread: key,
          ...(thread.patientId ? { patientId: thread.patientId } : {}),
        });
        if (touch) thread.touchId = touch.id;
      }
      const s = normalize(input.text),
        today = localDay(new Date(), site.timezone);
      if (/por la tarde|las tardes|despues de mediodia/.test(s)) thread.period = 'afternoon';
      if (/por la manana|las mananas|temprano/.test(s)) thread.period = 'morning';
      if (/cualquier hora|sin preferencia/.test(s)) thread.period = 'any';
      let reply: string,
        link = '';
      if (intent === 'stop') {
        thread.human = true;
        if (thread.patientId && !demo) await this.revoke(tx, clinicId, thread.patientId);
        reply =
          'Registramos tu solicitud de baja. Recepción revisará tus preferencias de contacto.';
      } else if (intent === 'urgent') {
        thread.human = true;
        thread.urgent = true;
        reply =
          'Tu mensaje quedó marcado como prioritario para recepción. Si hay peligro inmediato, contacta a los servicios de emergencia de tu localidad.';
      } else if (
        !demo &&
        !thread.human &&
        thread.patientId &&
        thread.offer &&
        /^(?:si[, ]+)?(?:reservar|confirmar reserva|confirmo reserva)[.! ]*$/.test(s)
      ) {
        const { slot, expires } = thread.offer;
        delete thread.offer;
        await lockSchedule(tx, clinicId);
        const valid =
          expires > Date.now() &&
          (
            await available(tx, clinicId, localDay(new Date(slot.startsAt)), {
              at: slot.startsAt,
              memberId: slot.memberId,
            })
          ).some(
            (o) =>
              o.startsAt === slot.startsAt &&
              o.minutes === slot.minutes &&
              o.chairId === slot.chairId,
          );
        const person = await tx.patient.findFirst({
          where: { id: thread.patientId, status: 'ACTIVE', deletedAt: null },
        });
        const other = await tx.practiceRecord.findMany({
          where: { patientId: thread.patientId, kind: 'APPOINTMENT', deletedAt: null },
        });
        const clash = other.some((r) => {
          const a = r.data as PracticeData['APPOINTMENT'];
          return (
            !['CANCELLED', 'NO_SHOW'].includes(a.status) &&
            Date.parse(a.startsAt) < Date.parse(slot.startsAt) + slot.minutes * 60000 &&
            Date.parse(slot.startsAt) < Date.parse(a.startsAt) + a.minutes * 60000
          );
        });
        if (!valid || !person || clash)
          reply =
            'Ese turno ya no se puede reservar. Escribe «buscar cita» para consultar los horarios actuales.';
        else {
          const a = await tx.practiceRecord.create({
            data: {
              clinicId,
              patientId: person.id,
              memberId: slot.memberId,
              kind: 'APPOINTMENT',
              data: {
                chairId: slot.chairId,
                startsAt: slot.startsAt,
                minutes: slot.minutes,
                status: 'CONFIRMED',
                reason: 'Consulta dental',
                recallDays: 0,
                notes: 'Reserva confirmada por el paciente en ' + input.channel,
              },
            },
          });
          thread.bookedId = a.id;
          link = portal(
            clinicId,
            origin,
            '#c=' +
              managementToken(
                this.config.getOrThrow('BOOKING_LINK_SECRET'),
                clinicId,
                a.id,
                slot.startsAt,
              ),
          );
          await this.audit.record(tx, {
            action: 'CREATE',
            entity: 'practice.APPOINTMENT',
            entityId: a.id,
            patientId: person.id,
            override: { clinicId },
            diff: { source: input.channel, status: 'CONFIRMED' },
          });
          reply =
            'Tu cita quedó confirmada. Puedes ver la hora o reprogramarla desde tu enlace privado: ' +
            link;
        }
      } else if (
        !demo &&
        !thread.human &&
        intent === 'manage' &&
        thread.bookedId &&
        thread.patientId
      ) {
        const a = await tx.practiceRecord.findFirst({
          where: {
            id: thread.bookedId,
            patientId: thread.patientId,
            kind: 'APPOINTMENT',
            deletedAt: null,
          },
        });
        const d = a?.data as PracticeData['APPOINTMENT'] | undefined;
        if (
          a &&
          d &&
          ['PENDING', 'CONFIRMED'].includes(d.status) &&
          Date.parse(d.startsAt) > Date.now()
        ) {
          link = portal(
            clinicId,
            origin,
            '#c=' +
              managementToken(
                this.config.getOrThrow('BOOKING_LINK_SECRET'),
                clinicId,
                a.id,
                d.startsAt,
              ),
          );
          reply = 'Gestiona la cita que reservaste en este chat desde tu enlace privado: ' + link;
        } else {
          thread.human = true;
          reply = 'Recepción revisará la cita que deseas modificar.';
        }
      } else if (thread.human || intent === 'human' || intent === 'manage') {
        thread.human = true;
        reply =
          intent === 'manage'
            ? 'Puedes confirmar o cambiar la hora desde tu enlace privado de cita. Recepción tiene tu solicitud si necesitas recuperarlo.'
            : 'Tu mensaje está en la bandeja de recepción para que el equipo continúe la conversación.';
      } else if (
        intent === 'book' ||
        (intent === 'other' && thread.messages.length > 0 && /^(si|vale|ok|dale)\b/.test(s))
      ) {
        const target = /\bmanana\b/.test(s) && !/por la manana/.test(s) ? addDays(today, 1) : today;
        const dates = [target, ...Array.from({ length: 6 }, (_, i) => addDays(target, i + 1))];
        let pick;
        for (const day of dates) {
          const choices = await available(tx, clinicId, day);
          pick = choices.find((c) => {
            const h = Number(
              new Intl.DateTimeFormat('en-GB', {
                timeZone: c.timezone,
                hour: '2-digit',
              }).format(new Date(c.startsAt)),
            );
            return thread.period === 'any' || (thread.period === 'morning' ? h < 12 : h >= 12);
          });
          if (pick) break;
        }
        if (pick) {
          if (thread.patientId && !demo)
            thread.offer = { slot: pick, expires: Date.now() + 15 * 60000 };
          let invitation = '';
          if (thread.patientId && !demo)
            invitation =
              '#i=' +
              signBooking(this.config.getOrThrow('BOOKING_LINK_SECRET'), {
                clinicId,
                id: thread.patientId,
                kind: 'invitation',
                exp: Date.now() + 86400000,
              });
          link = portal(
            clinicId,
            origin,
            '?day=' +
              localDay(new Date(pick.startsAt)) +
              '&member=' +
              pick.memberId +
              '&time=' +
              encodeURIComponent(pick.startsAt) +
              (thread.touchId
                ? '&ref=' +
                  signBooking(this.config.getOrThrow('BOOKING_LINK_SECRET'), {
                    clinicId,
                    id: thread.touchId,
                    kind: 'touch',
                    exp: Date.now() + 14 * 86400000,
                  })
                : '') +
              invitation,
          );
          const label = new Intl.DateTimeFormat('es-EC', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            hour: '2-digit',
            minute: '2-digit',
            timeZone: pick.timezone,
          }).format(new Date(pick.startsAt));
          reply =
            'Hay disponibilidad el ' +
            label +
            ' con ' +
            pick.doctor +
            ' en ' +
            pick.site +
            '. ' +
            (thread.patientId && !demo
              ? 'Responde RESERVAR para confirmar este turno, o elige otro horario: '
              : 'Elige y reserva tu horario aquí: ') +
            link;
        } else {
          thread.human = true;
          reply =
            'No encontré un turno con esa preferencia durante los próximos siete días. Recepción revisará otras opciones.';
        }
      } else
        reply =
          'Hola, ' +
          input.name +
          '. Soy el asistente de ' +
          clinic.name +
          '. Puedo buscar un turno por la mañana o por la tarde, o pasar tu mensaje a recepción.';
      thread.messages = [
        ...thread.messages,
        { at: new Date().toISOString(), eventId: input.eventId, input: input.text, reply },
      ].slice(-40);
      const result = await tx.engagementEntry.upsert({
        where: { clinicId_kind_key: where },
        create: { ...where, data: { ...thread } },
        update: { data: { ...thread } },
      });
      const out = {
        reply,
        link,
        handoff: thread.human,
        urgent: thread.urgent,
        threadId: result.id,
      };
      await tx.engagementEntry.create({ data: { ...receiptKey, data: out } });
      await this.audit.record(tx, {
        action: 'CREATE',
        entity: 'contact.message',
        entityId: result.id,
        override: { clinicId },
        diff: { channel: input.channel, demo, handoff: thread.human },
      });
      return out;
    }, publicContext(clinicId));
  }

  // Classify only a vocabulary of scheduling terms. A model never receives identity, files or conversation history.
  private async modelIntent(input: string) {
    const model = this.config.get<string>('ANTHROPIC_MODEL'),
      apiKey = this.config.get<string>('ANTHROPIC_API_KEY');
    if (this.config.get('LLM_PROVIDER') !== 'anthropic' || !model || !apiKey) return 'other';
    const words = normalize(input).match(
      /\b(?:quiero|necesito|ver|visita|visitar|puedo|venir|ir|hueco|libre|cuando|disponible|espacio|atienden|atencion|turno|reservar|cambiar|contacto|hablar|alguien|ayuda|pasar|semana|proxima|proximo)\b/g,
    );
    if (!words?.length) return 'other';
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + apiKey,
          'anthropic-version': '2026-10-21',
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(3000),
        body: JSON.stringify({
          model,
          max_tokens: 12,
          system:
            'Clasifica estos términos de recepción. Responde solo book, manage, human u other.',
          messages: [{ role: 'user', content: words.slice(0, 36).join(' ') }],
        }),
      });
      if (!r.ok) return 'other';
      const p = (await r.json()) as { content?: { text?: string }[] },
        value = p.content?.[0]?.text?.trim();
      return value && ['book', 'manage', 'human'].includes(value) ? value : 'other';
    } catch {
      return 'other';
    }
  }
}
@Module({
  controllers: [BookingController, ContactController, MarketingController],
  providers: [OutreachService, PortalPhone],
})
export class EngagementModule {}
