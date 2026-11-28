import { Body, Controller, Get, Headers, Post, Query } from '@nestjs/common';
import { ClinicConfig } from '../../common/config/clinic-config';
import { createHash, timingSafeEqual } from 'node:crypto';
import { daysInclusive, localDay } from '@dental/shared';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/database/prisma.service';
import { AppError } from '../../common/http/app-error';
import { currentTenant } from '../../common/tenancy/tenant-context';
import { Public, RequirePermission, RequiresModule } from '../identity/decorators';
import { activeClinic, publicContext } from './booking';
import { connectedAds, readPlatformCosts } from './ad-platforms';
import { marketingReport, saveSpend, Spend } from './marketing';

const range = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine(
    (x) => x.from <= x.to && daysInclusive(x.from, x.to) <= 366,
    'Seleccione un período de hasta un año.',
  );
const batch = z.array(Spend).min(1).max(366);
@Controller('marketing')
export class MarketingController {
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditService,
    private readonly config: ClinicConfig,
  ) {}
  @Get('report')
  @RequirePermission('reports:financial')
  @RequiresModule('FINANCE')
  report(@Query('from') start: string, @Query('to') end: string) {
    const { from, to } = range.parse({ from: start, to: end });
    return this.db.tenant(async (tx) => {
      const result = await marketingReport(tx, from, to);
      await this.audit.record(tx, {
        action: 'READ',
        entity: 'marketing.report',
        diff: { from, to },
      });
      return { ...result, connected: connectedAds(this.config, currentTenant().clinicId) };
    });
  }
  @Post('sync')
  @RequirePermission('reports:financial')
  @RequiresModule('FINANCE')
  async sync(@Body() body: unknown) {
    const { from, to } = range.parse(body),
      { platform } = z.object({ platform: z.enum(['Meta', 'Google', 'TikTok']) }).parse(body);
    const clinicId = currentTenant().clinicId;
    if (to > localDay() || daysInclusive(from, to) > 31)
      throw new AppError(400, 'ADS_RANGE', 'Seleccione hasta 31 días transcurridos.');
    if (!connectedAds(this.config, clinicId).includes(platform))
      throw new AppError(503, 'ADS_OFFLINE', 'La cuenta de anuncios no está conectada.');
    const rows = await readPlatformCosts(this.config, platform, from, to);
    return rows.length ? this.store(clinicId, rows, platform + ' Ads') : { count: 0 };
  }
  @Post('spend')
  @RequirePermission('reports:financial')
  @RequiresModule('FINANCE')
  save(@Body() body: unknown) {
    return this.store(currentTenant().clinicId, body, 'panel');
  }
  @Public()
  @Post('import-spend')
  import(@Body() body: unknown, @Headers('authorization') bearer: string | undefined) {
    const secret = this.config.get<string>('ADS_IMPORT_SECRET'),
      clinicId = this.config.get<string>('CHANNEL_CLINIC_ID');
    if (
      !clinicId ||
      !secret ||
      !bearer ||
      !timingSafeEqual(
        createHash('sha256').update(bearer).digest(),
        createHash('sha256')
          .update('Bearer ' + secret)
          .digest(),
      )
    )
      throw new AppError(403, 'IMPORT_DISABLED', 'Integración de gasto no disponible.');
    return this.store(clinicId, body, 'integración');
  }
  private store(clinicId: string, body: unknown, source: string) {
    const rows = batch.parse(body);
    if (rows.some((r) => r.day > localDay()))
      throw new AppError(400, 'FUTURE_SPEND', 'Registre inversión efectuada hasta hoy.');
    return this.db.tenant(async (tx) => {
      await activeClinic(tx, clinicId);
      if (
        !(await tx.clinicModule.count({
          where: { clinicId, moduleCode: 'FINANCE', enabled: true },
        }))
      )
        throw new AppError(403, 'MODULE_DISABLED', 'Módulo financiero desactivado.');
      for (const row of rows) await saveSpend(tx, clinicId, row, source);
      await this.audit.record(tx, {
        action: 'UPDATE',
        entity: 'marketing.spend',
        override: { clinicId },
        diff: { count: rows.length, source },
      });
      return { count: rows.length };
    }, publicContext(clinicId));
  }
}
