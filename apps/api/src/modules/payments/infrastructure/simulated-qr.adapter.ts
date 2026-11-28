import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { mapDeunaPaymentStatus } from '../domain/deuna-status';
import { parseDeunaWebhook } from './deuna.adapter';
import {
  toMinorUnits,
  type QrCharge,
  type QrChargeInput,
  type QrPaymentProvider,
  type QrStatus,
  type QrWebhookEvent,
  type WebhookHeaders,
} from '../domain/qr-payment.port';

/**
 * Simulador de Deuna para desarrollo y demos. Imita el contrato real
 * (order_token, estados de payment.data.status, webhook firmado con HMAC-SHA256 + Base64)
 * para que el cambio al adaptador real sea solo de configuración.
 */
export class SimulatedQrAdapter implements QrPaymentProvider {
  readonly key = 'SIMULATOR' as const;
  private readonly orders = new Map<string, { status: string; orderId: string; cents: number }>();

  constructor(private readonly secret = 'simulador-deuna-solo-desarrollo') {}

  async createCharge(input: QrChargeInput): Promise<QrCharge> {
    const cents = toMinorUnits(input.amount);
    const token = `sim_${randomUUID()}`;
    this.orders.set(token, { status: 'pending', orderId: input.paymentId, cents });
    return {
      provider: 'SIMULATOR',
      providerReference: token,
      status: 'PENDING',
      display: { kind: 'simulated-qr', payload: `SIMULADOR-DEUNA:${token}:${cents}` },
    };
  }

  async getStatus(token: string): Promise<QrStatus> {
    const order = this.orders.get(token);
    if (!order) throw new Error('Orden simulada inexistente');
    return {
      providerReference: token,
      status: mapDeunaPaymentStatus(order.status),
      rawStatus: order.status,
    };
  }

  /** Para la demo: "el paciente pagó". Devuelve el webhook firmado que enviaría DEUNA. */
  simulatePayment(token: string, status: 'processed' | 'denied' | 'expired' = 'processed') {
    const order = this.orders.get(token);
    if (!order) throw new Error('Orden simulada inexistente');
    order.status = status;
    const body = Buffer.from(
      JSON.stringify({
        order: {
          token,
          order_id: order.orderId,
          status: 'succeeded',
          currency: 'USD',
          total_amount: order.cents,
          payment: { data: { status, processor: 'deuna_wallet' } },
        },
      }),
    );
    return {
      body,
      headers: { 'x-signature': createHmac('sha256', this.secret).update(body).digest('base64') },
    };
  }

  verifyWebhook(rawBody: Buffer, headers: WebhookHeaders): boolean {
    const v = headers['x-signature'];
    const received = Array.isArray(v) ? v[0] : v;
    if (!received) return false;
    const a = Buffer.from(received);
    const b = Buffer.from(createHmac('sha256', this.secret).update(rawBody).digest('base64'));
    return a.length === b.length && timingSafeEqual(a, b);
  }

  parseWebhook(rawBody: Buffer): QrWebhookEvent {
    return parseDeunaWebhook(rawBody);
  }
}
