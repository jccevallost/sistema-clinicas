/**
 * Validadores de identificación y teléfono de Ecuador (prompt §8.1.2).
 * Puros, sin dependencias: se usan igual en la API, el worker y los formularios del panel.
 */

const VALID_PROVINCES = new Set([
  ...Array.from({ length: 24 }, (_, i) => String(i + 1).padStart(2, '0')),
  '30',
]);

export type IdValidation = { valid: true } | { valid: false; reason: string };

/**
 * Cédula: 10 dígitos; provincia 01–24 o 30 (ecuatorianos en el exterior); tercer dígito < 6;
 * dígito verificador módulo 10 con coeficientes 2,1,2,1,2,1,2,1,2.
 */
export function validateCedula(raw: string): IdValidation {
  const c = raw.replace(/\s|-/g, '');
  if (!/^\d{10}$/.test(c)) return { valid: false, reason: 'La cédula debe tener 10 dígitos' };
  if (!VALID_PROVINCES.has(c.slice(0, 2)))
    return { valid: false, reason: 'Código de provincia inválido' };
  if (Number(c[2]) >= 6)
    return { valid: false, reason: 'El tercer dígito de una cédula debe ser menor que 6' };
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    let p = Number(c[i]) * (i % 2 === 0 ? 2 : 1);
    if (p > 9) p -= 9;
    sum += p;
  }
  const check = (10 - (sum % 10)) % 10;
  return check === Number(c[9])
    ? { valid: true }
    : { valid: false, reason: 'Dígito verificador de la cédula inválido' };
}

export const isValidCedula = (c: string) => validateCedula(c).valid;

export type RucType = 'NATURAL' | 'PUBLIC' | 'PRIVATE';
export type RucValidation =
  { valid: true; type: RucType; checksumVerified: boolean } | { valid: false; reason: string };

function mod11(digits: string, weights: number[]): number | null {
  const sum = weights.reduce((acc, w, i) => acc + w * Number(digits[i]), 0);
  const r = 11 - (sum % 11);
  return r === 11 ? 0 : r === 10 ? null : r;
}

/**
 * RUC: 13 dígitos.
 *  - Persona natural (tercer dígito 0–5): cédula válida + establecimiento ≥ 001.
 *  - Sociedad pública (tercer dígito 6): módulo 11 con 3,2,7,6,5,4,3,2 sobre 8 dígitos; verificador en la posición 9; establecimiento ≥ 0001.
 *  - Sociedad privada o extranjera (tercer dígito 9): módulo 11 con 4,3,2,7,6,5,4,3,2; verificador en la posición 10; establecimiento ≥ 001.
 * `strictSocietyChecksum: false` acepta sociedades cuyo verificador no cumple el módulo 11
 * (el SRI ha emitido RUC que no lo cumplen; ver DECISIONES D-040) y lo informa en `checksumVerified`.
 */
export function validateRuc(
  raw: string,
  opts: { strictSocietyChecksum?: boolean } = {},
): RucValidation {
  const strict = opts.strictSocietyChecksum ?? true;
  const r = raw.replace(/\s|-/g, '');
  if (!/^\d{13}$/.test(r)) return { valid: false, reason: 'El RUC debe tener 13 dígitos' };
  if (!VALID_PROVINCES.has(r.slice(0, 2)))
    return { valid: false, reason: 'Código de provincia inválido' };
  const third = Number(r[2]);
  if (third < 6) {
    const ced = validateCedula(r.slice(0, 10));
    if (!ced.valid)
      return { valid: false, reason: `RUC de persona natural: ${ced.reason.toLowerCase()}` };
    if (r.slice(10) === '000')
      return { valid: false, reason: 'El establecimiento del RUC no puede ser 000' };
    return { valid: true, type: 'NATURAL', checksumVerified: true };
  }
  if (third === 6) {
    if (r.slice(9) === '0000')
      return { valid: false, reason: 'El establecimiento del RUC no puede ser 0000' };
    const ok = mod11(r, [3, 2, 7, 6, 5, 4, 3, 2]) === Number(r[8]);
    if (!ok && strict)
      return { valid: false, reason: 'Dígito verificador del RUC público inválido' };
    return { valid: true, type: 'PUBLIC', checksumVerified: ok };
  }
  if (third === 9) {
    if (r.slice(10) === '000')
      return { valid: false, reason: 'El establecimiento del RUC no puede ser 000' };
    const ok = mod11(r, [4, 3, 2, 7, 6, 5, 4, 3, 2]) === Number(r[9]);
    if (!ok && strict)
      return { valid: false, reason: 'Dígito verificador del RUC de sociedad inválido' };
    return { valid: true, type: 'PRIVATE', checksumVerified: ok };
  }
  return { valid: false, reason: 'Tercer dígito del RUC inválido (7 y 8 no se usan)' };
}

export type EcuadorPhone = { e164: string; type: 'MOBILE' | 'LANDLINE' };

/**
 * Normaliza a E.164 +593. Móvil: 09XXXXXXXX → +5939XXXXXXXX. Fijo: 0[2-7]XXXXXXX → +593[2-7]XXXXXXX.
 * Acepta espacios, guiones, paréntesis y prefijos +593 / 593 / 00593.
 */
export function normalizeEcuadorPhone(raw: string): EcuadorPhone | null {
  let d = raw.replace(/[\s\-().]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  if (d.startsWith('00593')) d = d.slice(5);
  else if (d.startsWith('593')) d = d.slice(3);
  else if (d.startsWith('0')) d = d.slice(1);
  else return null;
  if (!/^\d+$/.test(d)) return null;
  if (/^9\d{8}$/.test(d)) return { e164: `+593${d}`, type: 'MOBILE' };
  if (/^[2-7]\d{7}$/.test(d)) return { e164: `+593${d}`, type: 'LANDLINE' };
  return null;
}

/** WhatsApp solo para móviles. */
export const toWhatsappE164 = (raw: string) => {
  const p = normalizeEcuadorPhone(raw);
  return p?.type === 'MOBILE' ? p.e164 : null;
};
