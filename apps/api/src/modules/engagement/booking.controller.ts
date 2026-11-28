import { createHash, randomUUID } from 'node:crypto';
import {
  Body,
  Controller,
  Get,
  Header,
  UploadedFile,
  UseInterceptors,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { mediaTypeOf } from '../practice/smile-image';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { effectiveGrant } from '@dental/domain';
import {
  addDays,
  CreatePatientDto,
  FileMetadata,
  MAX_CLINICAL_FILE,
  localDay,
  type PracticeData,
} from '@dental/shared';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService, type Tx } from '../../common/database/prisma.service';
import { AppError } from '../../common/http/app-error';
import { currentTenant } from '../../common/tenancy/tenant-context';
import { Public, RequirePermission } from '../identity/decorators';
import { AdTags, recordTouch, attachTouch, campaign } from './marketing';
import {
  activeClinic,
  available,
  Hours,
  lockSchedule,
  publicContext,
  readBooking,
  managementToken,
} from './booking';

const SlotChoice = z.object({ memberId: z.uuid(), startsAt: z.iso.datetime({ offset: true }) });
const Booking = SlotChoice.extend({
  requestId: z.uuid(),
  reason: z.enum(['Primera visita', 'Control', 'Consulta dental', 'Profilaxis', 'Ortodoncia']),
  patient: z.unknown().optional(),
  invitation: z.string().max(900).optional(),
  consent: z.literal(true),
  whatsappOptIn: z.boolean().optional(),
  adTags: AdTags.optional(),
  touch: z.string().max(900).optional(),
  measure: z.boolean().optional(),
});
const Manage = z.object({
  token: z.string().min(1).max(900),
  action: z.enum(['view', 'confirm', 'slots', 'move']),
  date: z.iso.date().optional(),
  startsAt: z.iso.datetime({ offset: true }).optional(),
  version: z.number().int().positive().optional(),
});
function checkDoctorScope(memberId: string, permission: 'schedule:write' | 'schedule:read') {
  const ctx = currentTenant();
  const g = effectiveGrant(ctx.role, permission, ctx.permissionsOverride);
  if (!g || (g.scope !== 'ALL' && ctx.membershipId !== memberId))
    throw new AppError(403, 'FORBIDDEN', 'Solo puede gestionar su propia disponibilidad.');
}
export async function publicAppointment(tx: Tx, id: string) {
  const row = await tx.practiceRecord.findFirst({
    where: { id, kind: 'APPOINTMENT', deletedAt: null },
  });
  if (!row || !row.memberId || !row.patientId)
    throw new AppError(404, 'APPOINTMENT_MISSING', 'La cita no está disponible.');
  return {
    ...row,
    memberId: row.memberId,
    patientId: row.patientId,
    data: row.data as PracticeData['APPOINTMENT'],
  };
}

@Controller('booking')
export class BookingController {
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
  ) {}
  private get secret() {
    return this.config.getOrThrow<string>('JWT_SECRET');
  }

  @Get('hours')
  @RequirePermission('schedule:read')
  hours() {
    const ctx = currentTenant();
    const scope = effectiveGrant(ctx.role, 'schedule:read', ctx.permissionsOverride)?.scope;
    return this.db.tenant((tx) =>
      tx.engagementEntry.findMany({
        where: { kind: 'HOURS', ...(scope === 'ALL' ? {} : { key: ctx.membershipId }) },
        select: { key: true, data: true },
      }),
    );
  }

  @Put('hours/:memberId')
  @RequirePermission('schedule:write')
  setHours(@Param('memberId', ParseUUIDPipe) memberId: string, @Body() body: unknown) {
    checkDoctorScope(memberId, 'schedule:write');
    const data = Hours.parse(body),
      ctx = currentTenant();
    return this.db.tenant(async (tx) => {
      await lockSchedule(tx, ctx.clinicId);
      if (
        !(await tx.clinicMembership.findFirst({
          where: {
            id: memberId,
            clinicId: ctx.clinicId,
            active: true,
            role: { in: ['OWNER', 'DENTIST', 'SPECIALIST'] },
          },
        })) ||
        !(await tx.chair.findFirst({
          where: { id: data.chairId, active: true, site: { status: 'ACTIVE' } },
        }))
      )
        throw new AppError(400, 'RESOURCE_INVALID', 'Seleccione un profesional y sillón activos.');
      const key = { clinicId: ctx.clinicId, kind: 'HOURS', key: memberId };
      await tx.engagementEntry.upsert({
        where: { clinicId_kind_key: key },
        create: { ...key, data },
        update: { data },
      });
      await this.audit.record(tx, {
        entity: 'booking.hours',
        action: 'UPDATE',
        entityId: memberId,
        diff: { ...data },
      });
      return { saved: true };
    });
  }

  @Get('alternatives/:appointmentId')
  @RequirePermission('schedule:write')
  alternatives(@Param('appointmentId', ParseUUIDPipe) id: string, @Query('day') value: string) {
    const day = z.iso.date().parse(value),
      ctx = currentTenant();
    return this.db.tenant(async (tx) => {
      const row = await publicAppointment(tx, id);
      checkDoctorScope(row.memberId, 'schedule:write');
      const options = [];
      for (let i = 0; i < 7 && options.length < 5; i++) {
        const slots = await available(tx, ctx.clinicId, addDays(day, i), {
          memberId: row.memberId,
          minutes: row.data.minutes,
          excludeId: id,
        });
        options.push(
          ...slots
            .filter((s) => Date.parse(s.startsAt) !== Date.parse(row.data.startsAt))
            .slice(0, 2),
        );
      }
      return options.slice(0, 5);
    });
  }

  @Post('link/:appointmentId')
  @RequirePermission('schedule:write')
  @Header('Cache-Control', 'no-store')
  link(@Param('appointmentId', ParseUUIDPipe) id: string) {
    const ctx = currentTenant();
    return this.db.tenant(async (tx) => {
      const row = await publicAppointment(tx, id);
      checkDoctorScope(row.memberId, 'schedule:write');
      if (
        !['PENDING', 'CONFIRMED'].includes(row.data.status) ||
        Date.parse(row.data.startsAt) <= Date.now()
      )
        throw closed();
      await this.audit.record(tx, {
        action: 'CREATE',
        entity: 'booking.link',
        entityId: id,
        patientId: row.patientId,
      });
      return { token: managementToken(this.secret, ctx.clinicId, id, row.data.startsAt) };
    });
  }

  @Public()
  @Get('public/:clinicId')
  @Header('Cache-Control', 'no-store')
  info(@Param('clinicId', ParseUUIDPipe) clinicId: string, @Query('day') day: string) {
    const date = z.iso.date().parse(day ?? localDay());
    return this.db.tenant(async (tx) => {
      const clinic = await activeClinic(tx, clinicId);
      return {
        name: clinic.name,
        chatAvailable:
          this.config.get('CHANNEL_CLINIC_ID') === clinicId &&
          !!this.config.get('CLINIC_WHATSAPP_TO') &&
          !!this.config.get('MANYCHAT_BRIDGE_SECRET'),
        slots: await available(tx, clinicId, date),
      };
    }, publicContext(clinicId));
  }

  @Public()
  @Post('public/:clinicId/chat')
  @Throttle({ default: { limit: 12, ttl: 60000 } })
  handoff(@Param('clinicId', ParseUUIDPipe) clinicId: string, @Body() body: unknown) {
    const dto = z.object({ tags: AdTags, measure: z.boolean() }).parse(body);
    const phone = this.config.get<string>('CLINIC_WHATSAPP_TO');
    if (
      !phone ||
      clinicId !== this.config.get('CHANNEL_CLINIC_ID') ||
      !this.config.get('MANYCHAT_BRIDGE_SECRET')
    )
      throw new AppError(404, 'CHANNEL_UNAVAILABLE', 'Canal no disponible.');
    return this.db.tenant(async (tx) => {
      await activeClinic(tx, clinicId);
      let message = 'Hola, quisiera información sobre una cita.';
      if (dto.measure && campaign(dto.tags)) {
        const key = randomUUID();
        const { gclid, fbclid, ttclid, ctwa_clid, gbraid, wbraid, ...labels } = dto.tags;
        const source = campaign(dto.tags)!;
        const click = gclid || fbclid || ttclid || ctwa_clid || gbraid || wbraid;
        await tx.engagementEntry.create({
          data: {
            clinicId,
            kind: 'AD_HANDOFF',
            key,
            data: {
              tags: { ...labels, utm_source: source.platform.toLowerCase() },
              click: click
                ? createHash('sha256')
                    .update(clinicId + click)
                    .digest('hex')
                : '',
              expires: Date.now() + 7 * 86400000,
            },
          },
        });
        message += ' Ref. ' + key;
      }
      return { url: 'https://wa.me/' + phone + '?text=' + encodeURIComponent(message) };
    }, publicContext(clinicId));
  }

  @Public()
  @Post('public/:clinicId/reserve')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  reserve(@Param('clinicId', ParseUUIDPipe) clinicId: string, @Body() body: unknown) {
    const dto = Booking.parse(body);
    return this.db.tenant(async (tx) => {
      await activeClinic(tx, clinicId);
      await lockSchedule(tx, clinicId);
      const key = { clinicId, kind: 'BOOK_REQUEST', key: dto.requestId };
      const fingerprint = createHash('sha256').update(JSON.stringify(dto)).digest('hex');
      const prior = await tx.engagementEntry.findUnique({ where: { clinicId_kind_key: key } });
      if (prior) {
        const data = prior.data as { fingerprint: string; id: string; startsAt: string };
        if (data.fingerprint !== fingerprint)
          throw new AppError(409, 'REQUEST_CONFLICT', 'Inicie una nueva solicitud.');
        return { token: managementToken(this.secret, clinicId, data.id, data.startsAt) };
      }
      const slots = await available(tx, clinicId, localDay(new Date(dto.startsAt)), {
        memberId: dto.memberId,
      });
      const slot = slots.find((s) => Date.parse(s.startsAt) === Date.parse(dto.startsAt));
      if (!slot) throw taken();
      let patientId: string;
      if (dto.invitation) {
        patientId = readBooking(this.secret, dto.invitation, clinicId, 'invitation');
        if (
          !(await tx.patient.findFirst({
            where: { id: patientId, deletedAt: null, status: 'ACTIVE' },
          }))
        )
          throw closed();
      } else {
        const p = CreatePatientDto.parse(dto.patient);
        if (!p.phone) throw new AppError(400, 'PHONE_REQUIRED', 'Indique un teléfono de contacto.');
        const existing = await tx.patient.findFirst({
          where: { idNumber: p.idNumber, idType: p.idType },
        });
        if (
          existing &&
          (existing.deletedAt || existing.status !== 'ACTIVE' || existing.phoneE164 !== p.phone)
        )
          throw new AppError(
            409,
            'CONTACT_RECEPTION',
            'Recepción debe verificar los datos antes de reservar.',
          );
        patientId =
          existing?.id ??
          (
            await tx.patient.create({
              data: {
                clinicId,
                idType: p.idType,
                idNumber: p.idNumber,
                firstName: p.firstName,
                lastName: p.lastName,
                phoneE164: p.phone,
                whatsappOptIn: !!dto.whatsappOptIn,
                tags: [],
                referralSource: 'Agenda online',
              },
              select: { id: true },
            })
          ).id;
        if (!existing) {
          await this.audit.record(tx, {
            action: 'CREATE',
            entity: 'patient',
            entityId: patientId,
            patientId,
            override: { clinicId },
            diff: { source: 'booking' },
          });
          await tx.dataConsent.create({
            data: {
              clinicId,
              patientId,
              kind: 'DATA',
              granted: true,
              scope: { source: 'booking', purpose: 'gestionar cita' },
            },
          });
          if (dto.whatsappOptIn)
            await tx.dataConsent.create({
              data: {
                clinicId,
                patientId,
                kind: 'WHATSAPP',
                granted: true,
                scope: { source: 'booking', purpose: 'recordatorios de citas' },
              },
            });
        }
      }
      const data: PracticeData['APPOINTMENT'] = {
        startsAt: slot.startsAt,
        chairId: slot.chairId,
        minutes: slot.minutes,
        reason: dto.reason,
        status: 'PENDING',
        notes: 'Reserva online',
        recallDays: 0,
      };
      const duplicates = await tx.practiceRecord.findMany({
        where: { kind: 'APPOINTMENT', patientId, deletedAt: null },
      });
      if (
        duplicates.some((r) => {
          const d = r.data as PracticeData['APPOINTMENT'];
          return (
            !['CANCELLED', 'NO_SHOW'].includes(d.status) &&
            Date.parse(d.startsAt) < Date.parse(data.startsAt) + data.minutes * 60000 &&
            Date.parse(data.startsAt) < Date.parse(d.startsAt) + d.minutes * 60000
          );
        })
      )
        throw taken();
      if (dto.measure) {
        if (dto.touch)
          await attachTouch(tx, readBooking(this.secret, dto.touch, clinicId, 'touch'), patientId);
        await recordTouch(tx, clinicId, 'booking:' + dto.requestId, dto.adTags, { patientId });
      }
      const row = await tx.practiceRecord.create({
        data: { clinicId, kind: 'APPOINTMENT', memberId: slot.memberId, patientId, data },
      });
      await tx.engagementEntry.create({
        data: { ...key, data: { fingerprint, id: row.id, startsAt: data.startsAt } },
      });
      await this.audit.record(tx, {
        action: 'CREATE',
        entity: 'practice.APPOINTMENT',
        entityId: row.id,
        patientId,
        override: { clinicId },
        diff: { source: 'booking', startsAt: data.startsAt },
      });
      return { token: managementToken(this.secret, clinicId, row.id, data.startsAt) };
    }, publicContext(clinicId));
  }

  @Public()
  @Post('public/:clinicId/document')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { files: 1, fileSize: MAX_CLINICAL_FILE, fields: 4, fieldSize: 1200, parts: 6 },
    }),
  )
  document(
    @Param('clinicId', ParseUUIDPipe) clinicId: string,
    @Body() raw: unknown,
    @UploadedFile() file?: { buffer: Buffer; mimetype: string },
  ) {
    const dto = z
      .object({
        token: z.string().max(900),
        title: z.string(),
        signedOn: z.string(),
        signer: z.string(),
      })
      .parse(raw);
    const id = readBooking(this.secret, dto.token, clinicId, 'appointment');
    const metadata = FileMetadata.parse({
      kind: 'SIGNED_PDF',
      title: dto.title,
      signedOn: dto.signedOn,
      signer: dto.signer,
    });
    if (
      !file ||
      file.mimetype !== 'application/pdf' ||
      mediaTypeOf(file.buffer) !== 'application/pdf' ||
      dto.signedOn > localDay()
    )
      throw new AppError(400, 'INVALID_DOCUMENT', 'Seleccione un PDF firmado con fecha vigente.');
    return this.db.tenant(async (tx) => {
      await activeClinic(tx, clinicId);
      await lockSchedule(tx, clinicId);
      const row = await publicAppointment(tx, id);
      if (
        !['PENDING', 'CONFIRMED'].includes(row.data.status) ||
        Date.parse(row.data.startsAt) <= Date.now()
      )
        throw closed();
      const sha256 = createHash('sha256').update(file.buffer).digest('hex');
      const prior = await tx.clinicalArtifact.findMany({
        where: {
          patientId: row.patientId,
          kind: 'SIGNED_PDF',
          details: { path: ['appointmentId'], equals: id },
        },
        select: { sha256: true },
      });
      if (prior.some((r) => r.sha256 === sha256)) return { received: true };
      if (prior.length >= 3)
        throw new AppError(
          409,
          'DOCUMENT_LIMIT',
          'Recepción debe incorporar documentos adicionales para esta cita.',
        );
      const art = await tx.clinicalArtifact.create({
        data: {
          clinicId,
          patientId: row.patientId,
          kind: 'SIGNED_PDF',
          title: metadata.title,
          details: {
            ...metadata,
            source: 'patient-portal',
            appointmentId: id,
            actorKind: 'patient',
          },
          mediaType: 'application/pdf',
          byteLength: file.buffer.length,
          sha256,
          content: new Uint8Array(file.buffer),
          createdBy: row.patientId,
        },
        select: { id: true },
      });
      await this.audit.record(tx, {
        action: 'CREATE',
        entity: 'clinical_file',
        entityId: art.id,
        patientId: row.patientId,
        override: { clinicId },
        diff: { source: 'patient-portal', sha256, appointmentId: id },
      });
      return { received: true };
    }, publicContext(clinicId));
  }

  @Public()
  @Post('public/:clinicId/manage')
  @Header('Cache-Control', 'no-store')
  manage(@Param('clinicId', ParseUUIDPipe) clinicId: string, @Body() body: unknown) {
    const dto = Manage.parse(body),
      id = readBooking(this.secret, dto.token, clinicId, 'appointment');
    return this.db.tenant(async (tx) => {
      await activeClinic(tx, clinicId);
      await lockSchedule(tx, clinicId);
      const row = await publicAppointment(tx, id),
        d = row.data;
      const open =
        ['PENDING', 'CONFIRMED'].includes(d.status) && Date.parse(d.startsAt) > Date.now();
      if (dto.action === 'view')
        return {
          startsAt: d.startsAt,
          minutes: d.minutes,
          status: d.status,
          version: row.version,
          open,
        };
      if (!open) throw closed();
      if (dto.action === 'slots')
        return {
          slots: await available(tx, clinicId, z.iso.date().parse(dto.date), {
            memberId: row.memberId,
            minutes: d.minutes,
            excludeId: id,
          }),
        };
      if (dto.version !== row.version)
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          'Recepción actualizó la cita. Revise el horario vigente.',
        );
      if (dto.action === 'move') {
        const start = z.iso.datetime({ offset: true }).parse(dto.startsAt);
        const choices = await available(tx, clinicId, localDay(new Date(start)), {
          memberId: row.memberId,
          minutes: d.minutes,
          excludeId: id,
        });
        const slot = choices.find((s) => Date.parse(s.startsAt) === Date.parse(start));
        if (!slot) throw taken();
        const patientBookings = await tx.practiceRecord.findMany({
          where: {
            patientId: row.patientId,
            kind: 'APPOINTMENT',
            id: { not: id },
            deletedAt: null,
          },
        });
        if (
          patientBookings.some((r) => {
            const a = r.data as PracticeData['APPOINTMENT'];
            return (
              !['CANCELLED', 'NO_SHOW'].includes(a.status) &&
              Date.parse(a.startsAt) < Date.parse(start) + d.minutes * 60000 &&
              Date.parse(start) < Date.parse(a.startsAt) + a.minutes * 60000
            );
          })
        )
          throw taken();
        d.startsAt = slot.startsAt;
        d.chairId = slot.chairId;
      }
      d.status = 'CONFIRMED';
      await tx.practiceRecord.update({
        where: { id },
        data: { data: d, version: { increment: 1 } },
      });
      await this.audit.record(tx, {
        entity: 'practice.APPOINTMENT',
        entityId: id,
        patientId: row.patientId,
        action: 'UPDATE',
        override: { clinicId },
        diff: { source: 'patient', action: dto.action, startsAt: d.startsAt },
      });
      return {
        startsAt: d.startsAt,
        minutes: d.minutes,
        status: d.status,
        version: row.version + 1,
        open: true,
        token: managementToken(this.secret, clinicId, id, d.startsAt),
      };
    }, publicContext(clinicId));
  }
}
const taken = () =>
  new AppError(409, 'SLOT_UNAVAILABLE', 'El horario ya no está disponible. Elija otra opción.');
const closed = () => new AppError(409, 'BOOKING_CLOSED', 'Recepción debe gestionar esta cita.');
