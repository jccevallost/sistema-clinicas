import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../../common/database/prisma.service';
import { RequirePermission } from '../identity/decorators';

@ApiTags('auditoría')
@ApiBearerAuth()
@Controller('audit')
export class AuditController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermission('audit:read')
  async list(
    @Query('entity') entity?: string,
    @Query('entityId') entityId?: string,
    @Query('patientId') patientId?: string,
    @Query('limit') limit = '100',
  ) {
    const rows = await this.prisma.tenant((tx) =>
      tx.auditLog.findMany({
        where: {
          ...(entity ? { entity } : {}),
          ...(entityId ? { entityId } : {}),
          ...(patientId ? { patientId } : {}),
        },
        orderBy: { id: 'desc' },
        take: Math.min(Number(limit) || 100, 500),
      }),
    );
    return rows.map((r) => ({ ...r, id: r.id.toString() }));
  }

  /** Verifica la cadena de hash de la clínica activa. Vacío = íntegra. */
  @Get('verify')
  @RequirePermission('audit:read')
  async verify() {
    const problems = await this.prisma.tenant(
      (tx) =>
        tx.$queryRaw<
          Array<{ id: bigint | null; problem: string }>
        >`SELECT id, problem FROM audit_verify_chain()`,
    );
    return {
      intact: problems.length === 0,
      problems: problems.map((p) => ({ id: p.id?.toString() ?? null, problem: p.problem })),
    };
  }
}
