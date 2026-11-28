import { BarcodeError } from './gs1.js';

/**
 * Parser HIBC LIC (Health Industry Bar Code, ANSI/HIBC 2.6) para dispositivos médicos.
 * Soporta: primario, secundario independiente y concatenado (primario/secundario),
 * con verificación del carácter de control módulo 43.
 */
export type HibcResult = {
  kind: 'HIBC';
  /** Código de etiquetador (LIC), 4 caracteres; el primero es una letra. */
  lic: string | null;
  product: string | null;
  unitOfMeasure: string | null;
  lot: string | null;
  serial: string | null;
  /** AAAA-MM-DD (si el formato solo trae mes, se usa el último día). */
  expiry: string | null;
  quantity: number | null;
};

const CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%';

export function hibcCheckChar(data: string): string {
  let sum = 0;
  for (const ch of data) {
    const v = CHARSET.indexOf(ch);
    if (v < 0) throw new BarcodeError(`Carácter no válido en HIBC: "${ch}"`);
    sum += v;
  }
  return CHARSET[sum % 43]!;
}

const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const iso = (y: number, m: number, d: number) => {
  if (m < 1 || m > 12 || d < 1 || d > lastDay(y, m)) throw new BarcodeError('Fecha HIBC inválida');
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};
const julian = (y: number, jjj: number) => {
  const dt = new Date(Date.UTC(y, 0, jjj));
  if (jjj < 1 || dt.getUTCFullYear() !== y) throw new BarcodeError('Fecha juliana HIBC inválida');
  return dt.toISOString().slice(0, 10);
};

/** Lee el campo de fecha + lote/serie según el indicador de formato HIBC. */
function parseDated(s: string): { expiry: string | null; value: string } {
  const first = s[0];
  const take = (n: number) => {
    const d = s.slice(1, 1 + n);
    if (!/^\d+$/.test(d) || d.length !== n) throw new BarcodeError('Fecha HIBC incompleta');
    return d;
  };
  switch (first) {
    case '2': {
      const d = take(6);
      return {
        expiry: iso(2000 + +d.slice(4, 6), +d.slice(0, 2), +d.slice(2, 4)),
        value: s.slice(7),
      };
    } // MMDDYY
    case '3': {
      const d = take(6);
      return {
        expiry: iso(2000 + +d.slice(0, 2), +d.slice(2, 4), +d.slice(4, 6)),
        value: s.slice(7),
      };
    } // YYMMDD
    case '4': {
      const d = take(8);
      return {
        expiry: iso(2000 + +d.slice(0, 2), +d.slice(2, 4), +d.slice(4, 6)),
        value: s.slice(9),
      };
    } // YYMMDDHH
    case '5': {
      const d = take(5);
      return { expiry: julian(2000 + +d.slice(0, 2), +d.slice(2, 5)), value: s.slice(6) };
    } // YYJJJ
    case '6': {
      const d = take(7);
      return { expiry: julian(2000 + +d.slice(0, 2), +d.slice(2, 5)), value: s.slice(8) };
    } // YYJJJHH
    case '7':
      return { expiry: null, value: s.slice(1) }; // sin fecha
    default: {
      // MMYY sin indicador (el primer dígito es 0 o 1).
      if (!/^[01]\d{3}/.test(s)) throw new BarcodeError('Formato de fecha HIBC desconocido');
      const m = +s.slice(0, 2),
        y = 2000 + +s.slice(2, 4);
      return { expiry: iso(y, m, lastDay(y, m)), value: s.slice(4) };
    }
  }
}

function parseSecondary(s: string): Pick<HibcResult, 'lot' | 'serial' | 'expiry' | 'quantity'> {
  let quantity: number | null = null;
  if (s.startsWith('$$8') || s.startsWith('$$9')) {
    const n = s[2] === '8' ? 2 : 5;
    const q = s.slice(3, 3 + n);
    if (!/^\d+$/.test(q) || q.length !== n) throw new BarcodeError('Cantidad HIBC inválida');
    quantity = Number(q);
    s = '$$' + s.slice(3 + n);
  }
  if (s.startsWith('$$+')) {
    const r = parseDated(s.slice(3));
    return { lot: null, serial: r.value || null, expiry: r.expiry, quantity };
  }
  if (s.startsWith('$$')) {
    const r = parseDated(s.slice(2));
    return { lot: r.value || null, serial: null, expiry: r.expiry, quantity };
  }
  if (s.startsWith('$+')) return { lot: null, serial: s.slice(2) || null, expiry: null, quantity };
  if (s.startsWith('$')) return { lot: s.slice(1) || null, serial: null, expiry: null, quantity };
  // Formato antiguo: fecha juliana YYJJJ + lote.
  if (/^\d{5}/.test(s))
    return {
      lot: s.slice(5) || null,
      serial: null,
      expiry: julian(2000 + +s.slice(0, 2), +s.slice(2, 5)),
      quantity,
    };
  throw new BarcodeError('Dato secundario HIBC no reconocido');
}

export function parseHibc(raw: string): HibcResult {
  // No usar trim(): el carácter de control puede ser un espacio. Solo se quitan los fines de línea que envía el lector.
  const s = raw
    .replace(/^[\r\n\t]+|[\r\n\t]+$/g, '')
    .replace(/^\](C0|d1|Q0)/, '')
    .replace(/^\*|\*$/g, '')
    .toUpperCase();
  if (!s.startsWith('+')) throw new BarcodeError('Un código HIBC empieza con "+"');
  if (s.length < 4) throw new BarcodeError('Código HIBC demasiado corto');
  const body = s.slice(0, -1);
  const check = s.slice(-1);
  if (hibcCheckChar(body) !== check) throw new BarcodeError('Carácter de control HIBC inválido');

  const empty = { lic: null, product: null, unitOfMeasure: null };
  // Secundario independiente: "+" + datos + carácter de enlace (lo descartamos) + control.
  if (body[1] === '$' || /^\+\d{5}/.test(body))
    return { kind: 'HIBC', ...empty, ...parseSecondary(body.slice(1, -1)) };

  const [primary, secondary] = body.slice(1).split('/', 2) as [string, string | undefined];
  const m = primary.match(/^([A-Z][A-Z0-9]{3})([A-Z0-9]{1,18})(\d)$/);
  if (!m) throw new BarcodeError('Dato primario HIBC inválido (LIC + producto + unidad)');
  const base = { lic: m[1]!, product: m[2]!, unitOfMeasure: m[3]! };
  if (!secondary)
    return { kind: 'HIBC', ...base, lot: null, serial: null, expiry: null, quantity: null };
  return { kind: 'HIBC', ...base, ...parseSecondary(secondary) };
}
