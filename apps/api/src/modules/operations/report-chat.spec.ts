import { describe, expect, it } from 'vitest';
import { questionScope } from './report-chat';

const scope = (question: string) => questionScope({ question } as never, '2026-12-02');

describe('questionScope', () => {
  it('lee la pregunta del dueño: implantes, mes contra mes y ranking de profesionales', () => {
    const s = scope(
      'cuanto facture este mes en implantes vs el mes pasado y que doctores estan facturando mas?',
    );
    expect(s).toMatchObject({ treatment: 'implantes', compare: true, byDoctor: true });
    expect(s.current).toEqual({ from: '2026-12-01', to: '2026-12-02' });
    expect(s.previous).toEqual({ from: '2026-11-01', to: '2026-11-30' });
  });
  it('no toma "los últimos meses" como tratamiento y pide la serie mensual', () => {
    const s = scope('¿Cómo evolucionaron los ingresos en los últimos 12 meses?');
    expect(s).toMatchObject({ treatment: '', trendMonths: 12 });
  });
  it('detecta rentabilidad por sucursal', () => {
    expect(scope('¿Qué sucursal fue más rentable el mes pasado?')).toMatchObject({
      bySite: true,
      profit: true,
    });
  });
});
