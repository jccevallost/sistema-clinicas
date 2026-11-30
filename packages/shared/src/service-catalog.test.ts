import { describe, expect, it } from 'vitest';
import { linesFromFindings } from './service-catalog.js';

describe('linesFromFindings', () => {
  it('prices planned findings from the catalog, one line per tooth and finding', () => {
    const lines = linesFromFindings([
      { tooth: 16, condition: 'CARIES', surface: 'O' },
      { tooth: 16, condition: 'CARIES', surface: 'M' },
      { tooth: 21, condition: 'CARIES', surface: 'V' },
      { tooth: 46, condition: 'EXTRACTION', surface: 'TOTAL' },
      { tooth: 36, condition: 'MISSING', surface: 'TOTAL' },
    ]);
    expect(lines).toEqual([
      { description: 'Resina compuesta', tooth: 16, quantity: 1, unitCents: 6000 },
      { description: 'Resina simple', tooth: 21, quantity: 1, unitCents: 4000 },
      { description: 'Extracción simple', tooth: 46, quantity: 1, unitCents: 4500 },
      { description: 'Implante dental', tooth: 36, quantity: 1, unitCents: 75000 },
    ]);
  });
});
