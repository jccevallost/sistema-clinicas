import {
  Controller,
  HttpCode,
  Inject,
  Logger,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiExcludeEndpoint } from '@nestjs/swagger';
import { Public } from '../../identity/decorators';
import { PrismaService } from '../../../common/database/prisma.service';
import { recordQrWebhook } from '../application/record-webhook';
import {
  QR_PAYMENT_PROVIDER,
  type QrPaymentProvider,
  type WebhookHeaders,
} from '../domain/qr-payment.port';

type RawRequest = { rawBody?: Buffer; headers: WebhookHeaders };

/**
 * Recibe las notificaciones de Deuna. Responde rápido y solo persiste:
 * la firma se verifica sobre el cuerpo crudo, y el evento se guarda en webhook_events con
 * UNIQUE(provider, external_id) → los reintentos y duplicados de DEUNA no tienen efecto doble.
 * La aplicación del pago (payments.status, conciliación, auditoría) la hace el worker de la cola
 * `webhooks`, que resuelve la clínica a partir de order_id (Fase 1).
 */
@Controller('webhooks/deuna')
export class DeunaWebhookController {
  private readonly log = new Logger(DeunaWebhookController.name);

  constructor(
    @Inject(QR_PAYMENT_PROVIDER) private readonly resolveProvider: () => QrPaymentProvider,
    private readonly prisma: PrismaService,
  ) {}

  private get provider() {
    return this.resolveProvider();
  }
  @Public()
  @Post()
  @HttpCode(200)
  @ApiExcludeEndpoint()
  async receive(@Req() req: RawRequest) {
    const result = req.rawBody
      ? await recordQrWebhook(this.prisma, this.provider, req.rawBody, req.headers)
      : null;
    if (!result) {
      this.log.warn('Webhook de Deuna con firma inválida o sin cuerpo; descartado.');
      throw new UnauthorizedException({ code: 'INVALID_SIGNATURE', message: 'Firma inválida.' });
    }
    return { received: true, duplicate: result.duplicate };
  }
}
