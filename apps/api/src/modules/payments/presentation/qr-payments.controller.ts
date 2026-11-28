import { randomUUID } from 'node:crypto';
import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { AuditService } from '../../../common/audit/audit.service';
import { PrismaService } from '../../../common/database/prisma.service';
import { AppError } from '../../../common/http/app-error';
import { ApiZodBody, ZodPipe } from '../../../common/http/zod';
import { currentTenant } from '../../../common/tenancy/tenant-context';
import { RequirePermission, RequiresModule } from '../../identity/decorators';
import { recordQrWebhook } from '../application/record-webhook';
import { QR_PAYMENT_PROVIDER, type QrPaymentProvider } from '../domain/qr-payment.port';
import { SimulatedQrAdapter } from '../infrastructure/simulated-qr.adapter';

export const CreateQrChargeDto = z.object({
  amount: z.string().regex(/^\d{1,7}(\.\d{1,2})?$/, 'Monto en USD con hasta 2 decimales'),
  description: z.string().min(3).max(120),
});

/**
 * Cobro por QR Deuna (D17). Fase 0: crear el cobro y consultar su estado. Registrar el pago en la
 * cuenta del paciente y conciliar llega en la Fase 3. Con el simulador, un botón imita al paciente
 * pagando: genera el mismo webhook firmado que enviaría DEUNA y recorre el mismo camino.
 */
@ApiTags('cobros')
@ApiBearerAuth()
@RequiresModule('FINANCE')
@Controller('payments/qr')
export class QrPaymentsController {
  constructor(
    @Inject(QR_PAYMENT_PROVIDER) private readonly resolveProvider: () => QrPaymentProvider,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private get provider() {
    return this.resolveProvider();
  }
  @Post()
  @RequirePermission('billing:collect')
  @ApiZodBody(CreateQrChargeDto)
  async create(@Body(new ZodPipe(CreateQrChargeDto)) dto: z.infer<typeof CreateQrChargeDto>) {
    const ctx = currentTenant();
    if (
      ctx.branches?.scope === 'none' ||
      (ctx.branches?.scope === 'all' && ctx.branches.sites.length > 1)
    )
      throw new AppError(400, 'SITE_REQUIRED', 'Seleccione la sucursal donde registrará el cobro.');
    const charge = await this.provider.createCharge({
      clinicId: ctx.clinicId,
      paymentId: randomUUID(),
      amount: dto.amount,
      description: dto.description,
      payer: { externalUserId: ctx.userId },
      idempotencyKey: randomUUID(),
    });
    await this.prisma.tenant(async (tx) => {
      await tx.engagementEntry.create({
        data: {
          clinicId: ctx.clinicId,
          kind: 'QR_CHARGE',
          key: charge.providerReference,
          data: { provider: charge.provider, amount: dto.amount },
        },
      });
      await this.audit.record(tx, {
        action: 'CREATE',
        entity: 'qr_charge',
        entityId: charge.providerReference,
        diff: { amount: dto.amount, provider: charge.provider },
      });
    });
    return { ...charge, amount: dto.amount, description: dto.description };
  }

  private async checkReference(token: string) {
    const exists = await this.prisma.tenant((tx) =>
      tx.engagementEntry.findFirst({
        where: { kind: 'QR_CHARGE', key: token },
        select: { id: true },
      }),
    );
    if (!exists) throw new AppError(404, 'NOT_FOUND', 'Cobro no encontrado.');
  }
  @Get(':token')
  @RequirePermission('billing:collect')
  async status(@Param('token') token: string) {
    await this.checkReference(token);
    return this.provider.getStatus(token).catch(() => {
      throw new AppError(404, 'NOT_FOUND', 'Cobro no encontrado.');
    });
  }

  /** Solo con el simulador: el "paciente" paga → webhook firmado → verificación → webhook_events. */
  @Post(':token/simulate-paid')
  @HttpCode(200)
  @RequirePermission('billing:collect')
  async simulate(@Param('token') token: string) {
    await this.checkReference(token);
    if (!(this.provider instanceof SimulatedQrAdapter))
      throw new AppError(409, 'NOT_SIMULATOR', 'Solo disponible con el simulador de Deuna.');
    const { body, headers } = this.provider.simulatePayment(token);
    const result = await recordQrWebhook(this.prisma, this.provider, body, headers);
    if (!result) throw new AppError(500, 'SIGNATURE', 'La firma del webhook simulado no coincide.');
    return { ...result.event, duplicate: result.duplicate, signatureVerified: true };
  }
}
