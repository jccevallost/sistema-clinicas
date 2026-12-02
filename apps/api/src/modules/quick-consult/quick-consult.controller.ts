import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { verify } from '@node-rs/argon2';
import { z } from 'zod';
import { visibleDoctors } from '../../common/tenancy/site-access';
import { createHash, createHmac } from 'node:crypto';
import { Body, Controller, Get, Header, Module, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { selfScheduling, effectiveGrant, type Permission } from '@dental/domain';
import {
  QuickConsultDto,
  type QuickConsultCommand,
  type QuickConsultReceipt,
} from '@dental/shared';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService, type Tx } from '../../common/database/prisma.service';
import { AppError } from '../../common/http/app-error';
import { ApiZodBody, ZodPipe } from '../../common/http/zod';
import { OutboxService } from '../../common/outbox/outbox.service';
import { currentTenant } from '../../common/tenancy/tenant-context';
import { RequirePermission } from '../identity/decorators';
import { createPatient } from '../patients/create-patient';
import { writeRecord } from '../practice/application/write-record';
import { BookingService } from '../scheduling/booking.service';

const RecoveryRequest = z.object({
  password: z.string().min(1).max(256),
  legacy: z.boolean().default(false),
});

function grant(permission: Permission) {
  const ctx = currentTenant();
  return effectiveGrant(ctx.role, permission, ctx.permissionsOverride);
}

async function checkPatient(tx: Tx, id: string, clinical = false) {
  const assigned =
    grant('patient:read_demographics')?.scope === 'ASSIGNED' ||
    (clinical &&
      (grant('clinical:write')?.scope === 'ASSIGNED' ||
        grant('patient:read_clinical')?.scope === 'ASSIGNED')) ||
    grant('quote:write')?.scope === 'ASSIGNED';
  const patient = await tx.patient.findFirst({
    where: {
      id,
      deletedAt: null,
      ...(assigned
        ? {
            OR: [
              {
                practiceRecords: {
                  some: {
                    deletedAt: null,
                    kind: 'REFERRAL',
                    memberId: currentTenant().membershipId,
                  },
                },
              },
              {
                appointments: { some: { deletedAt: null, memberId: currentTenant().membershipId } },
              },
            ],
          }
        : {}),
    },
    select: { id: true, firstName: true, lastName: true },
  });
  if (!patient)
    throw new AppError(404, 'NOT_FOUND', 'Paciente no disponible en esta clínica o asignación.');
  return patient;
}

@ApiTags('consulta rápida')
@ApiBearerAuth()
@Controller('quick-consult')
@RequirePermission('patient:read_demographics')
export class QuickConsultController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly config: ConfigService,
  ) {}

  @Post('recovery')
  @Header('Cache-Control', 'no-store')
  @ApiZodBody(RecoveryRequest)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  recovery(@Body(new ZodPipe(RecoveryRequest)) input: z.infer<typeof RecoveryRequest>) {
    const ctx = currentTenant();
    if (
      !['patient:write', 'clinical:write', 'quote:write', 'schedule:write'].some((permission) =>
        grant(permission as Permission),
      ) ||
      ctx.branches?.scope === 'none'
    )
      throw new AppError(403, 'FORBIDDEN', 'Esta cuenta no puede recuperar una consulta local.');
    return this.prisma.tenant(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: ctx.userId },
        select: { passwordHash: true, status: true },
      });
      if (
        !user?.passwordHash ||
        user.status !== 'ACTIVE' ||
        !(await verify(user.passwordHash, input.password))
      )
        throw new AppError(
          403,
          'RECOVERY_DENIED',
          'La contraseña no coincide. Vuelva a intentarlo.',
        );
      const scope = [
        ctx.clinicId,
        ctx.membershipId,
        ...(!input.legacy && ctx.branches?.scope ? [ctx.branches.scope] : []),
      ].join('/');
      const key = createHmac(
        'sha256',
        Buffer.from(this.config.getOrThrow<string>('FIELD_ENCRYPTION_KEY'), 'hex'),
      )
        .update('quick-consult-recovery-v1:' + scope)
        .digest('base64url');
      await this.audit.record(tx, {
        action: 'EXPORT',
        entity: 'quick_consult.recovery',
        diff: { legacy: input.legacy },
      });
      return { scope, key };
    });
  }

  @Get('context')
  context() {
    const ctx = currentTenant();
    return this.prisma.tenant(async (tx) => {
      const clinic = await tx.clinic.findUniqueOrThrow({
        where: { id: ctx.clinicId },
        select: { name: true },
      });
      const team = await tx.clinicMembership.findFirstOrThrow({
        where: { id: ctx.membershipId },
        select: { user: { select: { fullName: true } } },
      });
      const schedule = grant('schedule:write');
      const doctors = schedule
        ? await tx.clinicMembership.findMany({
            where: {
              clinicId: ctx.clinicId,
              active: true,
              role: { in: ['OWNER', 'DENTIST', 'SPECIALIST'] },
              ...visibleDoctors(currentTenant().branches?.scope),
              ...(selfScheduling(ctx.role, schedule.scope) ? { id: ctx.membershipId } : {}),
            },
            select: { id: true, user: { select: { fullName: true } } },
          })
        : [];
      const chairs = schedule
        ? await tx.chair.findMany({
            where: { active: true, site: { status: 'ACTIVE' } },
            select: {
              id: true,
              name: true,
              site: { select: { id: true, name: true, timezone: true } },
            },
          })
        : [];
      return {
        clinicId: ctx.clinicId,
        memberId: ctx.membershipId,
        siteId: ctx.branches?.scope,
        siteName: ctx.branches?.sites.find((s) => s.id === ctx.branches?.scope)?.name,
        clinicName: clinic.name,
        userName: team.user.fullName,
        canCreate: !!grant('patient:write'),
        canNote: !!grant('clinical:write'),
        canReadClinical: !!grant('patient:read_clinical'),
        canQuote: !!grant('quote:write'),
        canSchedule: !!schedule,
        selfSchedule: selfScheduling(ctx.role, schedule?.scope),
        doctors,
        chairs,
      };
    });
  }

  @Get('patients/:id')
  snapshot(@Param('id', ParseUUIDPipe) id: string) {
    return this.prisma.tenant(async (tx) => {
      const clinical = !!grant('patient:read_clinical');
      const patient = await checkPatient(tx, id, clinical);
      const alerts = clinical
        ? await tx.clinicalAlert.findMany({
            where: { patientId: id, active: true, deletedAt: null },
            select: { severity: true, description: true },
            orderBy: { createdAt: 'desc' },
          })
        : [];
      const notes = clinical
        ? await tx.practiceTimeline.findMany({
            where: { kind: 'NOTE', patientId: id, deletedAt: null },
            select: { id: true, data: true, createdAt: true },
            orderBy: { createdAt: 'desc' },
            take: 25,
          })
        : [];
      await this.audit.record(tx, {
        action: 'READ',
        entity: 'quick_consult.patient',
        entityId: id,
        patientId: id,
        diff: { clinical },
      });
      return { ...patient, alerts, notes, cachedAt: new Date().toISOString() };
    });
  }

  @Post('sync')
  @ApiZodBody(QuickConsultDto)
  sync(@Body(new ZodPipe(QuickConsultDto)) body: QuickConsultCommand) {
    const ctx = currentTenant();
    if (body.clinicId !== ctx.clinicId || body.memberId !== ctx.membershipId)
      throw new AppError(
        403,
        'WORKSPACE_CHANGED',
        'Inicie sesión con el mismo usuario y clínica del borrador.',
      );
    const need: Permission[] = [];
    const marks = (body.chart?.dental.length ?? 0) + (body.chart?.endo.length ?? 0);
    if (body.note || marks) need.push('clinical:write');
    if (body.quote) need.push('quote:write');
    if (body.appointment) need.push('schedule:write');
    if (body.patient.mode === 'new') need.push('patient:write');
    if (need.some((p) => !grant(p)))
      throw new AppError(403, 'FORBIDDEN', 'Sus permisos actuales impiden guardar esta consulta.');
    if (ctx.branches?.scope === 'all' && ctx.branches.sites.length > 1)
      throw new AppError(400, 'SITE_REQUIRED', 'Seleccione la sucursal para guardar la consulta.');
    const key = 'quick:' + body.operationId;
    const requestHash = createHash('sha256').update(JSON.stringify(body)).digest('hex');
    return this.prisma.tenant(async (tx) => {
      await BookingService.lock(tx, ctx.clinicId);
      // Los cambios de odontograma y endodograma de esta consulta quedan agrupados en su historia.
      await tx.$executeRaw`SELECT set_config('app.consult_id', ${body.operationId}, true)`;
      const prior = await tx.idempotencyKey.findUnique({
        where: {
          clinicId_actorUserId_key: { clinicId: ctx.clinicId, actorUserId: ctx.userId, key },
        },
      });
      if (prior) {
        const legacyHash = body.appointment
          ? createHash('sha256')
              .update(
                JSON.stringify({
                  ...body,
                  appointment: {
                    ...body.appointment,
                    data: { ...body.appointment.data, status: 'PENDING' },
                  },
                }),
              )
              .digest('hex')
          : undefined;
        if (prior.requestHash !== requestHash && prior.requestHash !== legacyHash)
          throw new AppError(
            409,
            'IDEMPOTENCY_CONFLICT',
            'Esta versión de la consulta ya fue sincronizada.',
          );
        await checkPatient(tx, (prior.responseBody as QuickConsultReceipt).patientId, !!body.note);
        return prior.responseBody;
      }
      const patient =
        body.patient.mode === 'new'
          ? await createPatient(tx, body.patient.details, this.audit, this.outbox)
          : await checkPatient(tx, body.patient.id, !!body.note);
      const receipt: QuickConsultReceipt = { patientId: patient.id };
      const save = async (kind: string, data: object, memberId: string | null) => {
        const row = await writeRecord(tx, {
          clinicId: ctx.clinicId,
          kind,
          data,
          memberId,
          patientId: patient.id,
          createdBy: ctx.userId,
        });
        await this.audit.record(tx, {
          action: 'CREATE',
          entity: 'practice.' + kind,
          entityId: row.id,
          patientId: patient.id,
          diff: { source: 'quick_consult', operationId: body.operationId },
        });
        return row.id;
      };
      if (body.note)
        receipt.noteId = await save(
          'NOTE',
          { text: body.note, capturedAt: body.capturedAt },
          ctx.membershipId,
        );
      if (body.quote) receipt.quoteId = await save('QUOTE', body.quote, null);
      if (body.appointment) {
        const { memberId, data } = body.appointment;
        if (
          selfScheduling(ctx.role, grant('schedule:write')?.scope) &&
          memberId !== ctx.membershipId
        )
          throw new AppError(403, 'FORBIDDEN', 'Solo puede agendar para su propio calendario.');
        const active = await tx.clinicMembership.findFirst({
          where: {
            id: memberId,
            clinicId: ctx.clinicId,
            active: true,
            role: { in: ['OWNER', 'DENTIST', 'SPECIALIST'] },
            ...visibleDoctors(currentTenant().branches?.scope),
          },
        });
        if (!active)
          throw new AppError(409, 'DOCTOR_UNAVAILABLE', 'El profesional ya no está disponible.');
        if (Date.parse(data.startsAt) <= Date.now())
          throw new AppError(
            409,
            'APPOINTMENT_EXPIRED',
            'El horario elegido ya pasó. Seleccione uno nuevo.',
          );
        receipt.appointmentId = await save('APPOINTMENT', data, memberId);
      }
      if (body.chart && marks) {
        const existing = await tx.practiceRecord.findMany({
          where: { patientId: patient.id, kind: { in: ['DENTAL', 'ENDO'] }, deletedAt: null },
          select: { kind: true, data: true },
        });
        const pending = (kind: string, same: (data: Record<string, unknown>) => boolean) =>
          existing.some((r) => r.kind === kind && same(r.data as Record<string, unknown>));
        const ids: string[] = [];
        // Una marca que ya está pendiente en esa pieza no se duplica.
        for (const mark of body.chart.dental)
          if (
            !pending(
              'DENTAL',
              (d) =>
                d.tooth === mark.tooth &&
                d.condition === mark.condition &&
                d.surface === mark.surface &&
                d.state !== 'COMPLETED',
            )
          )
            ids.push(await save('DENTAL', mark, ctx.membershipId));
        for (const record of body.chart.endo)
          if (!pending('ENDO', (d) => d.tooth === record.tooth && d.stage !== 'CONTROL'))
            ids.push(await save('ENDO', record, ctx.membershipId));
        if (ids.length) receipt.chartIds = ids;
      }
      await tx.idempotencyKey.create({
        data: {
          clinicId: ctx.clinicId,
          actorUserId: ctx.userId,
          key,
          requestHash,
          responseCode: 201,
          responseBody: receipt,
        },
      });
      return receipt;
    });
  }
}

@Module({ controllers: [QuickConsultController] })
export class QuickConsultModule {}
