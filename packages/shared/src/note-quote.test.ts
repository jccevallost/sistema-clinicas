import { describe, expect, it } from 'vitest';
import { chartFromLines, linesFromNote, normalizeNote } from './note-quote.js';
import { DentalData, EndoData } from './practice.js';

// Dictados como los entrega el reconocimiento de voz: minúsculas, sin tildes a veces, números en
// cifras o palabras. "esperado" es lo que un odontólogo pondría en el presupuesto (código:pieza).
const CASOS: { nota: string; esperado: string[] }[] = [
  {
    nota: 'Paciente con dolor en la pieza 36, se recomienda endodoncia de la 36 y corona.',
    esperado: ['ENDO-M:36', 'COR:36'],
  },
  {
    nota: 'Hallazgos: caries en 16 y 17. Plan: resinas en 16 y 17.',
    esperado: ['RES-S:16', 'RES-S:17'],
  },
  {
    nota: 'Se indica extracción de la pieza 48 y radiografía periapical de la 48.',
    esperado: ['EXT:48', 'RAD:48'],
  },
  {
    nota: 'Motivo: control. Se realizó profilaxis y aplicación de flúor. Sin caries.',
    esperado: [],
  },
  {
    nota: 'tratamiento de conducto en la pieza veintiuno, luego corona en la veintiuno',
    esperado: ['ENDO-A:21', 'COR:21'],
  },
  {
    nota: 'Plan: implante en la 46. Ausencia de la pieza 46 desde hace dos años.',
    esperado: ['IMP:46'],
  },
  { nota: 'resina compuesta mesio oclusal en la 25', esperado: ['RES-C:25'] },
  { nota: 'Paciente de 35 años, caries en la 14, se programa resina.', esperado: ['RES-S:14'] },
  {
    nota: 'no requiere extracción por ahora, se recomienda limpieza y flúor',
    esperado: ['LIM-F:'],
  },
  { nota: 'sellantes en 16 26 36 y 46', esperado: ['SELL:16', 'SELL:26', 'SELL:36', 'SELL:46'] },
  { nota: 'Fractura de la pieza 11 por trauma, reconstrucción', esperado: ['RES-F:11'] },
  { nota: 'endodoncia en la 3 6 y extracción del 4 8', esperado: ['ENDO-M:36', 'EXT:48'] },
  { nota: 'Se recomienda colocar dos implantes en la zona posterior.', esperado: ['IMP:'] },
  {
    nota: 'Valoración: periodontitis leve. Plan: profilaxis. Control en 6 meses.',
    esperado: ['PROF:'],
  },
  { nota: 'Hallazgos: caries profunda en 37. Plan: endodoncia 37.', esperado: ['ENDO-M:37'] },
  { nota: 'Descartamos endodoncia en la 24, solo resina simple en la 24.', esperado: ['RES-S:24'] },
  {
    nota: 'Pulpectomía en la 84 del niño y sellante en la 85.',
    esperado: ['ENDO-M:84', 'SELL:85'],
  },
  {
    nota: 'Paciente ya tiene corona en la 11. Hoy caries en la 12, resina.',
    esperado: ['RES-S:12'],
  },
  {
    nota: 'cordal 38 semi incluido, se indica exodoncia y radiografia',
    esperado: ['EXT:38', 'RAD:38'],
  },
  {
    nota: 'Se le explica el plan: endodoncia premolar en la 15, presupuesto de 170 dólares.',
    esperado: ['ENDO-P:15'],
  },
  {
    nota: 'Paciente refiere sensibilidad. No se observan caries. Control en tres semanas.',
    esperado: [],
  },
  {
    nota: 'Tratamiento realizado: resina en la 46. Seguimiento: corona en la 46 el próximo mes.',
    esperado: ['COR:46'],
  },
  { nota: 'obturacion de dos caras en la 36 y limpieza', esperado: ['RES-C:36', 'PROF:'] },
  { nota: 'sacar la muela 18 y la 28', esperado: ['EXT:18', 'EXT:28'] },
  {
    nota: 'Hallazgos: Caries simple en pieza 14, caries compuesta pieza 26',
    esperado: ['RES-S:14', 'RES-C:26'],
  },
  { nota: 'resina simple en 15 y resina compuesta en 25', esperado: ['RES-S:15', 'RES-C:25'] },
  { nota: 'resina mesial en la 24 y corona en la 36', esperado: ['RES-S:24', 'COR:36'] },
];

// Notas nuevas escritas después de ajustar las reglas: miden el acierto sin sesgo de ajuste.
const NUEVAS: { nota: string; esperado: string[] }[] = [
  {
    nota: 'Pte acude por dolor agudo en molar inferior derecho pieza 46 dx pulpitis irreversible plan endodoncia',
    esperado: ['ENDO-M:46'],
  },
  { nota: 'Se sugiere blanqueamiento y limpieza dental', esperado: ['PROF:'] },
  {
    nota: 'Restauraciones en las piezas 34 35 y 44',
    esperado: ['RES-S:34', 'RES-S:35', 'RES-S:44'],
  },
  {
    nota: 'Paciente de 28 años con fractura coronal de la 21 se realizará reconstrucción con resina',
    esperado: ['RES-F:21'],
  },
  {
    nota: 'Extraer los terceros molares 18 28 38 48 bajo anestesia local',
    esperado: ['EXT:18', 'EXT:28', 'EXT:38', 'EXT:48'],
  },
  { nota: 'Corona de zirconio sobre implante en la 36', esperado: ['COR:36', 'IMP:36'] },
  {
    nota: 'la pieza 26 presenta caries interproximal mesial, obturar con resina compuesta',
    esperado: ['RES-C:26'],
  },
  {
    nota: 'Niño de 7 años, sellantes en primeros molares permanentes y fluor',
    esperado: ['SELL:', 'FLUOR:'],
  },
  {
    nota: 'No es necesario tratamiento de conducto en la 11, solo control radiográfico en tres meses',
    esperado: [],
  },
  {
    nota: 'Se toma radiografía de la 47. Pendiente decidir entre endodoncia o extracción.',
    esperado: ['RAD:47', 'ENDO-M:', 'EXT:'],
  },
  {
    nota: 'Plan de tratamiento: 1. profilaxis 2. resina en 15 3. endodoncia en 16 con corona',
    esperado: ['PROF:', 'RES-S:15', 'ENDO-M:16', 'COR:16'],
  },
  { nota: 'Paciente rechaza la extracción de la 37 por ahora', esperado: [] },
  {
    nota: 'cambio de resina antigua en la 11 y 12 por estética',
    esperado: ['RES-S:11', 'RES-S:12'],
  },
  { nota: 'dos coronas en 14 y 15', esperado: ['COR:14', 'COR:15'] },
];

const key = (l: { code: string; tooth?: number }) => l.code + ':' + (l.tooth ?? '');

describe('linesFromNote', () => {
  it('normaliza piezas dictadas en palabras o separadas', () => {
    expect(normalizeNote('Pieza treinta y seis y 4.8, dieciséis')).toBe('pieza 36 y 48, 16');
  });

  it('acierta en dictados clínicos reales (precisión y exhaustividad ≥ 90%)', () => {
    let tp = 0,
      fp = 0,
      fn = 0;
    const fallos: string[] = [];
    for (const { nota, esperado } of CASOS) {
      const got = linesFromNote(nota).map(key);
      const hit = got.filter((g) => esperado.includes(g)).length;
      tp += hit;
      fp += got.length - hit;
      fn += esperado.length - hit;
      if (hit !== got.length || hit !== esperado.length)
        fallos.push(`${nota}\n   esperado ${esperado.join(', ')} · obtenido ${got.join(', ')}`);
    }
    const precision = tp / (tp + fp),
      recall = tp / (tp + fn);
    console.info(
      `Presupuesto desde dictado: ${CASOS.length} notas · precisión ${(precision * 100).toFixed(0)}% · exhaustividad ${(recall * 100).toFixed(0)}%` +
        (fallos.length ? '\n' + fallos.join('\n') : ''),
    );
    expect(precision).toBeGreaterThanOrEqual(0.9);
    expect(recall).toBeGreaterThanOrEqual(0.9);
  });

  it('acierta en notas nuevas, no usadas para ajustar las reglas (≥ 80%)', () => {
    let tp = 0,
      fp = 0,
      fn = 0;
    const fallos: string[] = [];
    for (const { nota, esperado } of NUEVAS) {
      const got = linesFromNote(nota).map(key);
      const hit = got.filter((g) => esperado.includes(g)).length;
      tp += hit;
      fp += got.length - hit;
      fn += esperado.length - hit;
      if (hit !== got.length || hit !== esperado.length)
        fallos.push(`${nota}\n   esperado ${esperado.join(', ')} · obtenido ${got.join(', ')}`);
    }
    const precision = tp / (tp + fp),
      recall = tp / (tp + fn);
    console.info(
      `Notas nuevas: ${NUEVAS.length} · precisión ${(precision * 100).toFixed(0)}% · exhaustividad ${(recall * 100).toFixed(0)}%` +
        (fallos.length ? '\n' + fallos.join('\n') : ''),
    );
    expect(precision).toBeGreaterThanOrEqual(0.8);
    expect(recall).toBeGreaterThanOrEqual(0.8);
  });

  it('cada sugerencia trae su precio de catálogo y la frase que la originó', () => {
    const [line] = linesFromNote('Plan: implante en la 46.');
    expect(line).toMatchObject({ code: 'IMP', tooth: 46, unitCents: 75000, quantity: 1 });
    expect(line?.evidence).toContain('implante');
    expect(linesFromNote('Se recomienda colocar dos implantes.')[0]).toMatchObject({
      quantity: 2,
      needsTooth: true,
    });
  });
});

describe('piezas dictadas sin cuadrante', () => {
  it('agrega la línea y pide elegir la pieza', () => {
    const lines = linesFromNote('Hallazgos: Caries simple en pieza 14, caries compuesta pieza 6');
    expect(lines.map((l) => `${l.code}:${l.tooth ?? ''}`)).toEqual(['RES-S:14', 'RES-C:']);
    expect(lines[1]).toMatchObject({
      needsTooth: true,
      ask: 'Pieza 6: indica el cuadrante (16, 26, 36, 46).',
    });
    expect(lines[1]!.evidence).toBe('caries compuesta pieza 6');
    expect(linesFromNote('extracción del diente 19')[0]?.ask).toContain('no existe');
  });
});

describe('chartFromLines', () => {
  it('deja marcas planificadas válidas y la endodoncia en el endodograma', () => {
    const lines = linesFromNote(
      'Plan: endodoncia de la 36 y corona, resina mesial en la 15, extracción de la 48 y limpieza.',
    ).map((l) => ({ code: l.code, tooth: l.tooth, evidence: l.evidence }));
    const chart = chartFromLines(lines);
    expect(chart.endo.map((e) => e.tooth)).toEqual([36]);
    expect(chart.dental.map((d) => `${d.condition}:${d.tooth}:${d.surface}`).sort()).toEqual([
      'CARIES:15:M',
      'CROWN:36:TOTAL',
      'EXTRACTION:48:TOTAL',
    ]);
    for (const d of chart.dental) expect(DentalData.safeParse(d).success).toBe(true);
    for (const e of chart.endo) expect(EndoData.safeParse(e).success).toBe(true);
  });

  it('avisa cuando la cara no se dictó y no duplica', () => {
    const chart = chartFromLines([
      { code: 'RES-S', tooth: 26 },
      { code: 'RES-C', tooth: 26 },
      { code: 'PROF' },
    ]);
    expect(chart.dental).toHaveLength(1);
    expect(chart.dental[0]).toMatchObject({
      surface: 'O',
      notes: 'Desde consulta rápida. Cara por confirmar.',
    });
  });
});
