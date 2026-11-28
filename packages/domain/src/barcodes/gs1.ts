/**
 * Parser de cadenas GS1 (GS1-128, GS1 DataMatrix, GS1 QR) para implantes, injertos y biomateriales.
 * Acepta la forma legible "(01)…(17)…(10)…" y la forma cruda con separador FNC1/GS (0x1D).
 * Referencia: GS1 General Specifications, sección 3 (identificadores de aplicación).
 */

export type Gs1Result = {
  kind: 'GS1';
  gtin: string | null;
  lot: string | null;
  serial: string | null;
  /** AAAA-MM-DD. Día "00" = último día del mes (regla GS1). */
  expiry: string | null;
  productionDate: string | null;
  /** Todos los AI leídos, en crudo. */
  ais: Record<string, string>;
};

export class BarcodeError extends Error {
  constructor(
    message: string,
    readonly position?: number,
  ) {
    super(message);
    this.name = 'BarcodeError';
  }
}

type AiSpec = { fixed?: number; max?: number; date?: boolean };

/** AI soportados. Fijos: longitud exacta; variables: hasta `max`, terminan en GS o al final. */
const AIS: Record<string, AiSpec> = {
  '00': { fixed: 18 },
  '01': { fixed: 14 },
  '02': { fixed: 14 },
  '11': { fixed: 6, date: true },
  '12': { fixed: 6, date: true },
  '13': { fixed: 6, date: true },
  '15': { fixed: 6, date: true },
  '16': { fixed: 6, date: true },
  '17': { fixed: 6, date: true },
  '20': { fixed: 2 },
  '10': { max: 20 },
  '21': { max: 20 },
  '22': { max: 20 },
  '30': { max: 8 },
  '37': { max: 8 },
  '240': { max: 30 },
  '241': { max: 30 },
  '250': { max: 30 },
  '7003': { fixed: 10 },
  '90': { max: 30 },
  '91': { max: 90 },
  '92': { max: 90 },
  '93': { max: 90 },
  '94': { max: 90 },
  '95': { max: 90 },
  '96': { max: 90 },
  '97': { max: 90 },
  '98': { max: 90 },
  '99': { max: 90 },
};

const GS = '\u001d';
/** Algunos lectores USB en modo teclado no pueden enviar 0x1D y usan un sustituto configurable. */
export const DEFAULT_GS_ALIASES = ['<GS>', '{GS}', '^]', '|'];

const SYMBOLOGY_PREFIX = /^\](C1|d2|Q3|e0|E0|J1)/;

/** Dígito de control GS1 (módulo 10, pesos 3-1 desde la derecha) para GTIN-8/12/13/14 y SSCC. */
export function gs1CheckDigitValid(digits: string): boolean {
  if (!/^\d{8,18}$/.test(digits)) return false;
  const body = digits.slice(0, -1);
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const d = Number(body[body.length - 1 - i]);
    sum += i % 2 === 0 ? d * 3 : d;
  }
  return (10 - (sum % 10)) % 10 === Number(digits[digits.length - 1]);
}

/**
 * AAMMDD → AAAA-MM-DD con la ventana deslizante GS1: el siglo se elige para que el año quede
 * entre 49 años antes y 50 después del año de referencia.
 */
export function gs1Date(yymmdd: string, reference = new Date()): string {
  if (!/^\d{6}$/.test(yymmdd)) throw new BarcodeError(`Fecha GS1 inválida: ${yymmdd}`);
  const yy = Number(yymmdd.slice(0, 2));
  const mm = Number(yymmdd.slice(2, 4));
  let dd = Number(yymmdd.slice(4, 6));
  if (mm < 1 || mm > 12) throw new BarcodeError(`Mes inválido en fecha GS1: ${yymmdd}`);
  const refYear = reference.getUTCFullYear();
  const refCentury = Math.floor(refYear / 100) * 100;
  const diff = yy - (refYear % 100);
  const year =
    diff >= 51 ? refCentury - 100 + yy : diff <= -50 ? refCentury + 100 + yy : refCentury + yy;
  const lastDay = new Date(Date.UTC(year, mm, 0)).getUTCDate();
  if (dd === 0) dd = lastDay;
  if (dd > lastDay) throw new BarcodeError(`Día inválido en fecha GS1: ${yymmdd}`);
  return `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

function normalize(raw: string, gsAliases: string[]): string {
  let s = raw.trim().replace(SYMBOLOGY_PREFIX, '');
  for (const alias of gsAliases) s = s.split(alias).join(GS);
  return s;
}

function parseParenthesized(s: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const re = /\((\d{2,4})\)([^(]*)/g;
  let m: RegExpExecArray | null;
  let consumed = 0;
  while ((m = re.exec(s))) {
    if (m.index !== consumed)
      throw new BarcodeError('Texto fuera de un identificador de aplicación', consumed);
    out.push([m[1]!, m[2]!.replace(new RegExp(GS, 'g'), '')]);
    consumed = re.lastIndex;
  }
  if (consumed !== s.length || out.length === 0)
    throw new BarcodeError('Formato GS1 entre paréntesis inválido', consumed);
  return out;
}

function parseRaw(s: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  let i = 0;
  while (i < s.length) {
    if (s[i] === GS) {
      i++;
      continue;
    }
    const ai = [2, 3, 4].map((n) => s.slice(i, i + n)).find((c) => AIS[c]);
    if (!ai)
      throw new BarcodeError(`Identificador de aplicación desconocido en la posición ${i}`, i);
    const spec = AIS[ai]!;
    const start = i + ai.length;
    if (spec.fixed) {
      const value = s.slice(start, start + spec.fixed);
      if (value.length !== spec.fixed || value.includes(GS))
        throw new BarcodeError(`AI (${ai}) incompleto`, start);
      out.push([ai, value]);
      i = start + spec.fixed;
    } else {
      const end = s.indexOf(GS, start);
      const value = s.slice(start, end === -1 ? s.length : end);
      if (!value) throw new BarcodeError(`AI (${ai}) vacío`, start);
      out.push([ai, value]);
      i = end === -1 ? s.length : end + 1;
    }
  }
  return out;
}

export function parseGs1(
  raw: string,
  opts: { reference?: Date; gsAliases?: string[] } = {},
): Gs1Result {
  const s = normalize(raw, opts.gsAliases ?? DEFAULT_GS_ALIASES);
  if (!s) throw new BarcodeError('Código vacío');
  const pairs = s.startsWith('(') ? parseParenthesized(s) : parseRaw(s);
  const ais: Record<string, string> = {};
  for (const [ai, value] of pairs) {
    const spec = AIS[ai];
    if (!spec) throw new BarcodeError(`Identificador de aplicación no soportado: (${ai})`);
    if (spec.fixed && value.length !== spec.fixed)
      throw new BarcodeError(`AI (${ai}) debe tener ${spec.fixed} caracteres`);
    if (spec.max && value.length > spec.max)
      throw new BarcodeError(`AI (${ai}) excede ${spec.max} caracteres`);
    if (ais[ai] !== undefined) throw new BarcodeError(`AI (${ai}) repetido`);
    ais[ai] = value;
  }
  const gtin = ais['01'] ?? null;
  if (gtin && !gs1CheckDigitValid(gtin))
    throw new BarcodeError(`GTIN con dígito de control inválido: ${gtin}`);
  return {
    kind: 'GS1',
    gtin,
    lot: ais['10'] ?? null,
    serial: ais['21'] ?? null,
    expiry: ais['17'] ? gs1Date(ais['17'], opts.reference) : null,
    productionDate: ais['11'] ? gs1Date(ais['11'], opts.reference) : null,
    ais,
  };
}
