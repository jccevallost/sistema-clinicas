import { createHash } from 'node:crypto';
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
import { AssistantService } from '../practice/assistant.service';
import { AnalyticalQuestion, answerQuestion } from './report-chat';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { effectiveGrant, type PermissionOverride } from '@dental/domain';
import {
  CreatePatientDto,
  ExternalInvoice,
  MoneyMovement,
  StockMovement,
  LabOrder,
  LabChange,
  TeamMessage,
  daysInclusive,
  localDay,
  type StockBalance,
  type OperationsReport,
} from '@dental/shared';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService, type Tx } from '../../common/database/prisma.service';
import { AppError } from '../../common/http/app-error';
import { ApiZodBody, ZodPipe } from '../../common/http/zod';
import { currentTenant } from '../../common/tenancy/tenant-context';
import { RequirePermission, RequiresModule } from '../identity/decorators';
import { clinicPerformance } from './operations-report';

const dateRange = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine(
    (r) => r.to >= r.from && daysInclusive(r.from, r.to) <= 366,
    'Seleccione un período de hasta 366 días.',
  );
const importPatient = z
  .object({
    idType: z.enum(['CEDULA', 'RUC', 'PASAPORTE']),
    idNumber: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    phone: z.string().optional(),
    email: z.string().optional(),
  })
  .strict()
  .pipe(CreatePatientDto);
const patientBatch = z.object({ rows: z.array(importPatient).min(1).max(100) });
type NewOperation = {
  siteId?: string;
  kind: string;
  day: Date;
  label: string;
  reference: string;
  amountCents?: number;
  units?: number;
  data: Record<string, string | { treatment: string; amountCents: number }[]>;
};

@ApiTags('gestión operativa')
@ApiBearerAuth()
@Controller('operations')
export class OperationsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
    private readonly assistant: AssistantService,
  ) {}

  @Post('import-patients')
  @RequirePermission('patient:write')
  @ApiZodBody(patientBatch)
  importPatients(@Body(new ZodPipe(patientBatch)) body: z.infer<typeof patientBatch>) {
    const ctx = currentTenant();
    if (effectiveGrant(ctx.role, 'patient:write', ctx.permissionsOverride)?.scope !== 'ALL')
      throw new AppError(
        403,
        'FORBIDDEN',
        'La importación requiere acceso a todos los pacientes de la clínica.',
      );
    return this.prisma.tenant(async (tx) => {
      const created = await tx.patient.createManyAndReturn({
        skipDuplicates: true,
        data: body.rows.map((p) => ({
          clinicId: ctx.clinicId,
          createdBy: ctx.userId,
          idType: p.idType,
          idNumber: p.idNumber,
          firstName: p.firstName,
          lastName: p.lastName,
          phoneE164: p.phone,
          email: p.email,
          tags: [],
          referralSource: 'Importación CSV',
        })),
        select: { id: true },
      });
      if (created.length) {
        await tx.outboxEvent.createMany({
          data: created.map((p) => ({
            clinicId: ctx.clinicId,
            type: 'patient.created',
            payload: { patientId: p.id },
          })),
        });
      }
      await this.audit.record(tx, {
        action: 'CREATE',
        entity: 'patients.import',
        diff: { created: created.map((p) => p.id), skipped: body.rows.length - created.length },
      });
      return { created: created.length, skipped: body.rows.length - created.length };
    });
  }

  @Get('resources')
  @RequirePermission('patient:read_demographics')
  resources() {
    return this.prisma.tenant(async (tx) => ({
      sites: await tx.site.findMany({
        where: { status: 'ACTIVE' },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
      doctors: (
        await tx.clinicMembership.findMany({
          where: {
            clinicId: currentTenant().clinicId,
            role: { in: ['OWNER', 'DENTIST', 'SPECIALIST'] },
            active: true,
          },
          select: { id: true, user: { select: { fullName: true } } },
        })
      ).map((m) => ({ id: m.id, name: m.user.fullName })),
    }));
  }

  @Get('report')
  @RequiresModule('FINANCE')
  @RequirePermission('reports:financial')
  async report(@Query('from') start: string, @Query('to') end: string): Promise<OperationsReport> {
    const { from, to } = dateRange.parse({ from: start, to: end });
    const { userId } = currentTenant();
    const memberships = await this.prisma.asUser(userId, (tx) =>
      tx.clinicMembership.findMany({
        where: { userId, active: true, clinic: { status: 'ACTIVE' } },
        select: { clinicId: true },
        orderBy: { clinicId: 'asc' },
      }),
    );
    const clinics = [];
    for (const { clinicId } of memberships) {
      const item = await this.prisma.tenant(
        async (tx) => {
          const member = await tx.clinicMembership.findFirst({
            where: { clinicId, userId, active: true, clinic: { status: 'ACTIVE' } },
            select: {
              id: true,
              role: true,
              permissionsOverride: true,
              user: { select: { totpEnabled: true } },
              clinic: { select: { id: true, name: true } },
            },
          });
          if (
            !member ||
            effectiveGrant(
              member.role,
              'reports:financial',
              member.permissionsOverride as PermissionOverride | null,
            )?.scope !== 'ALL'
          )
            return null;
          if (
            clinicId !== currentTenant().clinicId &&
            member.role === 'OWNER' &&
            this.config.get('OWNER_2FA_REQUIRED') &&
            !member.user.totpEnabled
          )
            return null;
          if (
            !(await tx.clinicModule.findFirst({
              where: { clinicId, moduleCode: 'FINANCE', enabled: true },
            }))
          )
            return null;
          const result = await clinicPerformance(tx, member.clinic, from, to);
          await this.audit.record(tx, {
            action: 'READ',
            entity: 'operations.report',
            diff: { from, to },
            override: { clinicId, userId, membershipId: member.id, role: member.role },
          });
          return result;
        },
        { clinicId, userId },
      );
      if (item) clinics.push(item);
    }
    return { from, to, clinics };
  }

  @Get('cash')
  @RequiresModule('FINANCE')
  @RequirePermission('billing:collect')
  cash(@Query('from') start: string, @Query('to') end: string) {
    const { from, to } = dateRange.parse({ from: start, to: end });
    return this.prisma.tenant((tx) =>
      tx.clinicOperation.findMany({
        where: {
          kind: { in: ['CASH_IN', 'CASH_OUT'] },
          day: { gte: new Date(from), lte: new Date(to) },
        },
        orderBy: [{ day: 'desc' }, { createdAt: 'desc' }],
        take: 200,
      }),
    );
  }

  @Get('report-chat/status')
  @RequirePermission('reports:financial')
  @RequiresModule('FINANCE')
  chatStatus() {
    return this.assistant.status();
  }

  @Post('report-chat')
  @RequirePermission('reports:financial')
  @RequiresModule('FINANCE')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async analyticalChat(@Body() raw: unknown) {
    const body = AnalyticalQuestion.parse(raw);
    const answer = await this.prisma.tenant(async (tx) => {
      const data = await answerQuestion(tx, body);
      await this.audit.record(tx, {
        action: 'READ',
        entity: 'operations.analytical_question',
        diff: { period: data.period, charts: data.charts.length },
      });
      return data;
    });
    if (!body.generative || !answer.charts.length) return answer;
    const totals = answer.charts.map((c) => ({
      metric: c.title.split(' · ')[0],
      unit: c.unit,
      series: c.rows.map((r, i) => ({ series: i + 1, value: r.value, records: r.observations })),
    }));
    try {
      const narrative = await this.assistant.explainReport({ series: totals });
      return {
        ...answer,
        source: 'indicadores + IA',
        answer: answer.answer + '\n' + narrative.text,
      };
    } catch {
      return {
        ...answer,
        answer: answer.answer + '\nLa explicación generativa no está disponible.',
      };
    }
  }

  @Get('invoices')
  @RequirePermission('billing:collect')
  @RequiresModule('FINANCE')
  invoices() {
    return this.prisma.tenant((tx) =>
      tx.clinicOperation.findMany({
        where: { kind: 'INVOICE' },
        orderBy: [{ day: 'desc' }, { createdAt: 'desc' }],
        take: 100,
      }),
    );
  }

  @Post('invoices')
  @RequirePermission('billing:collect')
  @RequiresModule('FINANCE')
  invoice(@Body() raw: unknown) {
    const body = ExternalInvoice.parse(raw);
    if (body.day > localDay())
      throw new AppError(
        400,
        'FUTURE_INVOICE',
        'La fecha del documento emitido debe ser actual o anterior.',
      );
    return this.append(body, async (tx) => {
      if (
        body.patientId &&
        !(await tx.patient.count({ where: { id: body.patientId, deletedAt: null } }))
      )
        throw new AppError(400, 'INVALID_PATIENT', 'Seleccione un paciente de esta clínica.');
      return {
        kind: 'INVOICE',
        siteId: body.siteId,
        label: body.lines[0].treatment,
        reference: body.number,
        day: new Date(body.day),
        amountCents: body.lines.reduce((s, l) => s + l.amountCents, 0),
        data: {
          status: 'ISSUED',
          lines: body.lines,
          ...(body.patientId ? { patientId: body.patientId } : {}),
        },
      };
    });
  }

  @Post('cash')
  @RequiresModule('FINANCE')
  @RequirePermission('billing:collect')
  @ApiZodBody(MoneyMovement)
  addCash(@Body(new ZodPipe(MoneyMovement)) body: z.infer<typeof MoneyMovement>) {
    const ctx = currentTenant();
    if (body.day > localDay())
      throw new AppError(
        400,
        'FUTURE_ENTRY',
        'Registre movimientos efectivamente cobrados o pagados.',
      );
    if (
      body.kind === 'CASH_OUT' &&
      !effectiveGrant(ctx.role, 'cash:close', ctx.permissionsOverride)
    )
      throw new AppError(403, 'FORBIDDEN', 'Su rol no puede registrar egresos.');
    return this.append(body, async (tx) => {
      const data: Record<string, string> = { method: body.method };
      if (body.patientId) {
        if (
          body.kind !== 'CASH_IN' ||
          !(await tx.patient.count({ where: { id: body.patientId, deletedAt: null } }))
        )
          throw new AppError(
            400,
            'INVALID_PATIENT',
            'Seleccione un paciente de esta clínica para el cobro.',
          );
        data.patientId = body.patientId;
      }
      if (body.directCostCents !== undefined || body.treatment) {
        if (body.kind !== 'CASH_IN' || body.directCostCents === undefined || !body.treatment)
          throw new AppError(
            400,
            'MISSING_COST',
            'Para calcular el margen indique el tratamiento y su costo directo en el mismo cobro.',
          );
        data.treatment = body.treatment;
        data.directCostCents = String(body.directCostCents);
      }
      if (body.doctorId) {
        if (
          body.kind !== 'CASH_IN' ||
          !(await tx.clinicMembership.findFirst({
            where: {
              id: body.doctorId,
              clinicId: ctx.clinicId,
              active: true,
              role: { in: ['OWNER', 'DENTIST', 'SPECIALIST'] },
            },
          }))
        )
          throw new AppError(
            400,
            'INVALID_DOCTOR',
            'Elija un profesional activo para asignar este cobro.',
          );
        data.doctorId = body.doctorId;
      }
      return {
        kind: body.kind,
        siteId: body.siteId,
        day: new Date(body.day),
        label: body.label,
        reference: body.reference,
        amountCents: body.amountCents,
        data,
      };
    });
  }

  @Get('production/:memberId')
  @RequiresModule('FINANCE')
  @RequirePermission('reports:financial')
  production(@Param('memberId', ParseUUIDPipe) memberId: string, @Query('period') month: string) {
    const period = z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .parse(month);
    const start = new Date(period + '-01T00:00:00Z');
    const end = new Date(start);
    end.setUTCMonth(start.getUTCMonth() + 1);
    return this.prisma.tenant(async (tx) => {
      const totals = await tx.clinicOperation.aggregate({
        where: {
          kind: 'CASH_IN',
          day: { gte: start, lt: end },
          data: { path: ['doctorId'], equals: memberId },
        },
        _sum: { amountCents: true },
        _count: true,
      });
      return { productionCents: totals._sum.amountCents ?? 0, movements: totals._count };
    });
  }

  @Get('inventory')
  @RequiresModule('FINANCE')
  @RequirePermission('traceability:write')
  inventory() {
    return this.prisma.tenant(async (tx) => ({
      balances: await tx.$queryRaw<StockBalance[]>`SELECT site_id AS "siteId", reference,
        (array_agg(label ORDER BY created_at DESC, id DESC))[1] AS label, SUM(units)::float8 AS units
        FROM clinic_operations WHERE kind IN ('STOCK_IN','STOCK_OUT') GROUP BY site_id, reference ORDER BY label, reference`,
      recent: await tx.clinicOperation.findMany({
        where: { kind: { in: ['STOCK_IN', 'STOCK_OUT'] } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    }));
  }

  @Post('inventory')
  @RequiresModule('FINANCE')
  @RequirePermission('traceability:write')
  @ApiZodBody(StockMovement)
  stock(@Body(new ZodPipe(StockMovement)) body: z.infer<typeof StockMovement>) {
    return this.append(body, async (tx) => {
      const units = body.kind === 'STOCK_IN' ? body.quantity : -body.quantity;
      const balance = await tx.clinicOperation.aggregate({
        where: {
          siteId: body.siteId,
          reference: body.reference,
          kind: { in: ['STOCK_IN', 'STOCK_OUT'] },
        },
        _sum: { units: true },
      });
      if ((balance._sum.units ?? 0) + units < 0)
        throw new AppError(
          409,
          'LOW_STOCK',
          'La sede no tiene unidades suficientes para la salida.',
        );
      return {
        kind: body.kind,
        siteId: body.siteId,
        day: new Date(localDay()),
        label: body.label,
        reference: body.reference,
        units,
        data: { detail: body.detail },
      };
    });
  }

  @Get('lab')
  @RequiresModule('TRACE')
  @RequirePermission('traceability:write')
  labs() {
    return this.prisma.tenant((tx) =>
      tx.clinicOperation.findMany({
        where: { kind: 'LAB' },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
    );
  }

  @Post('lab')
  @RequiresModule('TRACE')
  @RequirePermission('traceability:write')
  @ApiZodBody(LabOrder)
  addLab(@Body(new ZodPipe(LabOrder)) body: z.infer<typeof LabOrder>) {
    return this.append(body, async (tx) => {
      if (
        await tx.clinicOperation.findFirst({
          where: { kind: 'LAB', data: { path: ['workCode'], equals: body.workCode } },
        })
      )
        throw new AppError(
          409,
          'DUPLICATE_ORDER',
          'La referencia de trabajo ya existe en esta clínica.',
        );
      return {
        kind: 'LAB',
        day: new Date(localDay()),
        siteId: body.siteId,
        label: body.label,
        reference: body.reference,
        data: { status: 'REQUESTED', workCode: body.workCode, dueOn: body.dueOn },
      };
    });
  }

  @Patch('lab/:id')
  @RequiresModule('TRACE')
  @RequirePermission('traceability:write')
  @ApiZodBody(LabChange)
  changeLab(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(LabChange)) body: z.infer<typeof LabChange>,
  ) {
    return this.prisma.tenant(async (tx) => {
      const previous = await tx.clinicOperation.findFirst({ where: { id, kind: 'LAB' } });
      if (!previous) throw new AppError(404, 'NOT_FOUND', 'No se encontró la orden.');
      const data = previous.data as Record<string, string>;
      const allowed =
        data.status === 'REQUESTED'
          ? ['IN_PROGRESS', 'CANCELLED']
          : data.status === 'IN_PROGRESS'
            ? ['RECEIVED', 'CANCELLED']
            : [];
      if (!allowed.includes(body.status))
        throw new AppError(409, 'INVALID_LAB_STATE', 'La orden ya cambió de estado.');
      const updated = await tx.clinicOperation.updateMany({
        where: { id, version: body.version },
        data: { data: { ...data, status: body.status }, version: { increment: 1 } },
      });
      if (!updated.count)
        throw new AppError(409, 'VERSION_CONFLICT', 'Recargue la orden antes de actualizarla.');
      await this.audit.record(tx, {
        action: 'UPDATE',
        entity: 'operations.lab',
        entityId: id,
        diff: { status: body.status },
      });
      return { id, status: body.status };
    });
  }

  @Get('chat')
  @RequirePermission('patient:read_demographics')
  chat() {
    return this.prisma.tenant((tx) =>
      tx.clinicOperation.findMany({
        where: { kind: 'CHAT' },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    );
  }

  @Post('chat')
  @RequirePermission('patient:read_demographics')
  @ApiZodBody(TeamMessage)
  message(@Body(new ZodPipe(TeamMessage)) body: z.infer<typeof TeamMessage>) {
    return this.append(body, async (tx) => {
      const user = await tx.user.findUniqueOrThrow({
        where: { id: currentTenant().userId },
        select: { fullName: true },
      });
      return {
        kind: 'CHAT',
        day: new Date(localDay()),
        label: body.text,
        reference: 'TEAM',
        data: { author: user.fullName },
      };
    });
  }

  private append(
    body: { requestKey: string; siteId?: string },
    prepare: (tx: Tx) => Promise<NewOperation>,
  ) {
    const ctx = currentTenant();
    const signature = createHash('sha256').update(JSON.stringify(body)).digest('hex');
    return this.prisma.tenant(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'operations:' + ctx.clinicId},0))`;
      const previous = await tx.clinicOperation.findFirst({
        where: { requestKey: body.requestKey },
      });
      if (previous) {
        if (
          previous.createdBy !== ctx.userId ||
          (previous.data as Record<string, string>).signature !== signature
        )
          throw new AppError(
            409,
            'DUPLICATE_KEY',
            'La operación ya fue registrada con otros datos.',
          );
        return { id: previous.id };
      }
      if (
        body.siteId &&
        !(await tx.site.findFirst({ where: { id: body.siteId, status: 'ACTIVE' } }))
      )
        throw new AppError(400, 'SITE_INVALID', 'Seleccione una sede activa de su clínica.');
      const row = await prepare(tx);
      const op = await tx.clinicOperation.create({
        data: {
          ...row,
          clinicId: ctx.clinicId,
          createdBy: ctx.userId,
          requestKey: body.requestKey,
          data: { ...row.data, signature },
        },
      });
      await this.audit.record(tx, {
        action: 'CREATE',
        entity: 'operations.' + row.kind,
        entityId: op.id,
        diff: { siteId: body.siteId, amountCents: row.amountCents, units: row.units },
      });
      return { id: op.id };
    });
  }
}

@Module({ controllers: [OperationsController], providers: [AssistantService] })
export class OperationsModule {}
