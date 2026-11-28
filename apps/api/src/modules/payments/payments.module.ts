import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../common/config/env';
import { QR_PAYMENT_PROVIDER } from './domain/qr-payment.port';
import { DeunaAdapter } from './infrastructure/deuna.adapter';
import { SimulatedQrAdapter } from './infrastructure/simulated-qr.adapter';
import { DeunaWebhookController } from './presentation/deuna-webhook.controller';
import { QrPaymentsController } from './presentation/qr-payments.controller';

/**
 * Cobros. Fase 0: puerto de cobro por QR (Deuna) con adaptador real y simulador.
 * Tarjeta y link de pago (Payphone/Kushki) siguen simulados (D-031).
 * En una instancia propia las credenciales de Deuna vienen de .env; en el SaaS cada clínica tendrá
 * su propia cuenta de comercio y sus llaves cifradas en clinic_settings (Fase 1).
 */
@Module({
  controllers: [DeunaWebhookController, QrPaymentsController],
  providers: [
    {
      provide: QR_PAYMENT_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        config.get('QR_PAYMENT_PROVIDER', { infer: true }) === 'deuna'
          ? new DeunaAdapter({
              environment: config.get('DEUNA_ENV', { infer: true }),
              privateKey: config.get('DEUNA_PRIVATE_KEY', { infer: true }) ?? '',
              publicKey: config.get('DEUNA_PUBLIC_KEY', { infer: true }) ?? '',
              storeCode: config.get('DEUNA_STORE_CODE', { infer: true }) ?? '',
              notifyUrl: config.get('DEUNA_NOTIFY_URL', { infer: true }),
              paymentMethod: config.get('DEUNA_PAYMENT_METHOD', { infer: true }),
              processor: config.get('DEUNA_PROCESSOR', { infer: true }),
            })
          : new SimulatedQrAdapter(),
    },
  ],
  exports: [QR_PAYMENT_PROVIDER],
})
export class PaymentsModule {}
