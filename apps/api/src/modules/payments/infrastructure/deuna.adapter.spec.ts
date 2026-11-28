import { createHmac } from 'node:crypto';
import { mapDeunaPaymentStatus } from '../domain/deuna-status';
import { toMinorUnits, type QrChargeInput } from '../domain/qr-payment.port';
import { DeunaAdapter, DeunaError } from './deuna.adapter';
import { SimulatedQrAdapter } from './simulated-qr.adapter';

const cfg = {
  environment: 'sandbox' as const,
  privateKey: 'priv_test_key',
  publicKey: 'pub_test_key',
  storeCode: 'main',
  notifyUrl: 'https://api.ejemplo.test/v1/webhooks/deuna',
  paymentMethod: 'voucher',
  processor: 'deuna_wallet',
};
const input: QrChargeInput = {
  clinicId: '0193a0f0-0000-7000-8000-000000000001',
  paymentId: '0193a0f0-0000-7000-8000-0000000000aa',
  amount: '25.50',
  description: 'Anticipo de presupuesto',
  payer: { externalUserId: 'patient-1' },
  idempotencyKey: '7c1f8b3e-1d2a-4b5c-9e8f-0a1b2c3d4e5f',
};

describe('toMinorUnits', () => {
  it('convierte a centavos sin coma flotante', () => {
    expect(toMinorUnits('25.50')).toBe(2550);
    expect(toMinorUnits('25.5')).toBe(2550);
    expect(toMinorUnits('0.10')).toBe(10);
    expect(toMinorUnits('1999')).toBe(199900);
  });
  it('rechaza montos inválidos, negativos, cero o con más de 2 decimales', () => {
    for (const bad of ['', '-5', '0', '0.00', '1.005', '1,50', 'abc'])
      expect(() => toMinorUnits(bad)).toThrow();
  });
});

describe('mapDeunaPaymentStatus', () => {
  it('solo considera cobrado lo que DEUNA confirma', () => {
    expect(mapDeunaPaymentStatus('processed')).toBe('SUCCEEDED');
    expect(mapDeunaPaymentStatus('captured')).toBe('SUCCEEDED');
    expect(mapDeunaPaymentStatus('pending')).toBe('PENDING');
    expect(mapDeunaPaymentStatus('denied')).toBe('FAILED');
    expect(mapDeunaPaymentStatus('expired')).toBe('CANCELLED');
    expect(mapDeunaPaymentStatus('refunded')).toBe('REFUNDED');
  });
  it('un estado desconocido o ausente nunca cuenta como pagado', () => {
    expect(mapDeunaPaymentStatus('succeeded')).toBe('PENDING'); // es un order.status, no un estado de pago
    expect(mapDeunaPaymentStatus(undefined)).toBe('PENDING');
  });
});

describe('DeunaAdapter', () => {
  it('exige credenciales', () => {
    expect(() => new DeunaAdapter({ ...cfg, privateKey: '' })).toThrow(/credenciales/);
  });

  it('arma la orden con los campos documentados: centavos, USD, sub_total + impuestos = total', () => {
    const { order } = new DeunaAdapter(cfg).buildOrder(input);
    expect(order).toMatchObject({
      order_id: input.paymentId,
      store_code: 'main',
      currency: 'USD',
      total_amount: 2550,
      sub_total: 2550,
      total_tax_amount: 0,
    });
    expect(order.sub_total + order.total_tax_amount).toBe(order.total_amount);
    expect(order.webhook_urls).toEqual({ notify_order: cfg.notifyUrl });
    expect(order.items[0].unit_price).toEqual({
      amount: 2550,
      currency: 'USD',
      currency_symbol: '$',
    });
    expect(JSON.stringify(order.metadata)).not.toMatch(/anticipo/i); // sin texto libre en metadatos
  });

  it('crea la orden en sandbox con la llave privada e idempotencia, y devuelve los datos del widget', async () => {
    const calls: Array<[string, RequestInit]> = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return new Response(JSON.stringify({ order_token: 'tok_123' }), { status: 200 });
    }) as unknown as typeof fetch;
    const charge = await new DeunaAdapter({ ...cfg, fetchImpl }).createCharge(input);
    expect(calls[0][0]).toBe('https://api.sandbox.deuna.io/merchants/orders');
    const headers = calls[0][1].headers as Record<string, string>;
    expect(headers['X-Api-Key']).toBe('priv_test_key');
    expect(headers['X-Idempotency-Key']).toBe(input.idempotencyKey);
    expect(charge).toMatchObject({
      provider: 'DEUNA',
      providerReference: 'tok_123',
      status: 'PENDING',
    });
    expect(charge.display).toMatchObject({
      kind: 'deuna-widget',
      orderToken: 'tok_123',
      publicKey: 'pub_test_key',
      processor: 'deuna_wallet',
    });
  });

  it('propaga el rechazo de DEUNA como error tipado', async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ error: 'invalid' }), {
        status: 400,
      })) as unknown as typeof fetch;
    await expect(
      new DeunaAdapter({ ...cfg, fetchImpl }).createCharge(input),
    ).rejects.toBeInstanceOf(DeunaError);
  });

  it('consulta el estado y usa payment.data.status como autoridad', async () => {
    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({
          order: { status: 'succeeded', payment: { data: { status: 'processed' } } },
        }),
        { status: 200 },
      )) as unknown as typeof fetch;
    expect(await new DeunaAdapter({ ...cfg, fetchImpl }).getStatus('tok_123')).toEqual({
      providerReference: 'tok_123',
      status: 'SUCCEEDED',
      rawStatus: 'processed',
    });
  });

  it('verifica la firma X-Signature (HMAC-SHA256 + Base64) sobre el cuerpo crudo', () => {
    const adapter = new DeunaAdapter(cfg);
    const body = Buffer.from(
      JSON.stringify({
        order: {
          token: 'tok_123',
          order_id: input.paymentId,
          payment: { data: { status: 'processed' } },
        },
      }),
    );
    const good = createHmac('sha256', cfg.privateKey).update(body).digest('base64');
    expect(adapter.verifyWebhook(body, { 'x-signature': good })).toBe(true);
    expect(adapter.verifyWebhook(body, { 'x-signature': good.slice(0, -2) + 'AA' })).toBe(false);
    expect(adapter.verifyWebhook(Buffer.from(body.toString() + ' '), { 'x-signature': good })).toBe(
      false,
    );
    expect(adapter.verifyWebhook(body, {})).toBe(false);
    expect(adapter.parseWebhook(body)).toEqual({
      externalId: 'tok_123:processed',
      providerReference: 'tok_123',
      merchantOrderId: input.paymentId,
      status: 'SUCCEEDED',
      rawStatus: 'processed',
    });
  });
});

describe('SimulatedQrAdapter', () => {
  it('recorre el mismo contrato que DEUNA: orden pendiente → webhook firmado → cobrado', async () => {
    const sim = new SimulatedQrAdapter();
    const charge = await sim.createCharge(input);
    expect(charge.status).toBe('PENDING');
    const { body, headers } = sim.simulatePayment(charge.providerReference);
    expect(sim.verifyWebhook(body, headers)).toBe(true);
    expect(sim.parseWebhook(body).status).toBe('SUCCEEDED');
    expect((await sim.getStatus(charge.providerReference)).status).toBe('SUCCEEDED');
  });
});
