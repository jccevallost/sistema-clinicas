import { Module } from '@nestjs/common';
import { ClinicConfig } from '../../common/config/clinic-config';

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
      inject: [ClinicConfig],
      useFactory: (config: ClinicConfig) => {
        const simulator = new SimulatedQrAdapter();
        return () =>
          config.get('QR_PAYMENT_PROVIDER') === 'deuna'
            ? new DeunaAdapter({
                environment: config.getOrThrow('DEUNA_ENV'),
                privateKey: config.get('DEUNA_PRIVATE_KEY') ?? '',
                publicKey: config.get('DEUNA_PUBLIC_KEY') ?? '',
                storeCode: config.get('DEUNA_STORE_CODE') ?? '',
                notifyUrl: config.get('DEUNA_NOTIFY_URL'),
                paymentMethod: config.getOrThrow('DEUNA_PAYMENT_METHOD'),
                processor: config.getOrThrow('DEUNA_PROCESSOR'),
              })
            : simulator;
      },
    },
  ],
  exports: [QR_PAYMENT_PROVIDER],
})
export class PaymentsModule {}
