import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { isPermission, ROLES } from '@dental/domain';
import { CreateMembershipDto } from '@dental/shared';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/database/prisma.service';
import { AppError } from '../../common/http/app-error';
import { ApiZodBody, ZodPipe } from '../../common/http/zod';
import { OutboxService } from '../../common/outbox/outbox.service';
import { currentTenant } from '../../common/tenancy/tenant-context';
import { hashPassword } from '../identity/auth.service';
import { RequirePermission } from '../identity/decorators';

const permissionKey = z.string().refine(isPermission, 'Permiso desconocido');
export const UpdateMembershipDto = z
  .object({
    role: z.enum(ROLES).exclude(['PATIENT', 'LAB_EXTERNAL']).optional(),
    active: z.boolean().optional(),
    specialty: z.string().max(80).nullable().optional(),
    permissionsOverride: z
      .object({
        grant: z
          .record(
            permissionKey,
            z.object({
              scope: z.enum(['ALL', 'SITE', 'OWN', 'ASSIGNED']),
              maxDiscountPct: z.number().min(0).max(100).optional(),
            }),
          )
          .optional(),
        revoke: z.array(permissionKey).optional(),
      })
      .nullable()
      .optional(),
  })
  .strict();

const select = {
  assignments: { select: { siteId: true } },
  id: true,
  role: true,
  active: true,
  specialty: true,
  permissionsOverride: true,
  user: { select: { id: true, fullName: true, email: true, totpEnabled: true } },
} as const;

@ApiTags('usuarios y roles')
@ApiBearerAuth()
@Controller('memberships')
export class MembershipsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  @Get()
  @RequirePermission('config:users')
  list() {
    return this.prisma.tenant((tx) =>
      tx.clinicMembership.findMany({
        where: { clinicId: currentTenant().clinicId },
        select,
        orderBy: { createdAt: 'asc' },
      }),
    );
  }

  /**
   * Agrega un usuario a la clínica. Si el correo ya existe (p. ej. un especialista de otra clínica),
   * se reutiliza la misma identidad: un acceso, varias clínicas, datos aislados (D12).
   */
  @Post()
  @RequirePermission('config:users')
  @ApiZodBody(CreateMembershipDto)
  async create(@Body(new ZodPipe(CreateMembershipDto)) dto: z.infer<typeof CreateMembershipDto>) {
    const ctx = currentTenant();
    const existing = await this.prisma.client.user.findUnique({ where: { email: dto.email } });
    const user =
      existing ??
      (await this.prisma.client.user.create({
        data: {
          email: dto.email,
          fullName: dto.fullName,
          status: dto.initialPassword ? 'ACTIVE' : 'INVITED',
          passwordHash: dto.initialPassword ? await hashPassword(dto.initialPassword) : null,
          passwordChangedAt: dto.initialPassword ? new Date() : null,
        },
      }));
    return this.prisma.tenant(async (tx) => {
      const m = await tx.clinicMembership.create({
        data: {
          clinicId: ctx.clinicId,
          userId: user.id,
          role: dto.role,
          specialty: dto.specialty,
          createdBy: ctx.userId,
        },
        select,
      });
      await this.audit.record(tx, {
        action: 'CREATE',
        entity: 'membership',
        entityId: m.id,
        diff: { email: dto.email, role: dto.role, existingUser: !!existing },
      });
      await this.outbox.publish(tx, 'membership.created', {
        membershipId: m.id,
        userId: user.id,
        role: dto.role,
      });
      return m;
    });
  }

  @Patch(':id')
  @RequirePermission('config:users')
  @ApiZodBody(UpdateMembershipDto)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(UpdateMembershipDto)) dto: z.infer<typeof UpdateMembershipDto>,
  ) {
    const ctx = currentTenant();
    return this.prisma.tenant(async (tx) => {
      const before = await tx.clinicMembership.findFirst({ where: { id, clinicId: ctx.clinicId } });
      if (!before) throw new AppError(404, 'NOT_FOUND', 'Usuario no encontrado en esta clínica.');
      const losesOwner =
        before.role === 'OWNER' && ((dto.role && dto.role !== 'OWNER') || dto.active === false);
      if (
        losesOwner &&
        (await tx.clinicMembership.count({
          where: { clinicId: ctx.clinicId, role: 'OWNER', active: true },
        })) <= 1
      ) {
        throw new AppError(
          409,
          'LAST_OWNER',
          'La clínica debe conservar al menos un Dueño activo.',
        );
      }
      const after = await tx.clinicMembership.update({
        where: { id },
        data: {
          ...dto,
          permissionsOverride:
            dto.permissionsOverride === null
              ? undefined
              : (dto.permissionsOverride as object | undefined),
          updatedBy: ctx.userId,
        },
        select,
      });
      await this.audit.record(tx, {
        action: 'UPDATE',
        entity: 'membership',
        entityId: id,
        diff: { before: { role: before.role, active: before.active }, after: dto },
      });
      return after;
    });
  }
}
