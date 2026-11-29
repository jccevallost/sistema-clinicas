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
