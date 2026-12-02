import { FDI_GROUPS, SERVICE_CATALOG } from './service-catalog.js';

type Service = (typeof SERVICE_CATALOG)[number];
export type NoteSuggestion = {
  code: Service['code'];
  description: string;
  unitCents: number;
  quantity: number;
  tooth?: number;
  needsTooth: boolean;
  /** Fragmento de la nota que originó la sugerencia, para que el profesional lo confirme. */
  evidence: string;
  /** La nota nombró una pieza que no existe en FDI (p. ej. "pieza 6"): qué debe elegir. */
  ask?: string;
};

const TEETH = new Set<number>(FDI_GROUPS.flatMap((g) => [...g.teeth]));
const UNITS: Record<string, number> = {
  uno: 1,
  un: 1,
  una: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
};
const TEENS: Record<string, number> = {
  once: 11,
  doce: 12,
  trece: 13,
  catorce: 14,
  quince: 15,
  dieciseis: 16,
  diecisiete: 17,
  dieciocho: 18,
};
const TENS: Record<string, number> = {
  treinta: 30,
  cuarenta: 40,
  cincuenta: 50,
  sesenta: 60,
  setenta: 70,
  ochenta: 80,
};

/** Tratamientos que se nombran en la nota; el orden importa: la frase más específica gana. */
const RULES: { code: Service['code'] | 'RES'; words: RegExp }[] = [
  { code: 'RES-F', words: /\b(reconstruccion|fractura(da|do)?|pieza fracturada)\b/ },
  {
    code: 'ENDO-M',
    words: /\b(endodoncias?|tratamientos? de conductos?|conductos?|pulpectomias?)\b/,
  },
  {
    code: 'EXT',
    words:
      /\b(extracci(on|ones)|extraer|exodoncias?|sacar( la| el| esa| esta)? (muela|pieza|diente|cordal)\w*)\b/,
  },
  { code: 'COR', words: /\b(coronas?|fundas?)\b/ },
  { code: 'IMP', words: /\bimplantes?\b/ },
  { code: 'SELL', words: /\b(sellantes?|sellado de fosas|sellado de fisuras)\b/ },
  { code: 'RAD', words: /\b(radiografias?|rx|periapical(es)?)\b/ },
  { code: 'LIM-F', words: /\blimpieza( y | con )?fluor\b/ },
  { code: 'PROF', words: /\b(profilaxis|limpiezas?)\b/ },
  { code: 'FLUOR', words: /\b(fluor|fluorizacion)\b/ },
  {
    code: 'RES',
    words: /\b(resinas?|restauraci(on|ones)|obturaci(on|ones)|calzas?|empastes?|caries)\b/,
  },
];
const NEGATION =
  /\b(no|sin|descarta\w*|descartad\w*|rechaz\w*|no requiere|no necesita)\s+(\w+\s+){0,2}$/;
const DONE = /\b(se realizo|realizad[oa]s?|se hizo|ya tiene|previa|anterior(es)?)\b/;
const SIMPLE = /\bsimples?\b/;
/** "pieza 6", "diente 19": número dictado que no es una pieza FDI válida. */
const LOOSE_TOOTH =
  /\b(pieza|diente|muela|molar|premolar|incisivo|canino)\s+(?:numero\s+)?(\d{1,2})\b/g;
function askFor(raw: number) {
  if (raw >= 1 && raw <= 8)
    return `Pieza ${raw}: indica el cuadrante (${[1, 2, 3, 4].map((q) => q * 10 + raw).join(', ')}).`;
  return `La pieza ${raw} no existe en la numeración FDI: elígela en la lista.`;
}
const COMPOUND = /\b(compuestas?|dos caras|tres caras|mesio\w*|disto\w*|mod|mo|do|ocluso\w*)\b/;

export const normalizeNote = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    // "3.6", "3-6" o "3 6" dictado por pieza → 36
    .replace(/\b([1-8])\s*[.\-\s]\s*([1-8])\b/g, '$1$2')
    // Números dictados en palabras: "treinta y seis" → 36, "dieciseis" → 16
    .replace(
      /\b(treinta|cuarenta|cincuenta|sesenta|setenta|ochenta)\s+y\s+(uno|un|una|dos|tres|cuatro|cinco|seis|siete|ocho)\b/g,
      (_, t: string, u: string) => String(TENS[t]! + UNITS[u]!),
    )
    .replace(/\bveinti(uno|un|dos|tres|cuatro|cinco|seis|siete|ocho)\b/g, (_, u: string) =>
      String(20 + UNITS[u]!),
    )
    .replace(/\b(once|doce|trece|catorce|quince|dieciseis|diecisiete|dieciocho)\b/g, (w: string) =>
      String(TEENS[w]),
    );

const service = (code: Service['code']) => SERVICE_CATALOG.find((s) => s.code === code)!;
/** Tipo de endodoncia según la pieza FDI: incisivos y caninos, premolares o molares. */
const endoFor = (tooth?: number): Service['code'] => {
  if (!tooth) return 'ENDO-P';
  const unit = tooth % 10,
    primary = tooth > 50;
  if (unit <= 3) return 'ENDO-A';
  return primary || unit >= 6 ? 'ENDO-M' : 'ENDO-P';
};

/**
 * Sugiere líneas de presupuesto a partir de la nota dictada. Es una ayuda: cada línea lleva la
 * frase que la originó y el profesional la confirma, edita o quita antes de guardar.
 */
export function linesFromNote(text: string): NoteSuggestion[] {
  const out: (NoteSuggestion & { weak: boolean })[] = [];
  const seen = new Set<string>();
  for (const sentence of normalizeNote(text).split(/[;\n]+|\.(?!\d)/)) {
    if (DONE.test(sentence)) continue;
    const mentions: { code: Service['code'] | 'RES'; at: number; word: string }[] = [];
    for (const rule of RULES) {
      for (const m of sentence.matchAll(new RegExp(rule.words, 'g'))) {
        const at = m.index;
        if (mentions.some((x) => at >= x.at && at < x.at + x.word.length)) continue;
        if (NEGATION.test(sentence.slice(0, at))) continue;
        mentions.push({ code: rule.code, at, word: m[0] });
      }
    }
    if (!mentions.length) continue;
    // Edades, precios, medidas y duraciones no son piezas.
    const teeth = [
      ...sentence.matchAll(
        /(?<![$\d.,])\b\d{2}\b(?![.,]\d|\s*(anos?|dolares|usd|%|min\w*|dias?|mm|meses|semanas|horas))/g,
      ),
    ]
      .map((m) => ({ tooth: Number(m[0]), at: m.index }))
      .filter((t) => TEETH.has(t.tooth));
    // La pieza va con el tratamiento que la precede ("extracción de la 48"); si no hay ninguno
    // antes, con el siguiente ("dolor en la 36, se recomienda endodoncia"). Limpieza o flúor no van por pieza.
    const perTooth = (m: (typeof mentions)[number]) =>
      m.code === 'RES' || m.code.startsWith('ENDO') || service(m.code as Service['code']).tooth;
    const candidates = mentions.filter(perTooth).sort((a, b) => a.at - b.at);
    // Números que no son piezas FDI pero se dictaron como pieza: se pide confirmar.
    const loose = [...sentence.matchAll(LOOSE_TOOTH)]
      .map((m) => ({ raw: Number(m[2]), at: m.index + m[0].length - m[2]!.length }))
      .filter((t) => !TEETH.has(t.raw));
    const askOf = new Map<(typeof mentions)[number], number[]>();
    for (const t of loose) {
      const owner =
        candidates.filter((m) => m.at < t.at).at(-1) ?? candidates.find((m) => m.at > t.at);
      if (owner) askOf.set(owner, [...(askOf.get(owner) ?? []), t.raw]);
    }
    const byMention = new Map<(typeof mentions)[number], number[]>();
    for (const t of teeth) {
      const owner =
        candidates.filter((m) => m.at < t.at).at(-1) ?? candidates.find((m) => m.at > t.at);
      if (owner) byMention.set(owner, [...(byMention.get(owner) ?? []), t.tooth]);
    }
    // "endodoncia de la 36 y corona": la corona sin pieza propia hereda la del tratamiento anterior.
    for (const [i, m] of candidates.entries()) {
      // Si nombró una pieza, aunque sea inválida, no hereda la del tratamiento anterior.
      if (byMention.has(m) || askOf.has(m)) continue;
      const previous = candidates
        .slice(0, i)
        .reverse()
        .find((p) => byMention.has(p));
      if (previous) byMention.set(m, byMention.get(previous)!);
    }
    const ordered = [...mentions].sort((a, b) => a.at - b.at);
    for (const mention of mentions) {
      // Cada tratamiento mira solo su tramo: desde su palabra hasta el siguiente tratamiento.
      const next = ordered.find((m) => m.at > mention.at);
      const segment = sentence.slice(mention.at, next?.at ?? sentence.length);
      const compound = COMPOUND.test(segment) && !SIMPLE.test(segment);
      const pick = (tooth?: number): Service['code'] =>
        mention.code === 'RES'
          ? compound
            ? 'RES-C'
            : 'RES-S'
          : mention.code.startsWith('ENDO')
            ? endoFor(tooth)
            : mention.code;
      const own = byMention.get(mention) ?? [];
      const count = /\b(dos|tres|cuatro|cinco|seis)\s+(\w+\s+)?$/.exec(
        sentence.slice(0, mention.at),
      );
      const asks = byMention.has(mention) ? [] : (askOf.get(mention) ?? []);
      const evidence = segment
        .replace(/[\s,y]+$/, '')
        .trim()
        .slice(0, 80);
      for (const raw of asks) {
        const s = service(pick());
        const key = s.code + ':?' + raw;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          weak: false,
          code: s.code,
          description: s.name,
          unitCents: s.cents,
          quantity: 1,
          needsTooth: s.tooth,
          evidence,
          ask: askFor(raw),
        });
      }
      if (asks.length) continue;
      for (const tooth of own.length ? own : [undefined]) {
        const s = service(pick(tooth));
        const key = s.code + ':' + (tooth ?? '');
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          weak: mention.word.startsWith('caries'),
          code: s.code,
          description: s.name,
          unitCents: s.cents,
          quantity: !tooth && count ? UNITS[count[1]!]! : 1,
          tooth,
          needsTooth: s.tooth,
          evidence,
        });
      }
    }
  }
  // "Caries en 16" es un hallazgo: solo se sugiere resina si esa pieza no tiene otro tratamiento.
  const planned = new Set(out.filter((l) => !l.weak && l.tooth).map((l) => l.tooth));
  // La reconstrucción de una pieza fracturada ya incluye la resina de esa pieza.
  const rebuilt = new Set(out.filter((l) => l.code === 'RES-F').map((l) => l.tooth));
  return out
    .filter((l) => !l.weak || (l.tooth && !planned.has(l.tooth)))
    .filter((l) => !(l.code === 'RES-S' || l.code === 'RES-C') || !rebuilt.has(l.tooth))
    .map(({ weak: _, ...line }) => line);
}

/** Condición del odontograma que deja cada tratamiento planificado; la endodoncia va al endodograma. */
export const CHART_CONDITION: Partial<Record<string, string>> = {
  'RES-S': 'CARIES',
  'RES-C': 'CARIES',
  'RES-F': 'FRACTURE',
  EXT: 'EXTRACTION',
  COR: 'CROWN',
  IMP: 'IMPLANT',
  SELL: 'SEALANT',
};
const SURFACE_WORDS: [RegExp, string][] = [
  [/\b(oclusal|incisal)\b/, 'O'],
  [/\bmesial\b/, 'M'],
  [/\bdistal\b/, 'D'],
  [/\b(vestibular|bucal|labial)\b/, 'V'],
  [/\b(lingual|palatin[oa])\b/, 'L'],
];

/**
 * Convierte las líneas del presupuesto con pieza en marcas planificadas. La cara sale de la frase
 * dictada si la nombra; si no, se usa la cara habitual y la nota lo avisa para que se confirme.
 */
export function chartFromLines(lines: { code?: string; tooth?: number; evidence?: string }[]) {
  const dental: {
    tooth: number;
    surface: 'V' | 'L' | 'M' | 'D' | 'O' | 'TOTAL';
    condition: string;
    state: 'PLANNED';
    notes: string;
  }[] = [];
  const endo: {
    tooth: number;
    diagnosis: string;
    stage: 'DIAGNOSIS';
    canals: { name: string; length: number; instrument: string; filled: boolean }[];
    notes: string;
  }[] = [];
  const seen = new Set<string>();
  for (const { code, tooth, evidence } of lines) {
    if (!code || !tooth) continue;
    if (code.startsWith('ENDO')) {
      if (seen.has('ENDO:' + tooth)) continue;
      seen.add('ENDO:' + tooth);
      endo.push({
        tooth,
        diagnosis: 'Endodoncia indicada',
        stage: 'DIAGNOSIS',
        canals: [{ name: 'Conducto principal', length: 0, instrument: '', filled: false }],
        notes: 'Desde consulta rápida. Completar conductos y longitudes en la primera sesión.',
      });
      continue;
    }
    const condition = CHART_CONDITION[code];
    if (!condition) continue;
    const said = normalizeNote(evidence ?? '');
    const named = SURFACE_WORDS.find(([re]) => re.test(said))?.[1] as
      (typeof dental)[number]['surface'] | undefined;
    const usual =
      condition === 'CARIES' || condition === 'SEALANT' ? (tooth % 10 <= 3 ? 'V' : 'O') : 'TOTAL';
    const surface = condition === 'CARIES' ? (named ?? usual) : usual;
    const key = condition + ':' + tooth + ':' + surface;
    if (seen.has(key)) continue;
    seen.add(key);
    dental.push({
      tooth,
      surface,
      condition,
      state: 'PLANNED',
      notes:
        'Desde consulta rápida' +
        (condition === 'CARIES' && !named ? '. Cara por confirmar.' : '.'),
    });
  }
  return { dental, endo };
}
