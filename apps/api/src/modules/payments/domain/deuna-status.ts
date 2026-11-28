import type { PaymentStatus } from './qr-payment.port';

/**
 * Estados canónicos de payment.data.status según docs.deuna.com/docs/payment-workflow-statuses
 * (minúsculas, sensibles a mayúsculas). order.status NO se usa para decidir si el pago entró:
 * la documentación indica que es el ciclo del carrito y que la autoridad es payment.data.status.
 */
const MAP: Record<string, PaymentStatus> = {
  pending: 'PENDING',
  pending_3ds: 'PENDING',
  processing: 'PENDING',
  authorizing: 'PENDING',
  capturing: 'PENDING',
  partial_capturing: 'PENDING',
  manual_review: 'PENDING',
  processed: 'SUCCEEDED',
  authorized: 'SUCCEEDED',
  captured: 'SUCCEEDED',
  partial_captured: 'SUCCEEDED',
  // Un reembolso parcial no anula el cobro: sigue cobrado, con reembolso registrado aparte.
  refunding: 'SUCCEEDED',
  partial_refunding: 'SUCCEEDED',
  partial_refunded: 'SUCCEEDED',
  refunded: 'REFUNDED',
  denied: 'FAILED',
  voiding: 'CANCELLED',
  voided: 'CANCELLED',
  cancelled: 'CANCELLED',
  expired: 'CANCELLED',
};

/** Estado desconocido → PENDING: nunca se da por cobrado algo que no reconocemos. */
export function mapDeunaPaymentStatus(raw: string | null | undefined): PaymentStatus {
  if (!raw) return 'PENDING';
  return MAP[raw] ?? 'PENDING';
}

export const isKnownDeunaStatus = (raw: string) => raw in MAP;
