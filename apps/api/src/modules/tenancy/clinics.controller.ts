import { Body, Controller, Get, Patch, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UpdateModuleDto } from '@dental/shared';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/database/prisma.service';
import { AppError } from '../../common/http/app-error';
import { ApiZodBody, ZodPipe } from '../../common/http/zod';
import { OutboxService } from '../../common/outbox/outbox.service';
import { currentTenant } from '../../common/tenancy/tenant-context';
import { RequirePermission } from '../identity/decorators';

/** Configuración sin código de la clínica (§8.1.8). Cada clave se valida aquí. */
export const ClinicSettingsSchema = z
  .object({
    sessionIdleMinutes: z.number().int().min(5).max(480).optional(),
    /** Horario permitido de envío de mensajes (protocolos, §8.3.4). */
    messagingWindow: z
      .object({ start: z.string().regex(/^\d{2}:\d{2}$/), end: z.string().regex(/^\d{2}:\d{2}$/) })
      .optional(),
    presentQuoteThresholdUsd: z.number().min(0).optional(),
  })
  .strict();

export const UpdateClinicDto = z
  .object({
    name: z.string().min(2).max(120).optional(),
    legalName: z.string().max(200).optional(),
    ruc: z
      .string()
      .regex(/^\d{13}$/)
      .optional(),
    brandColors: z
      .object({
        primary: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .optional(),
        accent: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .optional(),
      })
      .optional(),
    settings: ClinicSettingsSchema.optional(),
  })
  .strict();

@ApiTags('clínica')
@ApiBearerAuth()
@Controller('clinics/current')
export class ClinicsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  @Get()
  get() {
    return this.prisma.tenant((tx) =>
      tx.clinic.findUniqueOrThrow({
        where: { id: currentTenant().clinicId },
        select: {
          id: true,
          name: true,
          legalName: true,
          ruc: true,
          slug: true,
          brandColors: true,
          timezone: true,
          deploymentMode: true,
          settings: true,
          sites: {
            where: { id: { in: currentTenant().branches?.sites.map((s) => s.id) ?? [] } },
            select: {
              id: true,
              name: true,
              address: true,
              timezone: true,
              phoneE164: true,
              whatsappPhoneId: true,
              openingHours: true,
            },
          },
          modules: { select: { moduleCode: true, enabled: true } },
        },
      }),
    );
  }

  @Patch()
  @RequirePermission('config:clinic')
  @ApiZodBody(UpdateClinicDto)
  update(@Body(new ZodPipe(UpdateClinicDto)) dto: z.infer<typeof UpdateClinicDto>) {
    const ctx = currentTenant();
    return this.prisma.tenant(async (tx) => {
      const before = await tx.clinic.findUniqueOrThrow({ where: { id: ctx.clinicId } });
      const settings = dto.settings
        ? { ...(before.settings as object), ...dto.settings }
        : undefined;
      const after = await tx.clinic.update({
        where: { id: ctx.clinicId },
        data: { ...dto, settings, updatedBy: ctx.userId },
      });
      await this.audit.record(tx, {
        action: 'UPDATE',
        entity: 'clinic',
        entityId: ctx.clinicId,
        diff: { ...dto },
      });
      return {
        id: after.id,
        name: after.name,
        brandColors: after.brandColors,
        settings: after.settings,
      };
    });
  }

  @Put('modules')
  @RequirePermission('config:clinic')
  @ApiZodBody(UpdateModuleDto)
  setModule(@Body(new ZodPipe(UpdateModuleDto)) dto: z.infer<typeof UpdateModuleDto>) {
    if (dto.module === 'BASE' && !dto.enabled)
      throw new AppError(400, 'BASE_REQUIRED', 'El módulo Base es obligatorio.');
    const ctx = currentTenant();
    return this.prisma.tenant(async (tx) => {
      const row = await tx.clinicModule.upsert({
        where: { clinicId_moduleCode: { clinicId: ctx.clinicId, moduleCode: dto.module } },
        create: {
          clinicId: ctx.clinicId,
          moduleCode: dto.module,
          enabled: dto.enabled,
          config: (dto.config ?? {}) as object,
          updatedBy: ctx.userId,
        },
        update: {
          enabled: dto.enabled,
          ...(dto.config ? { config: dto.config as object } : {}),
          updatedBy: ctx.userId,
        },
      });
      await this.audit.record(tx, {
        action: 'UPDATE',
        entity: 'clinic_module',
        entityId: dto.module,
        diff: { enabled: dto.enabled },
      });
      await this.outbox.publish(tx, 'clinic.module_changed', {
        module: dto.module,
        enabled: dto.enabled,
      });
      return row;
    });
  }

  /** Consumo del mes por métrica (mensajes, IA, facturas) — panel de consumo §9/§15. */
  @Get('usage')
  @RequirePermission('config:clinic')
  usage(@Query('period') period?: string) {
    const p =
      period && /^\d{4}-\d{2}$/.test(period)
        ? period
        : new Intl.DateTimeFormat('en-CA', {
            timeZone:
              currentTenant().branches?.sites.find((s) => s.id === currentTenant().branches?.scope)
                ?.timezone ?? 'America/Guayaquil',
            year: 'numeric',
            month: '2-digit',
          }).format(new Date());
    return this.prisma.tenant((tx) =>
      tx.usageCounter.findMany({ where: { period: p }, orderBy: { metric: 'asc' } }),
    );
  }
}
