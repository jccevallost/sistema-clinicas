/**
 * Puerto de cobro por QR / código (Deuna). El dominio solo conoce esta interfaz;
 * los adaptadores (DEUNA real o simulador) se eligen por configuración (QR_PAYMENT_PROVIDER).
 * Ver docs/arquitectura/ARQUITECTURA.md §4.3 y docs/integraciones/DEUNA.md.
 */

/** Estado interno del pago; coincide con el enum PaymentStatus de Prisma. */
export type PaymentStatus = 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED' | 'REFUNDED';

export type QrChargeInput = {
  clinicId: string;
  /** ID del pago en nuestro sistema; viaja como order_id (referencia del comercio). */
  paymentId: string;
  /** Monto en USD con dos decimales como texto, p. ej. "25.00". Nunca float. */
  amount: string;
  description: string;
  payer: { externalUserId: string; email?: string };
  expiresAt?: Date;
  idempotencyKey: string;
};

export type QrCharge = {
  provider: 'DEUNA' | 'SIMULATOR';
  /** order_token de DEUNA (o del simulador). Se guarda en payments.provider_reference. */
  providerReference: string;
  status: PaymentStatus;
  /**
   * Datos para que el portal del paciente muestre el QR o el código de 6 dígitos.
   * Con DEUNA real, lo dibuja su widget (DeunaSDK.initPaymentWidget) con la llave pública.
   */
  display:
    | {
        kind: 'deuna-widget';
        orderToken: string;
        publicKey: string;
        environment: 'sandbox' | 'production';
        paymentMethod: string;
        processor: string;
      }
    | { kind: 'simulated-qr'; payload: string };
};

export type QrStatus = {
  providerReference: string;
  status: PaymentStatus;
  rawStatus: string | null;
};

export type QrWebhookEvent = {
  /** Clave de idempotencia: order_token + estado (DEUNA no garantiza entrega única ni orden). */
  externalId: string;
  providerReference: string;
  merchantOrderId: string | null;
  status: PaymentStatus;
  rawStatus: string | null;
};

export type WebhookHeaders = Record<string, string | string[] | undefined>;

export interface QrPaymentProvider {
  readonly key: 'DEUNA' | 'SIMULATOR';
  createCharge(input: QrChargeInput): Promise<QrCharge>;
  getStatus(providerReference: string): Promise<QrStatus>;
  /** Verifica la firma sobre el cuerpo SIN parsear. Comparación en tiempo constante. */
  verifyWebhook(rawBody: Buffer, headers: WebhookHeaders): boolean;
  parseWebhook(rawBody: Buffer): QrWebhookEvent;
}

export const QR_PAYMENT_PROVIDER = Symbol('QR_PAYMENT_PROVIDER');

/** "25.5" → 2550. Montos en unidades menores (centavos), como exige DEUNA. Sin aritmética de coma flotante. */
export function toMinorUnits(amount: string): number {
  const m = amount.trim().match(/^(\d{1,9})(?:\.(\d{1,2}))?$/);
  if (!m) throw new Error(`Monto inválido: "${amount}" (use hasta 2 decimales)`);
  const cents = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  if (cents <= 0) throw new Error('El monto debe ser mayor que cero');
  return cents;
}
