import type { PrismaService } from '../../../common/database/prisma.service';
import type { QrPaymentProvider, QrWebhookEvent, WebhookHeaders } from '../domain/qr-payment.port';

/**
 * Verifica la firma y guarda el evento en webhook_events (UNIQUE provider+external_id → idempotente).
 * Lo usan el webhook real de Deuna y el botón de demostración del simulador: mismo camino, mismas reglas.
 */
export async function recordQrWebhook(
  prisma: PrismaService,
  provider: QrPaymentProvider,
  raw: Buffer,
  headers: WebhookHeaders,
): Promise<{ event: QrWebhookEvent; duplicate: boolean } | null> {
  if (!provider.verifyWebhook(raw, headers)) return null;
  const event = provider.parseWebhook(raw);
  const inserted = await prisma.client.$executeRaw`
    INSERT INTO webhook_events (provider, external_id, signature_ok, payload)
    VALUES (${provider.key === 'DEUNA' ? 'DEUNA' : 'DEUNA_SIMULATOR'}, ${event.externalId}, true, ${raw.toString('utf8')}::jsonb)
    ON CONFLICT (provider, external_id) DO NOTHING`;
  return { event, duplicate: inserted === 0 };
}
