import { expect, it } from 'vitest';
import { makePdf } from './documents';
it('genera un PDF paginado con offsets correctos y texto escapado', () => {
  const pdf = makePdf([
    'Clínica (prueba) \\ Ecuador',
    ...Array.from({ length: 100 }, (_, i) => `Tratamiento ${i + 1} - USD 65.00`),
  ]);
  const text = Array.from(pdf, (c) => String.fromCharCode(c)).join('');
  expect(text).toContain('/Count 3');
  expect(text).toContain('Clínica \\(prueba\\) \\\\ Ecuador');
  const start = Number(text.match(/startxref\n(\d+)/)?.[1]);
  expect(text.slice(start, start + 4)).toBe('xref');
  const offsets = [...text.matchAll(/^(\d{10}) 00000 n/gm)].map((m) => Number(m[1]));
  offsets.forEach((offset, i) =>
    expect(text.slice(offset, offset + String(i + 1).length + 6)).toBe(`${i + 1} 0 obj`),
  );
});

it('incorpora el esquema vectorial, las regiones y el plan en un anexo paginado', () => {
  const pdf = makePdf(['Plan de tratamiento'], {
    createdAt: '2026-11-27T14:00:00Z',
    details: {
      title: 'Valoración inicial',
      findings: [{ zone: 'SMILE', note: 'Observación de la sonrisa' }],
      plan: 'Documentar la evolución',
    },
  });
  const text = Array.from(pdf, (c) => String.fromCharCode(c)).join('');
  expect(text).toContain('/Count 2');
  expect(text).toContain('6. Arco de la sonrisa');
  expect(text).toContain('Documentar la evolución');
  expect(text).toContain('1.15 0 0 -1.15');
});

it('genera un DOCX con el nombre de la imagen, su relación y texto escapado', async () => {
  const { makeDocx } = await import('./docx');
  const doc = makeDocx(['Precio < A & B'], {
    notes: ['Observación'],
    image: new Uint8Array([133, 80, 78, 71]),
  });
  expect(Array.from(doc.subarray(0, 4))).toEqual([80, 75, 3, 4]);
  const entries = new TextDecoder().decode(doc);
  expect(entries).toContain('word/media/cara.png');
  expect(entries).toContain('Target="media/cara.png"');
  expect(entries).toContain('Precio &lt; A &amp; B');
});
