/** Starting prices for the clinic demo, in US cents. Quotes retain the price selected at issue. */
export const SERVICE_CATALOG = [
  { code: 'EVAL', name: 'Evaluación odontológica', cents: 2000, tooth: false },
  { code: 'LIM-F', name: 'Limpieza y flúor', cents: 2500, tooth: false },
  { code: 'PROF', name: 'Profilaxis dental', cents: 2000, tooth: false },
  { code: 'FLUOR', name: 'Aplicación de flúor', cents: 1500, tooth: false },
  { code: 'RAD', name: 'Radiografía periapical', cents: 1000, tooth: true },
  { code: 'RES-S', name: 'Resina simple', cents: 4000, tooth: true },
  { code: 'RES-C', name: 'Resina compuesta', cents: 6000, tooth: true },
  { code: 'RES-F', name: 'Reconstrucción de pieza fracturada', cents: 7500, tooth: true },
  { code: 'SELL', name: 'Sellante de fosas y fisuras', cents: 2000, tooth: true },
  { code: 'EXT', name: 'Extracción simple', cents: 4500, tooth: true },
  { code: 'ENDO-A', name: 'Endodoncia anterior', cents: 13000, tooth: true },
  { code: 'ENDO-P', name: 'Endodoncia premolar', cents: 17000, tooth: true },
  { code: 'ENDO-M', name: 'Endodoncia molar', cents: 23000, tooth: true },
  { code: 'COR', name: 'Corona cerámica', cents: 32000, tooth: true },
  { code: 'IMP', name: 'Implante dental', cents: 75000, tooth: true },
] as const;

export const FDI_GROUPS = [
  {
    label: 'Dentición permanente',
    teeth: [
      11, 12, 13, 14, 15, 16, 17, 18, 21, 22, 23, 24, 25, 26, 27, 28, 31, 32, 33, 34, 35, 36, 37,
      38, 41, 42, 43, 44, 45, 46, 47, 48,
    ],
  },
  {
    label: 'Dentición temporal',
    teeth: [51, 52, 53, 54, 55, 61, 62, 63, 64, 65, 71, 72, 73, 74, 75, 81, 82, 83, 84, 85],
  },
] as const;

type ServiceCode = (typeof SERVICE_CATALOG)[number]['code'];
const BY_CONDITION: Record<string, ServiceCode> = {
  FRACTURE: 'RES-F',
  EXTRACTION: 'EXT',
  MISSING: 'IMP',
  IMPLANT: 'IMP',
  CROWN: 'COR',
  SEALANT: 'SELL',
};

/** Suggested service for a planned odontogram finding; the professional can change it. */
export function suggestService(condition: string, surfaces: number) {
  const code =
    condition === 'CARIES' || condition === 'RESTORATION'
      ? surfaces > 1
        ? 'RES-C'
        : 'RES-S'
      : BY_CONDITION[condition];
  return SERVICE_CATALOG.find((service) => service.code === code);
}

/** One quote line per tooth and finding; surfaces of the same finding are counted together. */
export function linesFromFindings(
  marks: { tooth: number; condition: string; surface: string }[],
): { description: string; tooth: number; quantity: number; unitCents: number }[] {
  const groups = new Map<string, { tooth: number; condition: string; surfaces: Set<string> }>();
  for (const mark of marks) {
    const key = mark.tooth + ':' + mark.condition;
    const group = groups.get(key) ?? {
      tooth: mark.tooth,
      condition: mark.condition,
      surfaces: new Set(),
    };
    group.surfaces.add(mark.surface);
    groups.set(key, group);
  }
  return [...groups.values()].flatMap(({ tooth, condition, surfaces }) => {
    const service = suggestService(condition, surfaces.has('TOTAL') ? 5 : surfaces.size);
    return service
      ? [{ description: service.name, tooth, quantity: 1, unitCents: service.cents }]
      : [];
  });
}
