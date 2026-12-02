import { visibleDoctors } from '../../common/tenancy/site-access';
import { SmilePolicy } from './application/smile-policy';
import { SmileCloud, SmileService } from './application/smile-service';
import { SmileIntegrationsController } from './smile-integrations.controller';
import { BookingService } from '../scheduling/booking.service';
import { writeRecord } from './application/write-record';
import { APPOINTMENT_TRANSITIONS } from '@dental/domain';
import { isDeepStrictEqual } from 'node:util';
import {
  Body,
  Controller,
  Get,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { selfScheduling, effectiveGrant, type Permission } from '@dental/domain';
import {
  addDays,
  daysInclusive,
  localDay,
  payrollTotals,
  PracticeSchemas,
  RecordWrite,
  RECORD_KINDS,
  type PracticeData,
  type RecordKind,
} from '@dental/shared';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService, type Tx } from '../../common/database/prisma.service';
import { AppError } from '../../common/http/app-error';
import { ZodPipe, ApiZodBody } from '../../common/http/zod';
import { currentTenant } from '../../common/tenancy/tenant-context';
import { AssistantService } from './assistant.service';
import { ClinicalArtifactsController } from './clinical-artifacts.controller';
import { RequirePermission } from '../identity/decorators';

const RIGHTS: Record<RecordKind, [Permission, Permission]> = {
  APPOINTMENT: ['schedule:read', 'schedule:write'],
  DENTAL: ['patient:read_clinical', 'clinical:write'],
  ENDO: ['patient:read_clinical', 'clinical:write'],
  REFERRAL: ['patient:read_clinical', 'phase:assign'],
  QUOTE: ['quote:write', 'quote:write'],
  RECALL: ['schedule:read', 'schedule:write'],
  TRACE: ['traceability:write', 'traceability:write'],
  STAFF: ['config:users', 'config:users'],
  LEAVE: ['config:users', 'config:users'],
  PAYROLL: ['reports:financial', 'reports:financial'],
};
const PATIENT_KINDS: RecordKind[] = [
  'APPOINTMENT',
  'DENTAL',
  'ENDO',
  'REFERRAL',
  'QUOTE',
  'RECALL',
  'TRACE',
];
const transitions: Partial<Record<RecordKind, Record<string, readonly string[]>>> = {
  APPOINTMENT: APPOINTMENT_TRANSITIONS,
  REFERRAL: {
    REQUESTED: ['ACCEPTED', 'CANCELLED'],
    ACCEPTED: ['COMPLETED', 'CANCELLED'],
    COMPLETED: [],
    CANCELLED: [],
  },
  QUOTE: {
    DRAFT: ['SENT'],
    SENT: ['OPENED', 'ACCEPTED', 'REJECTED', 'EXPIRED'],
    OPENED: ['ACCEPTED', 'REJECTED', 'EXPIRED'],
    ACCEPTED: [],
    REJECTED: [],
    EXPIRED: [],
  },
  LEAVE: { REQUESTED: ['APPROVED', 'REJECTED'], APPROVED: [], REJECTED: [] },
  PAYROLL: { DRAFT: ['APPROVED'], APPROVED: [] },
  RECALL: { PENDING: ['SCHEDULED', 'DISMISSED'], SCHEDULED: [], DISMISSED: [] },
};

@ApiTags('operación clínica')
@ApiBearerAuth()
@Controller('practice')
export class PracticeController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly assistant: AssistantService,
  ) {}

  private kind(value: string): RecordKind {
    return z.enum(RECORD_KINDS).parse(value);
  }
  private async grant(kind: RecordKind, write = false) {
    const ctx = currentTenant();
    const permission = RIGHTS[kind][write ? 1 : 0];
    const g = effectiveGrant(ctx.role, permission, ctx.permissionsOverride);
    if (g) {
      const module = kind === 'TRACE' ? 'TRACE' : kind === 'PAYROLL' ? 'FINANCE' : null;
      if (module) {
        const active = await this.prisma.tenant((tx) =>
          tx.clinicModule.findFirst({ where: { moduleCode: module, enabled: true } }),
        );
        if (!active)
          throw new AppError(403, 'MODULE_DISABLED', 'Este módulo no está activo para su clínica.');
      }
      return g;
    }
    await this.prisma.tenant((tx) =>
      this.audit.record(tx, { action: 'PERMISSION_DENIED', entity: 'practice', entityId: kind }),
    );
    throw new AppError(403, 'FORBIDDEN', 'Su rol no tiene permiso para esta operación.');
  }

  private async patientScope(tx: Tx, patientId: string) {
    const ctx = currentTenant();
    const grant = effectiveGrant(ctx.role, 'patient:read_demographics', ctx.permissionsOverride);
    const assigned = grant?.scope === 'ASSIGNED';
    const assignment =
      !assigned ||
      (await tx.practiceTimeline.findFirst({
        where: {
          patientId,
          memberId: ctx.membershipId,
          kind: { in: ['APPOINTMENT', 'REFERRAL'] },
          deletedAt: null,
        },
      }));
    const patient =
      assignment && (await tx.patient.findFirst({ where: { id: patientId, deletedAt: null } }));
    if (!patient) throw new AppError(404, 'NOT_FOUND', 'Paciente no encontrado o sin asignación.');
    return patient;
  }

  @Get('assistant/status')
  @RequirePermission('schedule:read')
  assistantStatus() {
    return this.assistant.status();
  }

  @Post('assistant/summary')
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @RequirePermission('schedule:read')
  async assistantSummary() {
    const ctx = currentTenant();
    const grant = effectiveGrant(ctx.role, 'schedule:read', ctx.permissionsOverride);
    const summary = await this.prisma.tenant(async (tx) => {
      const rows = await tx.practiceTimeline.findMany({
        where: {
          kind: { in: ['APPOINTMENT', 'RECALL'] },
          deletedAt: null,
          ...(['OWN', 'ASSIGNED'].includes(grant?.scope ?? '')
            ? { memberId: ctx.membershipId }
            : {}),
        },
      });
      const day = localDay();
      const appointments = rows
        .filter((r) => r.kind === 'APPOINTMENT')
        .map((r) => r.data as PracticeData['APPOINTMENT'])
        .filter((r) => localDay(new Date(r.startsAt)) === day && r.status !== 'CANCELLED');
      const recalls = rows
        .filter((r) => r.kind === 'RECALL')
        .map((r) => r.data as PracticeData['RECALL'])
        .filter((r) => r.status === 'PENDING');
      return {
        citasHoy: appointments.length,
        porConfirmar: appointments.filter((r) => r.status === 'SCHEDULED').length,
        controlesPendientes: recalls.length,
        controlesVencidos: recalls.filter((r) => r.dueDate < day).length,
      };
    });
    const result = await this.assistant.summarize(summary);
    await this.prisma.tenant(async (tx) => {
      await this.audit.record(tx, {
        action: 'CREATE',
        entity: 'assistant.summary',
        diff: {
          model: result.model,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
        },
      });
      for (const [metric, quantity] of [
        ['ai.tokens_in', result.inputTokens],
        ['ai.tokens_out', result.outputTokens],
      ] as const)
        await tx.usageCounter.upsert({
          where: {
            clinicId_period_metric: {
              clinicId: ctx.clinicId,
              period: localDay().slice(0, 7),
              metric,
            },
          },
          create: { clinicId: ctx.clinicId, period: localDay().slice(0, 7), metric, quantity },
          update: { quantity: { increment: quantity } },
        });
    });
    return { text: result.text, generatedAt: new Date().toISOString(), model: result.model };
  }

  @Get('payroll-resources')
  @RequirePermission('reports:financial')
  payrollResources() {
    return this.prisma.tenant(async (tx) => {
      const members = await tx.clinicMembership.findMany({
        where: { clinicId: currentTenant().clinicId, active: true },
        select: { id: true, user: { select: { fullName: true } } },
      });
      const profiles = await tx.practiceTimeline.findMany({
        where: { kind: 'STAFF', deletedAt: null },
      });
      await this.audit.record(tx, {
        action: 'READ',
        entity: 'practice.payroll-resources',
        diff: { count: members.length },
      });
      return members.map((m) => ({
        id: m.id,
        name: m.user.fullName,
        profile: profiles.find((p) => p.memberId === m.id) ?? null,
      }));
    });
  }

  @Get('resources')
  @RequirePermission('schedule:read')
  resources() {
    return this.prisma.tenant(async (tx) => ({
      doctors: await tx.clinicMembership.findMany({
        where: {
          clinicId: currentTenant().clinicId,
          active: true,
          role: { in: ['OWNER', 'DENTIST', 'SPECIALIST'] },
          ...visibleDoctors(currentTenant().branches?.scope),
        },
        select: { id: true, specialty: true, color: true, user: { select: { fullName: true } } },
      }),
      chairs: await tx.chair.findMany({
        where: { active: true, site: { status: 'ACTIVE' } },
        select: {
          id: true,
          name: true,
          site: { select: { id: true, name: true, timezone: true } },
        },
      }),
    }));
  }

  @Get('records/:kind')
  async list(@Param('kind') value: string, @Query('patientId') patientId?: string) {
    const kind = this.kind(value);
    const grant = await this.grant(kind);
    if (patientId) z.uuid().parse(patientId);
    return this.prisma.tenant(async (tx) => {
      if (patientId) await this.patientScope(tx, patientId);
      const ctx = currentTenant();
      const demographicGrant = effectiveGrant(
        ctx.role,
        'patient:read_demographics',
        ctx.permissionsOverride,
      );
      const assigned =
        PATIENT_KINDS.includes(kind) &&
        (grant.scope === 'ASSIGNED' || demographicGrant?.scope === 'ASSIGNED');
      const assignments = assigned
        ? await tx.practiceTimeline.findMany({
            where: {
              memberId: ctx.membershipId,
              kind: { in: ['APPOINTMENT', 'REFERRAL'] },
              deletedAt: null,
            },
            select: { patientId: true },
          })
        : [];
      const rows = await tx.practiceTimeline.findMany({
        where: {
          kind,
          deletedAt: null,
          ...(assigned
            ? { patientId: { in: assignments.flatMap((r) => (r.patientId ? [r.patientId] : [])) } }
            : {}),
          ...(patientId ? { patientId } : {}),
          ...(grant.scope === 'OWN' ? { memberId: ctx.membershipId } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 1000,
      });
      await this.audit.record(tx, {
        action: 'READ',
        entity: `practice.${kind}`,
        patientId,
        diff: { count: rows.length },
      });
      if (!demographicGrant) return rows;
      // El nombre viaja con el registro: las pantallas no dependen de una lista corta de pacientes.
      const people = await tx.patient.findMany({
        where: {
          id: { in: [...new Set(rows.flatMap((r) => (r.patientId ? [r.patientId] : [])))] },
        },
        select: { id: true, firstName: true, lastName: true },
      });
      const names = new Map(people.map((p) => [p.id, p.firstName + ' ' + p.lastName]));
      return rows.map((r) => ({
        ...r,
        patientName: r.patientId ? names.get(r.patientId) : undefined,
      }));
    });
  }

  /** Historia de odontograma o endodograma de un paciente: cada revisión, de la más antigua a la última. */
  @Get('history/:kind')
  async history(@Param('kind') value: string, @Query('patientId') patientId?: string) {
    const kind = this.kind(value);
    if (kind !== 'DENTAL' && kind !== 'ENDO')
      throw new AppError(
        400,
        'VALIDATION',
        'Solo el odontograma y el endodograma tienen historia.',
      );
    const grant = await this.grant(kind);
    const id = z.uuid().parse(patientId);
    return this.prisma.tenant(async (tx) => {
      await this.patientScope(tx, id);
      const ctx = currentTenant();
      if (
        grant.scope === 'ASSIGNED' &&
        !(await tx.practiceTimeline.findFirst({
          where: {
            patientId: id,
            memberId: ctx.membershipId,
            kind: { in: ['APPOINTMENT', 'REFERRAL'] },
            deletedAt: null,
          },
        }))
      )
        throw new AppError(404, 'NOT_FOUND', 'Paciente no encontrado o sin asignación.');
      const own =
        grant.scope === 'OWN'
          ? (
              await tx.practiceRecord.findMany({
                where: { patientId: id, kind, memberId: ctx.membershipId },
                select: { id: true },
              })
            ).map((r) => r.id)
          : undefined;
      const rows = await tx.practiceRecordRevision.findMany({
        where: { patientId: id, kind, ...(own ? { recordId: { in: own } } : {}) },
        orderBy: { recordedAt: 'asc' },
        take: 5000,
      });
      const users = await tx.user.findMany({
        where: {
          id: { in: [...new Set(rows.flatMap((r) => (r.recordedBy ? [r.recordedBy] : [])))] },
        },
        select: { id: true, fullName: true },
      });
      const names = new Map(users.map((u) => [u.id, u.fullName]));
      await this.audit.record(tx, {
        action: 'READ',
        entity: `practice.${kind}.history`,
        patientId: id,
        diff: { count: rows.length },
      });
      return rows.map((r) => ({
        id: r.id,
        recordId: r.recordId,
        version: r.version,
        data: r.data,
        deleted: r.deleted,
        consultId: r.consultId,
        recordedAt: r.recordedAt,
        recordedBy: r.recordedBy ? (names.get(r.recordedBy) ?? null) : null,
      }));
    });
  }

  @Post('records/:kind')
  @ApiZodBody(RecordWrite)
  create(
    @Param('kind') kind: string,
    @Body(new ZodPipe(RecordWrite)) body: z.infer<typeof RecordWrite>,
  ) {
    return this.save(this.kind(kind), body);
  }

  @Patch('records/:kind/:id')
  @ApiZodBody(RecordWrite)
  update(
    @Param('kind') kind: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(RecordWrite)) body: z.infer<typeof RecordWrite>,
  ) {
    return this.save(this.kind(kind), body, id);
  }

  private async save(kind: RecordKind, body: z.infer<typeof RecordWrite>, id?: string) {
    const grant = await this.grant(kind, true);
    const data = PracticeSchemas[kind].parse(body.data);
    const ctx = currentTenant();
    return this.prisma.tenant(async (tx) => {
      // Serialize checks and writes within a clinic, including overlapping appointments/leave.
      await BookingService.lock(tx, ctx.clinicId);
      if (
        !id &&
        ['DENTAL', 'TRACE', 'QUOTE', 'RECALL'].includes(kind) &&
        ctx.branches?.scope === 'all' &&
        ctx.branches.sites.length > 1
      )
        throw new AppError(
          400,
          'SITE_REQUIRED',
          'Seleccione la sucursal para registrar la atención.',
        );
      const previous = id
        ? await tx.practiceTimeline.findFirst({ where: { id, kind, deletedAt: null } })
        : null;
      if (id && !previous) throw new AppError(404, 'NOT_FOUND', 'Registro no encontrado.');
      const ownSchedule = kind === 'APPOINTMENT' && selfScheduling(ctx.role, grant.scope);
      if (
        (grant.scope === 'OWN' || ownSchedule) &&
        (body.memberId !== ctx.membershipId || (previous && previous.memberId !== ctx.membershipId))
      )
        throw new AppError(403, 'FORBIDDEN', 'Solo puede modificar su propia agenda.');
      if (previous && previous.version !== body.version)
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          'El registro cambió. Actualice la pantalla antes de guardar.',
        );
      if (
        previous &&
        (previous.patientId !== body.patientId || previous.memberId !== body.memberId)
      )
        throw new AppError(409, 'IMMUTABLE_LINK', 'Los vínculos del registro no pueden cambiarse.');
      if (PATIENT_KINDS.includes(kind)) {
        if (!body.patientId) throw new AppError(400, 'PATIENT_REQUIRED', 'Seleccione un paciente.');
        await this.patientScope(tx, body.patientId);
      } else if (body.patientId)
        throw new AppError(400, 'PATIENT_NOT_ALLOWED', 'Este registro no admite paciente.');
      if (['APPOINTMENT', 'REFERRAL', 'STAFF', 'LEAVE', 'PAYROLL'].includes(kind) && !body.memberId)
        throw new AppError(400, 'MEMBER_REQUIRED', 'Seleccione un profesional.');
      if (
        body.memberId &&
        !(await tx.clinicMembership.findFirst({
          where: { id: body.memberId, clinicId: ctx.clinicId, active: true },
        }))
      )
        throw new AppError(400, 'MEMBER_INVALID', 'Profesional no activo en esta clínica.');
      if (
        ['APPOINTMENT', 'REFERRAL'].includes(kind) &&
        !(await tx.clinicMembership.findFirst({
          where: { id: body.memberId!, role: { in: ['OWNER', 'DENTIST', 'SPECIALIST'] } },
        }))
      )
        throw new AppError(400, 'DOCTOR_REQUIRED', 'Seleccione un profesional clínico.');
      const linkedRecall = body.recallId
        ? await tx.practiceTimeline.findFirst({
            where: {
              id: body.recallId,
              kind: 'RECALL',
              patientId: body.patientId,
              deletedAt: null,
            },
          })
        : null;
      if (
        body.recallId &&
        (kind !== 'APPOINTMENT' ||
          id ||
          !linkedRecall ||
          (linkedRecall.data as PracticeData['RECALL']).status !== 'PENDING')
      )
        throw new AppError(
          409,
          'RECALL_UNAVAILABLE',
          'El control ya fue agendado o no está disponible.',
        );
      if (
        linkedRecall &&
        grant.scope === 'OWN' &&
        linkedRecall.memberId &&
        linkedRecall.memberId !== ctx.membershipId
      )
        throw new AppError(403, 'FORBIDDEN', 'Este control pertenece a otro profesional.');
      const record = data as Record<string, unknown>;
      const old = previous?.data as Record<string, unknown> | undefined;
      if (
        previous &&
        old?.status !== record.status &&
        transitions[kind] &&
        !transitions[kind]![String(old?.status)]?.includes(String(record.status))
      )
        throw new AppError(409, 'INVALID_TRANSITION', 'El cambio de estado no está permitido.');
      if (
        !previous &&
        transitions[kind] &&
        (kind === 'APPOINTMENT'
          ? record.status !== 'SCHEDULED'
          : !['PENDING', 'REQUESTED', 'DRAFT'].includes(String(record.status)))
      )
        throw new AppError(400, 'INITIAL_STATE', 'Estado inicial inválido.');
      if (
        previous &&
        ((kind === 'PAYROLL' && old?.status === 'APPROVED') ||
          (kind === 'QUOTE' && ['ACCEPTED', 'REJECTED', 'EXPIRED'].includes(String(old?.status))) ||
          (kind === 'APPOINTMENT' &&
            ['COMPLETED', 'CANCELLED', 'NO_SHOW'].includes(String(old?.status))) ||
          (kind === 'LEAVE' && old?.status !== 'REQUESTED'))
      )
        throw new AppError(409, 'LOCKED', 'El registro cerrado no admite modificaciones.');
      if (
        previous &&
        ((kind === 'QUOTE' && ['SENT', 'OPENED'].includes(String(old?.status))) ||
          (kind === 'PAYROLL' && record.status === 'APPROVED'))
      ) {
        const { status: _before, ...before } = old ?? {};
        const { status: _after, ...after } = record;
        if (!isDeepStrictEqual(before, after))
          throw new AppError(
            409,
            'LOCKED_CONTENT',
            'Revise los valores antes de presentar o aprobar.',
          );
      }
      if (kind === 'QUOTE' && old?.facialAssessmentId !== record.facialAssessmentId) {
        const clinical = effectiveGrant(ctx.role, 'patient:read_clinical', ctx.permissionsOverride);
        if (!clinical)
          throw new AppError(
            403,
            'FORBIDDEN',
            'Necesita acceso clínico para adjuntar la valoración.',
          );
        if (
          clinical.scope === 'ASSIGNED' &&
          !(await tx.practiceTimeline.findFirst({
            where: {
              memberId: ctx.membershipId,
              patientId: body.patientId,
              kind: { in: ['REFERRAL', 'APPOINTMENT'] },
              deletedAt: null,
            },
          }))
        )
          throw new AppError(404, 'NOT_FOUND', 'Paciente sin asignación.');
        const exists =
          !record.facialAssessmentId ||
          (await tx.clinicalArtifact.findFirst({
            where: {
              id: String(record.facialAssessmentId),
              patientId: body.patientId!,
              kind: 'FACIAL',
            },
            select: { id: true },
          }));
        if (!exists)
          throw new AppError(
            400,
            'ASSESSMENT_INVALID',
            'Seleccione una valoración facial de este paciente.',
          );
      }
      if (kind === 'TRACE' && (data as PracticeData['TRACE']).expiresOn < localDay())
        throw new AppError(400, 'EXPIRED_MATERIAL', 'El material está caducado.');
      if (kind === 'REFERRAL' && record.status === 'COMPLETED' && !String(record.response).trim())
        throw new AppError(
          400,
          'RESPONSE_REQUIRED',
          'Registre la respuesta del especialista para cerrar.',
        );
      if (kind === 'LEAVE' && record.status === 'APPROVED')
        await this.checkLeave(tx, data as PracticeData['LEAVE'], body.memberId!, id);
      if (kind === 'RECALL' && record.status === 'SCHEDULED') {
        const appointment = await tx.practiceTimeline.findFirst({
          where: {
            id: record.appointmentId
              ? String(record.appointmentId)
              : '00000000-0000-0000-0000-000000000000',
            kind: 'APPOINTMENT',
            patientId: body.patientId,
            deletedAt: null,
          },
        });
        if (
          !appointment ||
          ['CANCELLED', 'NO_SHOW'].includes(
            (appointment.data as PracticeData['APPOINTMENT']).status,
          )
        )
          throw new AppError(
            400,
            'APPOINTMENT_REQUIRED',
            'Primero cree una cita válida para este control.',
          );
      }
      if (kind === 'PAYROLL') {
        const d = data as PracticeData['PAYROLL'];
        const totals = payrollTotals(
          d.baseCents,
          d.productionCents,
          d.commissionPct,
          d.bonusCents,
          d.deductionCents,
        );
        if (
          totals.netCents < 0 ||
          d.netCents !== totals.netCents ||
          d.commissionCents !== totals.commissionCents
        )
          throw new AppError(400, 'PAYROLL_TOTAL', 'Los totales de nómina no coinciden.');
      }
      const row = await writeRecord(
        tx,
        {
          clinicId: ctx.clinicId,
          kind,
          patientId: body.patientId,
          memberId: body.memberId,
          data,
          createdBy: ctx.userId,
        },
        previous ?? undefined,
      );
      await this.audit.record(tx, {
        action: previous ? 'UPDATE' : 'CREATE',
        entity: `practice.${kind}`,
        entityId: row.id,
        patientId: body.patientId,
        diff: { version: row.version, previous: old ?? null, current: record },
      });
      if (linkedRecall) {
        await tx.practiceRecord.update({
          where: { id: linkedRecall.id },
          data: {
            data: {
              ...(linkedRecall.data as PracticeData['RECALL']),
              status: 'SCHEDULED',
              appointmentId: row.id,
            },
            version: { increment: 1 },
            updatedBy: ctx.userId,
          },
        });
        await this.audit.record(tx, {
          action: 'UPDATE',
          entity: 'practice.RECALL',
          entityId: linkedRecall.id,
          patientId: row.patientId,
          diff: { appointmentId: row.id, status: 'SCHEDULED' },
        });
      }
      if (kind === 'APPOINTMENT' && record.status === 'COMPLETED' && old?.status !== 'COMPLETED') {
        const d = data as PracticeData['APPOINTMENT'];
        await tx.patient.update({
          where: { id: body.patientId! },
          data: { lastVisitAt: new Date(d.startsAt) },
        });
        if (d.recallDays > 0) {
          const recall = await tx.practiceRecord.create({
            data: {
              clinicId: ctx.clinicId,
              kind: 'RECALL',
              siteId: row.siteId,
              patientId: body.patientId,
              memberId: body.memberId,
              createdBy: ctx.userId,
              data: {
                reason: `Control de ${d.reason}`,
                dueDate: addDays(
                  localDay(
                    new Date(d.startsAt),
                    ctx.branches?.sites.find((s) => s.id === row.siteId)?.timezone,
                  ),
                  d.recallDays,
                ),
                status: 'PENDING',
                sourceId: row.id,
              },
            },
          });
          await this.audit.record(tx, {
            action: 'CREATE',
            entity: 'practice.RECALL',
            entityId: recall.id,
            patientId: body.patientId,
            diff: { automatic: true, sourceId: row.id },
          });
        }
      }
      if (kind === 'APPOINTMENT' && ['CANCELLED', 'NO_SHOW'].includes(String(record.status))) {
        const linked = await tx.practiceTimeline.findMany({
          where: {
            kind: 'RECALL',
            data: { path: ['appointmentId'], equals: row.id },
            deletedAt: null,
          },
        });
        for (const recall of linked) {
          const { appointmentId: _appointmentId, ...rest } = recall.data as PracticeData['RECALL'];
          await tx.practiceRecord.update({
            where: { id: recall.id },
            data: {
              data: { ...rest, status: 'PENDING' },
              version: { increment: 1 },
              updatedBy: ctx.userId,
            },
          });
          await this.audit.record(tx, {
            action: 'UPDATE',
            entity: 'practice.RECALL',
            entityId: recall.id,
            patientId: recall.patientId,
            diff: { automatic: true, reason: record.status },
          });
        }
      }
      return row;
    });
  }

  private async checkLeave(tx: Tx, d: PracticeData['LEAVE'], memberId: string, id?: string) {
    if (d.startsOn.slice(0, 4) !== d.endsOn.slice(0, 4))
      throw new AppError(400, 'LEAVE_YEAR', 'Registre las vacaciones por año calendario.');
    const other = await tx.practiceTimeline.findMany({
      where: { kind: 'LEAVE', memberId, id: { not: id }, deletedAt: null },
    });
    const approved = other
      .map((r) => r.data as PracticeData['LEAVE'])
      .filter((a) => a.status === 'APPROVED');
    if (approved.some((a) => a.startsOn <= d.endsOn && a.endsOn >= d.startsOn))
      throw new AppError(409, 'LEAVE_CONFLICT', 'Ya hay vacaciones aprobadas en ese período.');
    const staff = await tx.practiceTimeline.findFirst({
      where: { kind: 'STAFF', memberId, deletedAt: null },
    });
    if (!staff)
      throw new AppError(
        400,
        'STAFF_REQUIRED',
        'Configure primero el contrato y el cupo de vacaciones.',
      );
    const used = approved
      .filter((a) => a.startsOn.slice(0, 4) === d.startsOn.slice(0, 4))
      .reduce((s, a) => s + daysInclusive(a.startsOn, a.endsOn), 0);
    if (
      used + daysInclusive(d.startsOn, d.endsOn) >
      (staff.data as PracticeData['STAFF']).vacationDays
    )
      throw new AppError(409, 'LEAVE_BALANCE', 'La solicitud supera el cupo anual configurado.');
    const [schedule] = await tx.$queryRaw<
      { busy: boolean }[]
    >`SELECT has_leave_appointments(${memberId}::uuid,${d.startsOn}::date,${d.endsOn}::date) AS busy`;
    if (schedule?.busy)
      throw new AppError(
        409,
        'LEAVE_APPOINTMENTS',
        'Reprograme las citas de ese período antes de aprobar las vacaciones.',
      );
  }

  @Post('export/:kind/:id')
  async exportRecord(@Param('kind') value: string, @Param('id', ParseUUIDPipe) id: string) {
    const kind = this.kind(value);
    if (!['QUOTE', 'PAYROLL'].includes(kind))
      throw new AppError(400, 'EXPORT_KIND', 'Formato no disponible.');
    await this.grant(kind);
    return this.prisma.tenant(async (tx) => {
      const row = await tx.practiceTimeline.findFirst({ where: { id, kind, deletedAt: null } });
      if (!row) throw new AppError(404, 'NOT_FOUND', 'Registro no encontrado.');
      const patient = row.patientId ? await this.patientScope(tx, row.patientId) : null;
      const clinic = await tx.clinic.findUniqueOrThrow({
        where: { id: currentTenant().clinicId },
        select: { name: true, ruc: true },
      });
      const member = row.memberId
        ? await tx.clinicMembership.findFirst({
            where: { id: row.memberId },
            select: { user: { select: { fullName: true } } },
          })
        : null;
      let assessment = null;
      const assessmentId =
        kind === 'QUOTE' && (row.data as PracticeData['QUOTE']).facialAssessmentId;
      if (assessmentId && row.patientId) {
        const ctx = currentTenant();
        const clinical = effectiveGrant(ctx.role, 'patient:read_clinical', ctx.permissionsOverride);
        const allowed =
          clinical &&
          (clinical.scope !== 'ASSIGNED' ||
            (await tx.practiceTimeline.findFirst({
              where: {
                memberId: ctx.membershipId,
                patientId: row.patientId,
                kind: { in: ['REFERRAL', 'APPOINTMENT'] },
                deletedAt: null,
              },
            })));
        if (allowed)
          assessment = await tx.clinicalArtifact.findFirst({
            where: { id: assessmentId, patientId: row.patientId, kind: 'FACIAL' },
            select: { details: true, createdAt: true },
          });
      }
      await this.audit.record(tx, {
        action: 'EXPORT',
        entity: `practice.${kind}`,
        entityId: id,
        patientId: row.patientId,
        diff: { version: row.version },
      });
      return {
        record: row,
        clinic,
        assessment,
        recipient: patient
          ? `${patient.firstName} ${patient.lastName}`
          : (member?.user.fullName ?? ''),
      };
    });
  }
}

@Module({
  controllers: [PracticeController, ClinicalArtifactsController, SmileIntegrationsController],
  providers: [AssistantService, SmilePolicy, SmileCloud, SmileService],
})
export class PracticeModule {}
