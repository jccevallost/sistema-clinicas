import { describe, expect, it } from 'vitest';
import {
  BarcodeError,
  gs1CheckDigitValid,
  gs1Date,
  hibcCheckChar,
  isExpired,
  parseBarcode,
  parseGs1,
  parseHibc,
} from './index.js';

const GS = '\u001d';
const ref = new Date('2026-11-26T00:00:00Z');
const withCheck = (body: string) => body + hibcCheckChar(body);

describe('GS1', () => {
  it('valida el dígito de control (GTIN de ejemplo de GS1)', () => {
    expect(gs1CheckDigitValid('09506000134352')).toBe(true);
    expect(gs1CheckDigitValid('09506000134353')).toBe(false);
    expect(gs1CheckDigitValid('abc')).toBe(false);
  });

  it('lee la forma cruda con GS: GTIN, vencimiento, lote y serie', () => {
    const r = parseGs1(`01095060001343521726123110ABC123${GS}21SN0001`, { reference: ref });
    expect(r).toMatchObject({
      gtin: '09506000134352',
      expiry: '2026-12-31',
      lot: 'ABC123',
      serial: 'SN0001',
    });
  });

  it('lee la forma legible con paréntesis y el prefijo de simbología ]d2', () => {
    const r = parseGs1(']d2(01)09506000134352(17)270600(10)L-778(21)S9', { reference: ref });
    expect(r.gtin).toBe('09506000134352');
    expect(r.expiry).toBe('2027-06-30'); // día 00 = último día del mes
    expect(r.lot).toBe('L-778');
    expect(r.serial).toBe('S9');
  });

  it('acepta sustitutos de GS enviados por lectores USB en modo teclado', () => {
    const r = parseGs1('01095060001343521729010110LOTE7<GS>21XYZ', { reference: ref });
    expect(r).toMatchObject({ lot: 'LOTE7', serial: 'XYZ', expiry: '2029-01-01' });
  });

  it('lee la fecha de producción y AI de 4 dígitos', () => {
    const r = parseGs1('(01)09506000134352(11)250115(7003)2601010930', { reference: ref });
    expect(r.productionDate).toBe('2025-01-15');
    expect(r.ais['7003']).toBe('2601010930');
  });

  it('aplica la ventana de siglo de GS1', () => {
    expect(gs1Date('761231', ref)).toBe('2076-12-31');
    expect(gs1Date('770101', ref)).toBe('1977-01-01');
    expect(() => gs1Date('261331', ref)).toThrow(BarcodeError);
    expect(() => gs1Date('260231', ref)).toThrow(BarcodeError);
    expect(() => gs1Date('2602', ref)).toThrow(BarcodeError);
  });

  it('rechaza GTIN inválido, AI desconocido, repetido, incompleto o demasiado largo', () => {
    expect(() => parseGs1('0109506000134353')).toThrow(/dígito de control/);
    expect(() => parseGs1('8888123')).toThrow(/desconocido/);
    expect(() => parseGs1('(01)09506000134352(01)09506000134352')).toThrow(/repetido/);
    expect(() => parseGs1('01095060001343')).toThrow(/incompleto/);
    expect(() => parseGs1('(10)' + 'X'.repeat(21))).toThrow(/excede/);
    expect(() => parseGs1('(01)09506000134352x(10)A')).toThrow(BarcodeError);
    expect(() => parseGs1('')).toThrow(/vacío/);
    expect(() => parseGs1('10')).toThrow(/vacío/);
  });
});

describe('HIBC', () => {
  it('calcula el carácter de control módulo 43 (verificado a mano)', () => {
    // + = 41, A = 10, 1..4 = 10 → 61 mod 43 = 18 → "I"
    expect(hibcCheckChar('+A1234')).toBe('I');
    expect(() => hibcCheckChar('+a')).toThrow(BarcodeError);
  });

  it('lee el primario: LIC, producto y unidad de medida', () => {
    expect(parseHibc(withCheck('+A123IMPL4105'))).toMatchObject({
      lic: 'A123',
      product: 'IMPL410',
      unitOfMeasure: '5',
      lot: null,
    });
  });

  it('lee el concatenado con vencimiento AAMMDD y lote', () => {
    const r = parseHibc(withCheck('+E123IMP0BL1/$$3271130LOT55'));
    expect(r).toMatchObject({
      lic: 'E123',
      product: 'IMP0BL',
      unitOfMeasure: '1',
      lot: 'LOT55',
      expiry: '2027-11-30',
    });
  });

  it('lee los formatos de fecha HIBC y la serie', () => {
    expect(parseHibc(withCheck('+E123P1/$$0628L1')).expiry).toBe('2028-06-30'); // MMAA
    expect(parseHibc(withCheck('+E123P1/$$2063028L1')).expiry).toBe('2028-06-30'); // MMDDAA
    expect(parseHibc(withCheck('+E123P1/$$428063001L1')).expiry).toBe('2028-06-30'); // AAMMDDHH
    expect(parseHibc(withCheck('+E123P1/$$528182L1')).expiry).toBe('2028-06-30'); // AAJJJ
    expect(parseHibc(withCheck('+E123P1/$$62818207L1')).expiry).toBe('2028-06-30'); // AAJJJHH
    expect(parseHibc(withCheck('+E123P1/$$7L1'))).toMatchObject({ expiry: null, lot: 'L1' });
    expect(parseHibc(withCheck('+E123P1/$$+3280630SER9'))).toMatchObject({
      serial: 'SER9',
      expiry: '2028-06-30',
    });
    expect(parseHibc(withCheck('+E123P1/$LOTX'))).toMatchObject({ lot: 'LOTX' });
    expect(parseHibc(withCheck('+E123P1/$+SN1'))).toMatchObject({ serial: 'SN1' });
    expect(parseHibc(withCheck('+E123P1/28182LOTJ'))).toMatchObject({
      lot: 'LOTJ',
      expiry: '2028-06-30',
    });
    expect(parseHibc(withCheck('+E123P1/$$8103280630L2'))).toMatchObject({
      quantity: 10,
      lot: 'L2',
    });
  });

  it('conserva un carácter de control que es un espacio y quita el salto de línea del lector', () => {
    const code = withCheck('+E123P1/$$528182L1');
    expect(code.endsWith(' ')).toBe(true);
    expect(parseHibc(code + '\r\n').lot).toBe('L1');
  });

  it('lee un secundario independiente (descarta el carácter de enlace)', () => {
    const r = parseHibc(withCheck('+$$3280630LOTZ' + 'K'));
    expect(r).toMatchObject({ lic: null, lot: 'LOTZ', expiry: '2028-06-30' });
  });

  it('rechaza control inválido, primario mal formado y fechas imposibles', () => {
    expect(() => parseHibc('+A1234X')).toThrow(/control/);
    expect(() => parseHibc('A1234I')).toThrow(/empieza/);
    expect(() => parseHibc('+A')).toThrow(/corto/);
    expect(() => parseHibc(withCheck('+1234P1'))).toThrow(/primario/);
    expect(() => parseHibc(withCheck('+E123P1/$$3281330L'))).toThrow(/Fecha/);
    expect(() => parseHibc(withCheck('+E123P1/$$33L'))).toThrow(/incompleta/);
    expect(() => parseHibc(withCheck('+E123P1/$$9L'))).toThrow(/Cantidad/);
    expect(() => parseHibc(withCheck('+E123P1/$$528999L'))).toThrow(/juliana/);
    expect(() => parseHibc(withCheck('+E123P1/X'))).toThrow(/no reconocido/);
    expect(() => parseHibc(withCheck('+E123P1/$$2289'))).toThrow(BarcodeError);
  });
});

describe('parseBarcode', () => {
  it('detecta HIBC, GS1, GTIN-14 suelto y EAN-13', () => {
    expect(parseBarcode(withCheck('+A123IMPL4105')).kind).toBe('HIBC');
    expect(parseBarcode('(01)09506000134352(10)A1').kind).toBe('GS1');
    expect(parseBarcode('09506000134352')).toMatchObject({ kind: 'GS1', gtin: '09506000134352' });
    expect(parseBarcode('9506000134352')).toMatchObject({
      kind: 'EAN13',
      gtin: '09506000134352',
      lot: null,
    });
    expect(() => parseBarcode('9506000134353')).toThrow(/EAN-13/);
  });

  it('bloquea lotes vencidos', () => {
    expect(isExpired('2026-11-25', ref)).toBe(true);
    expect(isExpired('2026-11-26', ref)).toBe(false);
    expect(isExpired(null, ref)).toBe(false);
  });
});
