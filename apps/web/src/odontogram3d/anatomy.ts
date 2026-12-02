// Medidas promedio por pieza (mm), según tablas de anatomía dental: ancho mesiodistal,
// grosor vestíbulo-lingual, alto de corona, largo de raíz y número de raíces.
export type ToothKind = 'incisor' | 'canine' | 'premolar' | 'molar';
export type ToothSpec = {
  tooth: number;
  kind: ToothKind;
  width: number;
  depth: number;
  crown: number;
  root: number;
  roots: number;
  upper: boolean;
};

const PERMANENT: Record<'upper' | 'lower', [ToothKind, number, number, number, number, number][]> =
  {
    //        tipo        ancho grosor corona raíz raíces   (posición 1 → 8)
    upper: [
      ['incisor', 8.5, 7, 10.5, 13, 1],
      ['incisor', 6.5, 6, 9, 13, 1],
      ['canine', 7.5, 8, 10, 17, 1],
      ['premolar', 7, 9, 8.5, 14, 2],
      ['premolar', 6.5, 9, 8, 14, 1],
      ['molar', 10, 11, 7.5, 13, 3],
      ['molar', 9, 11, 7, 12, 3],
      ['molar', 8.5, 10, 6.5, 11, 3],
    ],
    lower: [
      ['incisor', 5, 6, 9, 12.5, 1],
      ['incisor', 5.5, 6.5, 9.5, 14, 1],
      ['canine', 7, 7.5, 11, 16, 1],
      ['premolar', 7, 7.5, 8.5, 14, 1],
      ['premolar', 7, 8, 8, 14.5, 1],
      ['molar', 11, 10.5, 7.5, 14, 2],
      ['molar', 10.5, 10, 7, 13, 2],
      ['molar', 10, 9.5, 7, 11, 2],
    ],
  };
// Temporales: incisivos y caninos más pequeños; 4 y 5 son molares temporales.
const PRIMARY: Record<'upper' | 'lower', [ToothKind, number, number, number, number, number][]> = {
  upper: [
    ['incisor', 6.5, 5, 6, 10, 1],
    ['incisor', 5.1, 4, 5.6, 11, 1],
    ['canine', 7, 7, 6.5, 13, 1],
    ['molar', 7.3, 8.5, 5.1, 10, 3],
    ['molar', 8.2, 10, 5.7, 11, 3],
  ],
  lower: [
    ['incisor', 4, 4, 5, 9, 1],
    ['incisor', 4.5, 4, 5.2, 10, 1],
    ['canine', 5, 5, 6, 11.5, 1],
    ['molar', 7.7, 7, 6, 9.5, 2],
    ['molar', 9.9, 8.7, 5.5, 10, 2],
  ],
};

export function toothSpec(tooth: number): ToothSpec | undefined {
  const quadrant = Math.floor(tooth / 10),
    position = tooth % 10;
  const primary = quadrant >= 5;
  const upper = quadrant === 1 || quadrant === 2 || quadrant === 5 || quadrant === 6;
  const row = (primary ? PRIMARY : PERMANENT)[upper ? 'upper' : 'lower'][position - 1];
  if (!row || quadrant < 1 || quadrant > 8) return undefined;
  const [kind, width, depth, crown, root, roots] = row;
  return { tooth, kind, width, depth, crown, root, roots, upper };
}

export const QUADRANTS = {
  permanent: [
    [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28],
    [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38],
  ],
  primary: [
    [55, 54, 53, 52, 51, 61, 62, 63, 64, 65],
    [85, 84, 83, 82, 81, 71, 72, 73, 74, 75],
  ],
} as const;

/** Media arcada (desde la línea media hacia atrás) en mm, vista desde arriba: x lateral, z atrás. */
const HALF_ARCH: [number, number][] = [
  [0, 0],
  [8, -1.8],
  [15.5, -7],
  [20.5, -14.5],
  [23.5, -23],
  [25.5, -33],
  [27, -44],
  [28, -55],
];

function along(points: [number, number][], distance: number) {
  let left = distance;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1]!,
      [bx, bz] = points[i]!;
    const length = Math.hypot(bx - ax, bz - az);
    if (left <= length || i === points.length - 1) {
      const t = Math.min(left / length, 1.4);
      return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, tx: bx - ax, tz: bz - az };
    }
    left -= length;
  }
  return { x: 0, z: 0, tx: 1, tz: 0 };
}

/** `mirror`: las piezas del lado derecho del paciente son la imagen en espejo de las del izquierdo. */
export type Placement = ToothSpec & { x: number; z: number; rotation: number; mirror: boolean };

/**
 * Coloca cada pieza a lo largo de la arcada sumando los anchos reales, de modo que la forma
 * de la arcada sale de las medidas de los dientes. El cuadrante 1 y 4 (derecha del paciente)
 * queda a la izquierda de quien mira de frente, como en la clínica.
 */
export function archLayout(dentition: 'permanent' | 'primary'): Placement[] {
  const out: Placement[] = [];
  for (const row of QUADRANTS[dentition]) {
    const upper = row[0] < 30 || (row[0] >= 50 && row[0] < 70);
    const scale = upper ? 1 : 0.9;
    const arch = HALF_ARCH.map(([x, z]) => [x * scale, z * scale] as [number, number]);
    for (const side of [-1, 1]) {
      const teeth = row.filter((t) =>
        (side < 0 ? [1, 4, 5, 8] : [2, 3, 6, 7]).includes(Math.floor(t / 10)),
      );
      const ordered = [...teeth].sort((a, b) => (a % 10) - (b % 10));
      let distance = 0;
      for (const tooth of ordered) {
        const spec = toothSpec(tooth)!;
        const point = along(arch, distance + spec.width / 2);
        distance += spec.width + 0.15;
        // Eje z local hacia vestibular, x local hacia distal; el lado derecho se refleja.
        const angle = Math.atan2(-point.tz, point.tx);
        const rotation = side > 0 ? angle : -angle;
        out.push({ ...spec, x: point.x * side, z: point.z, rotation, mirror: side < 0 });
      }
    }
  }
  return out;
}

/** Cara de la pieza en coordenadas locales: x distal (+) / mesial (−), z vestibular (+) / lingual (−). */
export function surfaceOffset(spec: ToothSpec, surface: string) {
  const w = spec.width / 2,
    d = spec.depth / 2,
    top = spec.crown;
  switch (surface) {
    case 'M':
      return { x: -w * 0.92, y: top * 0.55, z: 0, normal: [-1, 0, 0] as const };
    case 'D':
      return { x: w * 0.92, y: top * 0.55, z: 0, normal: [1, 0, 0] as const };
    case 'V':
      return { x: 0, y: top * 0.5, z: d * 0.95, normal: [0, 0, 1] as const };
    case 'L':
      return { x: 0, y: top * 0.5, z: -d * 0.95, normal: [0, 0, -1] as const };
    default:
      return { x: 0, y: top * 0.98, z: 0, normal: [0, 1, 0] as const };
  }
}
