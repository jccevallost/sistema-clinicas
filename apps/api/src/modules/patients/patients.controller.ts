import { reviewIntake, ReviewIdentity } from './application/review-intake';
import { StoragePort } from '../files/local-storage';
import { createPatient, demographics } from './create-patient';
import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ALERT_TYPES, effectiveGrant } from '@dental/domain';
import { CreatePatientDto, UpdatePatientDto } from '@dental/shared';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService, type Tx } from '../../common/database/prisma.service';
import { AppError } from '../../common/http/app-error';
import { ApiZodBody, ZodPipe } from '../../common/http/zod';
import { OutboxService } from '../../common/outbox/outbox.service';
import { currentTenant } from '../../common/tenancy/tenant-context';
import { RequirePermission } from '../identity/decorators';

export const CreateAlertDto = z.object({
  type: z.enum(ALERT_TYPES),
  code: z.string().max(40).optional(),
  description: z.string().min(2).max(500),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM'),
});

/** Solo datos demográficos: lo clínico (alertas, antecedentes) va por rutas con patient:read_clinical y auditoría. */

@ApiTags('pacientes')
@ApiBearerAuth()
@Controller('patients')
export class PatientsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly storage: StoragePort,
  ) {}

  /**
   * Especialista itinerante (alcance ASSIGNED): solo pacientes con fase, interconsulta o cita asignada.
   * La demo resuelve las asignaciones desde citas e interconsultas persistidas; sin asignación no ve pacientes.
   */
  private async scopeFilter(tx: Tx) {
    const ctx = currentTenant();
    const grant = effectiveGrant(ctx.role, 'patient:read_demographics', ctx.permissionsOverride);
    if (grant?.scope !== 'ASSIGNED') return {};
    const rows = await tx.practiceTimeline.findMany({
      where: {
        memberId: ctx.membershipId,
        kind: { in: ['APPOINTMENT', 'REFERRAL'] },
        deletedAt: null,
      },
      select: { patientId: true },
    });
    return { AND: [{ id: { in: rows.flatMap((r) => (r.patientId ? [r.patientId] : [])) } }] };
  }

  @Post()
  @RequirePermission('patient:write')
  @ApiZodBody(CreatePatientDto)
  create(@Body(new ZodPipe(CreatePatientDto)) dto: CreatePatientDto) {
    return this.prisma.tenant((tx) => createPatient(tx, dto, this.audit, this.outbox));
  }

  @Post(':id/verify-identity')
  @ApiZodBody(ReviewIdentity)
  @RequirePermission('patient:write')
  verifyIdentity(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = ReviewIdentity.parse(body);
    return this.prisma.tenant(async (tx) => {
      if (
        !(await tx.patient.findFirst({
          where: { id, deletedAt: null, ...(await this.scopeFilter(tx)) },
          select: { id: true },
        }))
      )
        throw new AppError(404, 'NOT_FOUND', 'Ficha no disponible.');
      return reviewIntake(tx, id, input, { audit: this.audit, storage: this.storage });
    });
  }

  @Patch(':id')
  @RequirePermission('patient:write')
  @ApiZodBody(UpdatePatientDto)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(UpdatePatientDto)) dto: z.infer<typeof UpdatePatientDto>,
  ) {
    return this.prisma.tenant(async (tx) => {
      const previous = await tx.patient.findFirst({
        where: { id, deletedAt: null, ...(await this.scopeFilter(tx)) },
      });
      if (!previous) throw new AppError(404, 'NOT_FOUND', 'Paciente no encontrado.');
      const { dataOptIn, phone, ...details } = dto;
      const row = await tx.patient.update({
        where: { id },
        data: { ...details, phoneE164: phone, updatedBy: currentTenant().userId },
        select: demographics,
      });
      if (dataOptIn)
        await tx.dataConsent.create({
          data: {
            clinicId: currentTenant().clinicId,
            patientId: id,
            kind: 'DATA',
            granted: true,
            createdBy: currentTenant().userId,
          },
        });
      await this.audit.record(tx, {
        action: 'UPDATE',
        entity: 'patient',
        entityId: id,
        patientId: id,
        diff: { fields: Object.keys(details) },
      });
      return row;
    });
  }

  /** Búsqueda difusa por nombre (pg_trgm), cédula o teléfono. */
  @Get()
  @RequirePermission('patient:read_demographics')
  async search(@Query('q') q = '', @Query('limit') limit = '20') {
    const take = Math.min(Math.max(Number(limit) || 20, 1), 50);
    const term = q.trim();
    return this.prisma.tenant(async (tx: Tx) => {
      const scope = await this.scopeFilter(tx);
      if (!term)
        return tx.patient.findMany({
          where: { deletedAt: null, ...scope },
          select: demographics,
          orderBy: { createdAt: 'desc' },
          take,
        });
      const digits = term.replace(/\D/g, '');
      const ids = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM patients
        WHERE deleted_at IS NULL AND (
          (first_name || ' ' || last_name) % ${term}
          OR (first_name || ' ' || last_name) ILIKE ${'%' + term + '%'}
          OR (${digits} <> '' AND (id_number LIKE ${digits + '%'} OR phone_e164 LIKE ${'%' + digits.slice(-9) + '%'}))
        )
        ORDER BY similarity(first_name || ' ' || last_name, ${term}) DESC
        LIMIT ${take}`;
      const found = await tx.patient.findMany({
        where: { id: { in: ids.map((r) => r.id) }, ...scope },
        select: demographics,
      });
      const order = new Map(ids.map((r, i) => [r.id, i]));
      return found.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    });
  }

  @Get(':id')
  @RequirePermission('patient:read_demographics')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const p = await this.prisma.tenant(async (tx) =>
      tx.patient.findFirst({
        where: { id, deletedAt: null, ...(await this.scopeFilter(tx)) },
        select: demographics,
      }),
    );
    if (!p) throw new AppError(404, 'NOT_FOUND', 'Paciente no encontrado.');
    return p;
  }

  /** Dato clínico: cada lectura queda en la auditoría (regla 23.6). */
  @Get(':id/alerts')
  @RequirePermission('patient:read_clinical')
  alerts(@Param('id', ParseUUIDPipe) id: string) {
    return this.prisma.tenant(async (tx) => {
      const p = await tx.patient.findFirst({
        where: { id, deletedAt: null, ...(await this.scopeFilter(tx)) },
        select: { id: true },
      });
      if (!p) throw new AppError(404, 'NOT_FOUND', 'Paciente no encontrado.');
      const rows = await tx.clinicalAlert.findMany({
        where: { patientId: id, deletedAt: null },
        orderBy: [{ active: 'desc' }, { severity: 'desc' }],
      });
      await this.audit.record(tx, {
        action: 'READ',
        entity: 'clinical_alerts',
        entityId: id,
        patientId: id,
        diff: { count: rows.length },
      });
      return rows;
    });
  }

  @Post(':id/alerts')
  @RequirePermission('clinical:write')
  @ApiZodBody(CreateAlertDto)
  addAlert(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(CreateAlertDto)) dto: z.infer<typeof CreateAlertDto>,
  ) {
    const ctx = currentTenant();
    return this.prisma.tenant(async (tx) => {
      const p = await tx.patient.findFirst({
        where: { id, deletedAt: null, ...(await this.scopeFilter(tx)) },
        select: { id: true },
      });
      if (!p) throw new AppError(404, 'NOT_FOUND', 'Paciente no encontrado.');
      const a = await tx.clinicalAlert.create({
        data: {
          clinicId: ctx.clinicId,
          patientId: id,
          ...dto,
          verifiedBy: ctx.userId,
          verifiedAt: new Date(),
          createdBy: ctx.userId,
        },
      });
      await this.audit.record(tx, {
        action: 'CREATE',
        entity: 'clinical_alert',
        entityId: a.id,
        patientId: id,
        diff: { type: dto.type, severity: dto.severity },
      });
      return a;
    });
  }
}
