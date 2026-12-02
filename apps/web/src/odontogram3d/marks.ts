import { CHART_CONDITION, DENTAL_CONDITIONS } from '@dental/shared';

export type DentalCondition = keyof typeof DENTAL_CONDITIONS;
/** Las condiciones del odontograma más la endodoncia, que en 3D se ve en los conductos. */
export type MarkCondition = DentalCondition | 'ENDO';

/** Un color por condición: el mismo en el esquema 2D, el modelo 3D y las leyendas. */
export const CONDITION_COLORS: Record<MarkCondition, string> = {
  CARIES: '#c95b67',
  RESTORATION: '#628dbc',
  MISSING: '#b6bfca',
  CROWN: '#b69657',
  EXTRACTION: '#8f2d3c',
  SEALANT: '#72a896',
  FRACTURE: '#d9822b',
  IMPLANT: '#8b79ba',
  ENDO: '#9c4f96',
};
export const CONDITION_LABELS: Record<MarkCondition, string> = {
  ...DENTAL_CONDITIONS,
  ENDO: 'Endodoncia',
};

const POSITION = [
  '',
  'incisivo central',
  'incisivo lateral',
  'canino',
  'primer premolar',
  'segundo premolar',
  'primer molar',
  'segundo molar',
  'tercer molar',
];
const POSITION_PRIMARY = [
  '',
  'incisivo central',
  'incisivo lateral',
  'canino',
  'primer molar',
  'segundo molar',
];

/** Nombre clínico de la pieza FDI, p. ej. 36 → "Primer molar inferior izquierdo". */
export function toothName(tooth: number) {
  const q = Math.floor(tooth / 10),
    p = tooth % 10;
  const primary = q >= 5;
  const upper = [1, 2, 5, 6].includes(q),
    right = [1, 4, 5, 8].includes(q);
  const name = (primary ? POSITION_PRIMARY : POSITION)[p] ?? '';
  const text = `${name}${primary ? ' temporal' : ''} ${upper ? 'superior' : 'inferior'} ${right ? 'derecho' : 'izquierdo'}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Línea de presupuesto (código del catálogo) → marca planificada; la endodoncia se ve en los conductos. */
export const conditionForService = (code?: string): MarkCondition | undefined =>
  !code
    ? undefined
    : code.startsWith('ENDO')
      ? 'ENDO'
      : (CHART_CONDITION[code] as MarkCondition | undefined);
