import { BarcodeError, gs1CheckDigitValid, parseGs1, type Gs1Result } from './gs1.js';
import { parseHibc, type HibcResult } from './hibc.js';

export * from './gs1.js';
export * from './hibc.js';

export type Ean13Result = { kind: 'EAN13'; gtin: string; lot: null; serial: null; expiry: null };
export type BarcodeResult = Gs1Result | HibcResult | Ean13Result;

/**
 * Detecta el formato y extrae REF/GTIN, lote, serie y vencimiento.
 * - "+" → HIBC
 * - "(" o AI numérico con GS → GS1
 * - 13 dígitos → EAN-13 (el lote se ingresa a mano)
 */
export function parseBarcode(
  raw: string,
  opts: { reference?: Date; gsAliases?: string[] } = {},
): BarcodeResult {
  const s = raw.trim().replace(/^\](C1|d2|Q3|e0|E0|J1)/, '');
  if (s.startsWith('+') || s.startsWith('*+')) return parseHibc(raw);
  if (/^\d{13}$/.test(s)) {
    if (!gs1CheckDigitValid(s)) throw new BarcodeError('EAN-13 con dígito de control inválido');
    return { kind: 'EAN13', gtin: '0' + s, lot: null, serial: null, expiry: null };
  }
  if (/^\d{14}$/.test(s)) return parseGs1('01' + s, opts);
  return parseGs1(raw, opts);
}

/** ¿El lote se puede usar hoy? (vencido = bloqueado; regla §8.3.9). */
export function isExpired(expiry: string | null, today = new Date()): boolean {
  return expiry !== null && expiry < today.toISOString().slice(0, 10);
}
