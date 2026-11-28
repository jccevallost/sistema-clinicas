import { describe, expect, it } from 'vitest';
import {
  AppointmentData,
  QuoteData,
  addDays,
  daysInclusive,
  localDay,
  payrollTotals,
  quoteTotal,
  Tooth,
} from './practice.js';
describe('contratos de operación clínica', () => {
  it('acepta piezas permanentes y temporales FDI y rechaza piezas imposibles', () => {
    for (const n of [11, 18, 21, 28, 31, 38, 41, 48, 51, 55, 61, 65, 71, 75, 81, 85])
      expect(Tooth.safeParse(n).success).toBe(true);
    for (const n of [0, 10, 19, 49, 56, 86, 99]) expect(Tooth.safeParse(n).success).toBe(false);
  });
  it('suma los presupuestos en centavos sin errores de coma flotante', () => {
    expect(
      quoteTotal([
        { description: 'A', quantity: 3, unitCents: 10 },
        { description: 'B', quantity: 1, unitCents: 20 },
      ]),
    ).toBe(50);
  });
  it('redondea la comisión al centavo y conserva el neto', () => {
    expect(payrollTotals(100000, 33333, 7.5, 2500, 3000)).toEqual({
      commissionCents: 2500,
      netCents: 102000,
    });
  });
  it('calcula fechas de Ecuador e intervalos a través de un cambio de mes', () => {
    expect(localDay(new Date('2026-11-28T02:00:00Z'))).toBe('2026-11-27');
    expect(addDays('2026-11-27', 7)).toBe('2026-12-04');
    expect(daysInclusive('2026-11-30', '2026-12-02')).toBe(3);
  });
});

it('normaliza los estados históricos y conserva las nuevas etapas clínicas', () => {
  expect(AppointmentData.shape.status.parse('PENDING')).toBe('SCHEDULED');
  expect(AppointmentData.shape.status.parse('ARRIVED')).toBe('CHECKED_IN');
  expect(AppointmentData.shape.status.parse('IN_CHAIR')).toBe('IN_CHAIR');
  expect(QuoteData.shape.status.parse('PRESENTED')).toBe('SENT');
  expect(QuoteData.shape.status.parse('OPENED')).toBe('OPENED');
});
