import { z } from 'zod';

export const FACIAL_ZONES = {
  FOREHEAD: 'Frente y tercio superior',
  EYES: 'Línea bipupilar',
  NOSE: 'Nariz y línea media',
  CHEEKS: 'Pómulos y mejillas',
  LIPS: 'Labios y exposición dental',
  SMILE: 'Arco de la sonrisa',
  CHIN: 'Mentón y tercio inferior',
  JAW: 'Contorno mandibular',
} as const;
export type FacialZone = keyof typeof FACIAL_ZONES;
export const FacialAssessment = z.object({
  title: z.string().trim().min(2).max(100),
  findings: z
    .array(
      z.object({
        zone: z.enum(Object.keys(FACIAL_ZONES) as [FacialZone, ...FacialZone[]]),
        note: z.string().trim().min(2).max(500),
      }),
    )
    .min(1)
    .max(8)
    .refine(
      (items) => new Set(items.map((item) => item.zone)).size === items.length,
      'Repita cada zona una sola vez.',
    ),
  plan: z.string().trim().max(1500),
});
export type FacialAssessment = z.infer<typeof FacialAssessment>;
export const MEDIA_STAGES = {
  BEFORE: 'Antes',
  DURING: 'Durante',
  AFTER: 'Después',
  XRAY: 'Radiografía',
} as const;
export type MediaStage = keyof typeof MEDIA_STAGES;
export const FileMetadata = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('PHOTO'),
    title: z.string().trim().min(2).max(100),
    stage: z.enum(['BEFORE', 'DURING', 'AFTER', 'XRAY']),
    note: z.string().trim().max(1500).default(''),
  }),
  z.object({
    kind: z.literal('SIGNED_PDF'),
    title: z.string().trim().min(2).max(100),
    signer: z.string().trim().min(2).max(150),
    signedOn: z.iso.date(),
  }),
]);
export const MAX_CLINICAL_FILE = 8 * 1024 * 1024;
export type ClinicalArtifact = {
  id: string;
  title: string;
  kind: 'FACIAL' | 'PHOTO' | 'SIGNED_PDF' | 'SIMULATION';
  details: Partial<FacialAssessment> & {
    stage?: MediaStage;
    note?: string;
    signer?: string;
    signedOn?: string;
    sourceId?: string;
    model?: string;
    reviewedAt?: string;
  };
  mediaType: string | null;
  byteLength: number;
  sha256: string | null;
  version: number;
  createdAt: string;
};
