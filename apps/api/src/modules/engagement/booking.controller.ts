import { BookingService } from '../scheduling/booking.service';
import { visibleDoctors } from '../../common/tenancy/site-access';
import { StoragePort } from '../files/local-storage';
import { PortalPhone, mobile } from './application/portal-phone';
import { identifyForBooking } from './application/portal-patient';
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
import { ClinicConfig } from '../../common/config/clinic-config';
import { Throttle } from '@nestjs/throttler';
import { selfScheduling, effectiveGrant } from '@dental/domain';
import {
  addDays,
  FileMetadata,
  MAX_CLINICAL_FILE,
  localDay,
  type PracticeData,
} from '@dental/shared';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService, type Tx } from '../../common/database/prisma.service';
import { AppError } from '../../common/http/app-error';
import { ApiZodBody } from '../../common/http/zod';
import { currentTenant } from '../../common/tenancy/tenant-context';
import { Public, RequirePermission } from '../identity/decorators';
import { AdTags, recordTouch, attachTouch, campaign } from './marketing';
import { activeClinic, Hours, publicContext, readBooking, managementToken } from './booking';

const SlotChoice = z.object({ memberId: z.uuid(), startsAt: z.iso.datetime({ offset: true }) });
const RequestCode = z.object({ phone: mobile, siteId: z.uuid().optional() });
const VerifyCode = z.object({ challengeId: z.uuid(), code: z.string().regex(/^\d{6}$/) });
const Booking = SlotChoice.extend({
  siteId: z.uuid().optional(),
  requestId: z.uuid(),
  verification: z.string().min(1).max(900),
  phone: mobile,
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
  if (!g || (selfScheduling(ctx.role, g.scope) && ctx.membershipId !== memberId))
    throw new AppError(403, 'FORBIDDEN', 'Solo puede gestionar su propia disponibilidad.');
}
export async function publicAppointment(tx: Tx, id: string) {
  const row = await tx.practiceTimeline.findFirst({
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
    private readonly config: ClinicConfig,
    private readonly portalPhone: PortalPhone,
    private readonly storage: StoragePort,
  ) {}
  private get secret() {
    return this.config.getOrThrow<string>('BOOKING_LINK_SECRET');
  }

  @Get('hours')
  @RequirePermission('schedule:read')
  hours() {
    const ctx = currentTenant();
    const scope = effectiveGrant(ctx.role, 'schedule:read', ctx.permissionsOverride)?.scope;
    return this.db.tenant((tx) =>
      tx.engagementEntry
        .findMany({
          where: {
            kind: 'HOURS',
            ...(['OWN', 'ASSIGNED'].includes(scope ?? '')
              ? { OR: [{ key: ctx.membershipId }, { key: { startsWith: ctx.membershipId + ':' } }] }
              : {}),
          },
          select: { key: true, siteId: true, data: true },
        })
        .then((rows) => rows.map((row) => ({ ...row, key: row.key.split(':')[0] }))),
    );
  }

  @Put('hours/:memberId')
  @RequirePermission('schedule:write')
  setHours(@Param('memberId', ParseUUIDPipe) memberId: string, @Body() body: unknown) {
    checkDoctorScope(memberId, 'schedule:write');
    const data = Hours.parse(body),
      ctx = currentTenant();
    return this.db.tenant(async (tx) => {
      await BookingService.lock(tx, ctx.clinicId);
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
      const chair = await tx.chair.findFirstOrThrow({ where: { id: data.chairId } });
      if (
        !(await tx.clinicMembership.findFirst({
          where: { id: memberId, ...visibleDoctors(chair.siteId) },
        }))
      )
        throw new AppError(400, 'DOCTOR_SITE', 'El profesional no trabaja en esa sucursal.');
      const key = { clinicId: ctx.clinicId, kind: 'HOURS', key: memberId + ':' + chair.siteId };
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

  @Get('internal-availability')
  @RequirePermission('schedule:write')
  internalAvailability(@Query() raw: unknown) {
    const input = z
      .object({
        memberId: z.uuid(),
        chairId: z.uuid(),
        day: z.iso.date(),
        minutes: z.coerce.number().int().min(15).max(240),
        excludeId: z.uuid().optional(),
      })
      .parse(raw);
    const ctx = currentTenant();
    checkDoctorScope(input.memberId, 'schedule:write');
    return this.db.tenant(async (tx) => {
      if (input.excludeId) {
        const previous = await publicAppointment(tx, input.excludeId);
        if (previous.memberId !== input.memberId)
          throw new AppError(403, 'FORBIDDEN', 'La cita pertenece a otro profesional.');
      }
      return BookingService.available(tx, ctx.clinicId, input.day, {
        ...input,
        internalChair: input.chairId,
      });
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
        const slots = await BookingService.available(tx, ctx.clinicId, addDays(day, i), {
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
        !['SCHEDULED', 'CONFIRMED'].includes(row.data.status) ||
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
          (!!this.config.get('CLINIC_WHATSAPP_TO') ||
            !!(await tx.site.count({ where: { status: 'ACTIVE', phoneE164: { not: null } } }))) &&
          !!this.config.get('MANYCHAT_BRIDGE_SECRET'),
        slots: await BookingService.available(tx, clinicId, date),
      };
    }, publicContext(clinicId));
  }

  @Public()
  @Post('public/:clinicId/chat')
  @Throttle({ default: { limit: 12, ttl: 60000 } })
  handoff(@Param('clinicId', ParseUUIDPipe) clinicId: string, @Body() body: unknown) {
    const dto = z
      .object({ tags: AdTags, measure: z.boolean(), siteId: z.uuid().optional() })
      .parse(body);
    if (
      clinicId !== this.config.get('CHANNEL_CLINIC_ID') ||
      !this.config.get('MANYCHAT_BRIDGE_SECRET')
    )
      throw new AppError(404, 'CHANNEL_UNAVAILABLE', 'Canal no disponible.');
    return this.db.tenant(async (tx) => {
      await activeClinic(tx, clinicId);
      const site = await tx.site.findFirst({
        where: {
          id: dto.siteId,
          status: 'ACTIVE',
          ...(dto.siteId ? {} : { phoneE164: { not: null } }),
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      const phone =
        site?.phoneE164?.replace(/^\+/, '') ?? this.config.get<string>('CLINIC_WHATSAPP_TO');
      if (!phone || (dto.siteId && !site))
        throw new AppError(404, 'CHANNEL_UNAVAILABLE', 'Canal no disponible.');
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
            siteId: site?.id,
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
  @Post('public/:clinicId/phone')
  @ApiZodBody(RequestCode)
  @Throttle({ default: { limit: 8, ttl: 60000 } })
  @Header('Cache-Control', 'no-store')
  issueCode(@Param('clinicId', ParseUUIDPipe) clinicId: string, @Body() body: unknown) {
    const dto = RequestCode.parse(body);
    return this.portalPhone.issue(clinicId, dto.phone, dto.siteId);
  }

  @Public()
  @Post('public/:clinicId/phone/verify')
  @ApiZodBody(VerifyCode)
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @Header('Cache-Control', 'no-store')
  verifyCode(@Param('clinicId', ParseUUIDPipe) clinicId: string, @Body() body: unknown) {
    const input = VerifyCode.parse(body);
    return this.portalPhone.verify(clinicId, input.challengeId, input.code);
  }

  @Public()
  @Post('public/:clinicId/reserve')
  @ApiZodBody(Booking)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  reserve(@Param('clinicId', ParseUUIDPipe) clinicId: string, @Body() body: unknown) {
    const dto = Booking.parse(body);
    return this.db.tenant(async (tx) => {
      await activeClinic(tx, clinicId);
      await BookingService.lock(tx, clinicId);
      await this.portalPhone.claim(tx, clinicId, dto);
      const key = { clinicId, kind: 'BOOK_REQUEST', key: dto.requestId };
      const fingerprint = createHash('sha256').update(JSON.stringify(dto)).digest('hex');
      const prior = await tx.engagementEntry.findUnique({ where: { clinicId_kind_key: key } });
      if (prior) {
        const data = prior.data as { fingerprint: string; id: string; startsAt: string };
        if (data.fingerprint !== fingerprint)
          throw new AppError(409, 'REQUEST_CONFLICT', 'Inicie una nueva solicitud.');
        return { token: managementToken(this.secret, clinicId, data.id, data.startsAt) };
      }
      const slots = await BookingService.available(tx, clinicId, localDay(new Date(dto.startsAt)), {
        memberId: dto.memberId,
        siteId: dto.siteId,
        at: dto.startsAt,
      });
      const slot = slots.find((s) => Date.parse(s.startsAt) === Date.parse(dto.startsAt));
      if (!slot) throw taken();
      const patientId = await identifyForBooking(
        tx,
        this.audit,
        { clinicId, secret: this.secret, fieldKey: this.config.getOrThrow('FIELD_ENCRYPTION_KEY') },
        dto,
      );
      const data: PracticeData['APPOINTMENT'] = {
        startsAt: slot.startsAt,
        chairId: slot.chairId,
        minutes: slot.minutes,
        reason: dto.reason,
        status: 'SCHEDULED',
        notes: 'Reserva online',
        recallDays: 0,
      };
      if (
        await BookingService.patientBusy(tx, { phoneE164: dto.phone }, data.startsAt, data.minutes)
      )
        throw taken();
      if (dto.measure) {
        if (dto.touch)
          await attachTouch(
            tx,
            readBooking(this.secret, dto.touch, clinicId, 'touch'),
            patientId,
            slot.siteId,
          );
        await recordTouch(tx, clinicId, 'booking:' + dto.requestId, dto.adTags, {
          patientId,
          siteId: slot.siteId,
        });
      }
      const row = await BookingService.reserve(tx, {
        clinicId,
        memberId: slot.memberId,
        patientId,
        data,
      });
      await tx.engagementEntry.create({
        data: {
          ...key,
          siteId: slot.siteId,
          data: { fingerprint, id: row.id, startsAt: data.startsAt },
        },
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
  async document(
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
    const prepared = await this.storage.prepare(file.buffer, file.mimetype);
    return this.db.tenant(async (tx) => {
      await activeClinic(tx, clinicId);
      await BookingService.lock(tx, clinicId);
      const row = await publicAppointment(tx, id);
      if (
        !['SCHEDULED', 'CONFIRMED'].includes(row.data.status) ||
        Date.parse(row.data.startsAt) <= Date.now()
      )
        throw closed();
      const sha256 = prepared.sha256;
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
      const art = await this.storage.write(
        tx,
        {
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
          createdBy: row.patientId,
        },
        prepared,
      );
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
  @ApiZodBody(Manage)
  @Header('Cache-Control', 'no-store')
  manage(@Param('clinicId', ParseUUIDPipe) clinicId: string, @Body() body: unknown) {
    const dto = Manage.parse(body),
      id = readBooking(this.secret, dto.token, clinicId, 'appointment');
    return this.db.tenant(async (tx) => {
      await activeClinic(tx, clinicId);
      await BookingService.lock(tx, clinicId);
      const row = await publicAppointment(tx, id),
        d = row.data;
      const open =
        ['SCHEDULED', 'CONFIRMED'].includes(d.status) && Date.parse(d.startsAt) > Date.now();
      const zone = (
        await tx.chair.findFirst({
          where: { id: d.chairId },
          select: { site: { select: { timezone: true } } },
        })
      )?.site.timezone;
      if (dto.action === 'view')
        return {
          timezone: zone,
          startsAt: d.startsAt,
          minutes: d.minutes,
          status: d.status,
          version: row.version,
          open,
        };
      if (!open) throw closed();
      if (dto.action === 'slots')
        return {
          slots: await BookingService.available(tx, clinicId, z.iso.date().parse(dto.date), {
            siteId: row.siteId ?? undefined,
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
        const choices = await BookingService.available(tx, clinicId, localDay(new Date(start)), {
          at: start,
          siteId: row.siteId ?? undefined,
          memberId: row.memberId,
          minutes: d.minutes,
          excludeId: id,
        });
        const slot = choices.find((s) => Date.parse(s.startsAt) === Date.parse(start));
        if (!slot) throw taken();
        if (await BookingService.patientBusy(tx, { id: row.patientId }, start, d.minutes, id))
          throw taken();
        d.startsAt = slot.startsAt;
        d.chairId = slot.chairId;
      }
      d.status = 'CONFIRMED';
      await BookingService.reserve(tx, {
        clinicId,
        memberId: row.memberId,
        patientId: row.patientId,
        data: d,
        previous: row,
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
        timezone: zone,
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
