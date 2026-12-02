import { describe, expect, it } from 'vitest';
import { marksAt, visitsFrom, type Revision } from './history';

const rev = (over: Partial<Revision> & { data: Revision['data'] }): Revision => ({
  id: crypto.randomUUID(),
  recordId: 'r1',
  version: 1,
  deleted: false,
  consultId: null,
  recordedAt: '2026-10-15T15:00:00.000Z',
  recordedBy: 'Dra. Andrade',
  ...over,
});
const day = (iso: string) => iso.slice(0, 10);

describe('historia del odontograma', () => {
  const caries = { tooth: 36, condition: 'CARIES', surface: 'O', state: 'PLANNED' };
  const dental = [
    rev({ data: caries }),
    rev({ recordId: 'r2', data: { ...caries, tooth: 16 }, recordedAt: '2026-10-15T15:05:00.000Z' }),
    rev({
      version: 2,
      data: { ...caries, condition: 'RESTORATION', state: 'COMPLETED' },
      recordedAt: '2026-11-20T14:00:00.000Z',
      consultId: 'c-1',
    }),
    rev({
      recordId: 'r2',
      version: 2,
      deleted: true,
      data: { ...caries, tooth: 16 },
      recordedAt: '2026-11-20T14:01:00.000Z',
      consultId: 'c-1',
    }),
  ];
  const endo = [
    rev({
      recordId: 'e1',
      data: { tooth: 37, stage: 'DIAGNOSIS' },
      recordedAt: '2026-11-20T14:02:00.000Z',
      consultId: 'c-1',
    }),
  ];

  it('agrupa por consulta rápida o por día y profesional', () => {
    const visits = visitsFrom(dental, endo, day);
    expect(visits).toHaveLength(2);
    expect(visits[0]!.changes.map((c) => c.kind)).toEqual(['added', 'added']);
    expect(visits[1]).toMatchObject({ fromQuickConsult: true, author: 'Dra. Andrade' });
  });

  it('dice qué cambió en cada visita y cómo quedó la boca', () => {
    const [first, second] = visitsFrom(dental, endo, day);
    expect(second!.changes).toEqual([
      expect.objectContaining({ tooth: 36, kind: 'changed', from: 'PLANNED', state: 'COMPLETED' }),
      expect.objectContaining({ tooth: 16, kind: 'removed' }),
      expect.objectContaining({ tooth: 37, condition: 'ENDO', kind: 'added' }),
    ]);
    // El estado de una visita pasada no cambia con lo que vino después.
    expect(
      marksAt(first!)
        .map((m) => `${m.tooth}:${m.state}`)
        .sort(),
    ).toEqual(['16:PLANNED', '36:PLANNED']);
    expect(
      marksAt(second!)
        .map((m) => `${m.tooth}:${m.condition}:${m.state}`)
        .sort(),
    ).toEqual(['36:RESTORATION:COMPLETED', '37:ENDO:PLANNED']);
  });
});
