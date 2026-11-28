import { Body, Controller, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { isTimeZone } from '@dental/shared';
import { z } from 'zod';
import { PrismaService } from '../../common/database/prisma.service';
import { currentTenant } from '../../common/tenancy/tenant-context';
import { AuditService } from '../../common/audit/audit.service';
import { AppError } from '../../common/http/app-error';
import { ApiZodBody } from '../../common/http/zod';
import { RequirePermission } from '../identity/decorators';
const Site = z.object({
  name: z.string().trim().min(2).max(120),
  timezone: z.string().max(100).refine(isTimeZone, 'Seleccione una zona IANA válida.'),
  address: z.string().trim().max(240).optional(),
  phoneE164: z
    .string()
    .regex(/^\+[1-9]\d{7,14}$/)
    .nullable()
    .optional(),
});
const hour = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const branch = Site.extend({
  whatsappPhoneId: z
    .string()
    .regex(/^\d{1,30}$/)
    .nullable()
    .optional(),
  openingHours: z
    .partialRecord(
      z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']),
      z.array(z.tuple([hour, hour]).refine(([a, b]) => a < b)).max(4),
    )
    .optional(),
}).strict();
const assignments = z.object({ siteIds: z.array(z.uuid()).min(1).max(100) });
@ApiBearerAuth()
@Controller('sites')
export class SitesController {
  constructor(
    private db: PrismaService,
    private audit: AuditService,
  ) {}
  @Post()
  @RequirePermission('config:clinic')
  @ApiZodBody(branch)
  create(@Body() raw: unknown) {
    const input = branch.parse(raw);
    return this.db.tenant(async (tx) => {
      const ctx = currentTenant();
      const site = await tx.site.create({
        data: { ...input, clinicId: ctx.clinicId, createdBy: ctx.userId },
      });
      await this.audit.record(tx, {
        action: 'CREATE',
        entity: 'site',
        entityId: site.id,
        diff: input,
      });
      return site;
    });
  }
  @Patch(':id')
  @RequirePermission('config:clinic')
  @ApiZodBody(branch.partial())
  edit(@Param('id', ParseUUIDPipe) id: string, @Body() raw: unknown) {
    const input = branch.partial().parse(raw);
    return this.db.tenant(async (tx) => {
      const ctx = currentTenant();
      if (!ctx.branches?.sites.some((site) => site.id === id))
        throw new AppError(404, 'SITE_MISSING', 'Sucursal no disponible.');
      const site = await tx.site.update({
        where: { id },
        data: { ...input, updatedBy: ctx.userId },
      });
      await this.audit.record(tx, { action: 'UPDATE', entity: 'site', entityId: id, diff: input });
      return site;
    });
  }
  @Put('assignments/:id')
  @RequirePermission('config:users')
  @ApiZodBody(assignments)
  assign(@Param('id', ParseUUIDPipe) id: string, @Body() raw: unknown) {
    const ids = [...new Set(assignments.parse(raw).siteIds)],
      ctx = currentTenant();
    return this.db.tenant(async (tx) => {
      if (!ctx.branches?.all || !ids.every((id) => ctx.branches?.sites.some((s) => s.id === id)))
        throw new AppError(403, 'SITE_FORBIDDEN', 'Sin acceso para asignar estas sucursales.');
      const rows = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM clinic_memberships WHERE clinic_id=${ctx.clinicId}::uuid AND id=${id}::uuid FOR UPDATE`;
      if (!rows.length) throw new AppError(404, 'NOT_FOUND', 'Usuario no disponible.');
      await tx.memberSite.deleteMany({ where: { membershipId: id } });
      await tx.memberSite.createMany({
        data: ids.map((siteId) => ({ siteId, clinicId: ctx.clinicId, membershipId: id })),
      });
      await this.audit.record(tx, {
        action: 'UPDATE',
        entity: 'membership.sites',
        entityId: id,
        diff: { siteIds: ids },
      });
      return { siteIds: ids };
    });
  }
}
