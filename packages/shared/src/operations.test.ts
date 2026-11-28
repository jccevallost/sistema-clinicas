import { describe, expect, it } from 'vitest';
import { ExternalInvoice, MoneyMovement, StockMovement } from './operations.js';

const requestKey = '11111111-1111-4111-a111-111111111111';
const siteId = '22222222-2222-4222-a222-222222222222';
describe('contratos de caja y comprobantes externos', () => {
  it('valida la confirmación explícita, normaliza referencia y limita el valor total', () => {
    const input = {
      requestKey,
      siteId,
      day: '2026-01-01',
      number: ' fc-003 ',
      confirmed: true,
      lines: [{ treatment: 'Implante', amountCents: 12000 }],
    };
    expect(ExternalInvoice.parse(input).number).toBe('FC-003');
    expect(ExternalInvoice.safeParse({ ...input, confirmed: false }).success).toBe(false);
    expect(
      ExternalInvoice.safeParse({
        ...input,
        lines: [
          { treatment: 'Implante', amountCents: 99_000_000 },
          { treatment: 'Corona', amountCents: 1_000_000 },
        ],
      }).success,
    ).toBe(false);
  });
  it('valida entradas de stock y valores en centavos enteros', () => {
    expect(
      StockMovement.parse({
        requestKey,
        siteId,
        kind: 'STOCK_IN',
        label: 'Resina',
        reference: ' a2-01 ',
        quantity: 1,
        detail: 'Inicial',
      }).reference,
    ).toBe('A2-01');
    expect(
      MoneyMovement.safeParse({
        requestKey,
        siteId,
        kind: 'CASH_IN',
        label: 'Profilaxis',
        reference: 'CONSULT',
        day: '2026-01-01',
        amountCents: 1.5,
        method: 'CASH',
      }).success,
    ).toBe(false);
  });
});
