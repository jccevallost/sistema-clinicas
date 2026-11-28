import { expect, it } from 'vitest';
import { FacialAssessment, FileMetadata } from './artifacts.js';

it('preserva una observación por región y rechaza zonas duplicadas', () => {
  const finding = { zone: 'SMILE', note: 'Evaluación frontal' };
  const review = { title: 'Evaluación inicial', findings: [finding], plan: '' };
  expect(FacialAssessment.safeParse(review).success).toBe(true);
  expect(FacialAssessment.safeParse({ ...review, findings: [finding, finding] }).success).toBe(
    false,
  );
});

it('exige la fecha y el firmante para un PDF y una etapa para imágenes clínicas', () => {
  expect(
    FileMetadata.safeParse({ kind: 'SIGNED_PDF', title: 'Autorización', stage: 'BEFORE' }).success,
  ).toBe(false);
  expect(
    FileMetadata.safeParse({
      kind: 'SIGNED_PDF',
      title: 'Autorización',
      signer: 'Prueba',
      signedOn: '2026-11-27',
    }).success,
  ).toBe(true);
  expect(
    FileMetadata.safeParse({ kind: 'PHOTO', title: 'Inicial', stage: 'UNKNOWN' }).success,
  ).toBe(false);
});
