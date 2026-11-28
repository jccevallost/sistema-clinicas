import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { mapDeunaPaymentStatus } from '../domain/deuna-status';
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
 * Adaptador de Deuna (billetera de Banco Pichincha) a través de la plataforma DEUNA (docs.deuna.com).
 *
 * Flujo documentado:
 *   1. POST {base}/merchants/orders  (X-Api-Key = llave privada) → order_token
 *   2. El portal del paciente abre el widget DEUNA con la llave pública y el order_token;
 *      el widget muestra el QR dinámico (15 min) o el código de 6 dígitos (3 min) según la
 *      configuración del procesador "Deuna Wallet" en el Admin de DEUNA.
 *   3. Confirmación: webhook notify_order (firma X-Signature, HMAC-SHA256 + Base64 con la llave privada)
 *      o consulta GET {base}/merchants/orders/{order_token}. Los callbacks del widget NO son prueba de pago.
 *
 * PENDIENTE DE CONFIRMAR con el TAM de DEUNA en sandbox (docs/integraciones/DEUNA.md):
 *   - el sobre exacto del cuerpo de POST /merchants/orders (aquí: { order: {...} });
 *   - la cadena exacta que se firma en el webhook (aquí: el cuerpo crudo);
 *   - la forma exacta de la respuesta de GET /merchants/orders/{token}.
 */
export type DeunaConfig = {
  environment: 'sandbox' | 'production';
  privateKey: string;
  publicKey: string;
  storeCode: string;
  /** URL pública de nuestro webhook (https). Sin ella, solo queda la consulta por polling. */
  notifyUrl?: string;
  /** Valores del widget documentados para la billetera Deuna. */
  paymentMethod: string;
  processor: string;
  fetchImpl?: typeof fetch;
};

export const DEUNA_BASE_URL = {
  sandbox: 'https://api.sandbox.deuna.io',
  production: 'https://api.deuna.io',
} as const;

export class DeunaAdapter implements QrPaymentProvider {
  readonly key = 'DEUNA' as const;
  private readonly base: string;
  private readonly http: typeof fetch;

  constructor(private readonly cfg: DeunaConfig) {
    if (!cfg.privateKey || !cfg.publicKey || !cfg.storeCode) {
      throw new Error(
        'Deuna: faltan credenciales (llave privada, llave pública y store code). Ver docs/integraciones/DEUNA.md.',
      );
    }
    this.base = DEUNA_BASE_URL[cfg.environment];
    this.http = cfg.fetchImpl ?? fetch;
  }

  /** Cuerpo de la orden con los nombres de campo documentados. Montos en centavos; sub_total + impuestos = total. */
  buildOrder(input: QrChargeInput) {
    const total = toMinorUnits(input.amount);
    const money = (amount: number) => ({ amount, currency: 'USD', currency_symbol: '$' });
    return {
      order: {
        order_id: input.paymentId,
        store_code: this.cfg.storeCode,
        currency: 'USD',
        // Servicios de salud: IVA 0 % hoy (D-022). Si cambia, el impuesto se calcula por ítem antes de llegar aquí.
        sub_total: total,
        total_tax_amount: 0,
        items_total_amount: total,
        total_amount: total,
        items: [
          {
            id: input.paymentId,
            name: input.description.slice(0, 120),
            description: input.description.slice(0, 250),
            quantity: 1,
            type: 'service',
            taxable: false,
            unit_price: money(total),
            total_amount: { ...money(total), original_amount: total, total_discount: 0 },
          },
        ],
        ...(input.expiresAt ? { expires_at: input.expiresAt.toISOString() } : {}),
        ...(this.cfg.notifyUrl ? { webhook_urls: { notify_order: this.cfg.notifyUrl } } : {}),
        // Sin datos clínicos: solo identificadores técnicos.
        metadata: { clinic_id: input.clinicId, payment_id: input.paymentId },
      },
    };
  }

  async createCharge(input: QrChargeInput): Promise<QrCharge> {
    const res = await this.http(`${this.base}/merchants/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Key': this.cfg.privateKey,
        'X-Idempotency-Key': input.idempotencyKey,
        'X-Store-Code': this.cfg.storeCode,
      },
      body: JSON.stringify(this.buildOrder(input)),
    });
    const body = (await safeJson(res)) as {
      order_token?: string;
      token?: string;
      order?: { token?: string };
    } | null;
    if (!res.ok)
      throw new DeunaError(`Deuna rechazó la orden (HTTP ${res.status})`, res.status, body);
    const orderToken = body?.order_token ?? body?.order?.token ?? body?.token;
    if (!orderToken) throw new DeunaError('Deuna no devolvió order_token', res.status, body);
    return {
      provider: 'DEUNA',
      providerReference: orderToken,
      status: 'PENDING',
      display: {
        kind: 'deuna-widget',
        orderToken,
        publicKey: this.cfg.publicKey,
        environment: this.cfg.environment,
        paymentMethod: this.cfg.paymentMethod,
        processor: this.cfg.processor,
      },
    };
  }

  async getStatus(orderToken: string): Promise<QrStatus> {
    const res = await this.http(`${this.base}/merchants/orders/${encodeURIComponent(orderToken)}`, {
      headers: { 'X-Api-Key': this.cfg.privateKey },
    });
    const body = await safeJson(res);
    if (!res.ok)
      throw new DeunaError(`Deuna no respondió el estado (HTTP ${res.status})`, res.status, body);
    const raw = extractPaymentStatus(body);
    return { providerReference: orderToken, status: mapDeunaPaymentStatus(raw), rawStatus: raw };
  }

  verifyWebhook(rawBody: Buffer, headers: WebhookHeaders): boolean {
    const received = header(headers, 'x-signature') ?? header(headers, 'x-deuna-signature');
    if (!received) return false;
    const expected = createHmac('sha256', this.cfg.privateKey).update(rawBody).digest('base64');
    const a = Buffer.from(received.trim());
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  parseWebhook(rawBody: Buffer): QrWebhookEvent {
    return parseDeunaWebhook(rawBody);
  }
}

const webhookPayment = z
  .object({ data: z.object({ status: z.string().max(128).nullish() }).nullish() })
  .nullish();
const webhookBody = z.object({
  order: z.object({
    token: z.string().min(1).max(512),
    order_id: z.string().max(512).nullish(),
    payment: webhookPayment,
  }),
  payment: webhookPayment,
});
export function parseDeunaWebhook(rawBody: Buffer): QrWebhookEvent {
  const body = webhookBody.parse(JSON.parse(rawBody.toString('utf8')));
  const token = body.order.token;
  const raw = body.order.payment?.data?.status ?? body.payment?.data?.status ?? null;
  return {
    externalId: `${token}:${raw ?? 'unknown'}`,
    providerReference: token,
    merchantOrderId: body.order?.order_id ?? null,
    status: mapDeunaPaymentStatus(raw),
    rawStatus: raw,
  };
}

/** La autoridad es order.payment.data.status (o payment.data.status si viene sin envolver). */
function extractPaymentStatus(body: unknown): string | null {
  const b = body as {
    order?: { payment?: { data?: { status?: string } } };
    payment?: { data?: { status?: string } };
  } | null;
  return b?.order?.payment?.data?.status ?? b?.payment?.data?.status ?? null;
}

function header(headers: WebhookHeaders, name: string): string | undefined {
  const v = headers[name] ?? headers[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
}

async function safeJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

export class DeunaError extends Error {
  constructor(
    message: string,
    readonly httpStatus: number,
    readonly body: unknown,
  ) {
    super(message);
  }
}
