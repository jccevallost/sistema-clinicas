import { describe, expect, it } from 'vitest';
import { isTimeZone, localDay, siteInstant } from './timezone.js';
describe('horarios de sucursal', () => {
  it('convierte hora local en UTC y asigna el día a ambos lados de medianoche', () => {
    const instant = new Date('2026-11-28T05:30:00Z');
    expect(localDay(instant, 'America/Guayaquil')).toBe('2026-11-28');
    expect(localDay(instant, 'Pacific/Galapagos')).toBe('2026-11-27');
    expect(siteInstant('2026-11-28', '09:00', 'America/Guayaquil')).toBe(
      '2026-11-28T14:00:00.000Z',
    );
    expect(siteInstant('2026-11-28', '09:00', 'Pacific/Galapagos')).toBe(
      '2026-11-28T15:00:00.000Z',
    );
  });
  it('valida zonas IANA y resuelve saltos y repeticiones en horario de verano', () => {
    expect(isTimeZone('Pacific/Galapagos')).toBe(true);
    expect(isTimeZone('Hora/Inventada')).toBe(false);
    expect(() => siteInstant('2026-03-08', '02:30', 'America/New_York')).toThrow();
    expect(siteInstant('2026-11-01', '01:30', 'America/New_York')).toBe('2026-11-01T05:30:00.000Z');
  });
});
