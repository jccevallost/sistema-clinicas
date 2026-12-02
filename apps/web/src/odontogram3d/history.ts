import type { Mark3D } from './scene';
import type { MarkCondition } from './marks';

export type Revision = {
  id: string;
  recordId: string;
  version: number;
  data: Record<string, unknown>;
  deleted: boolean;
  consultId: string | null;
  recordedAt: string;
  recordedBy: string | null;
};
type Dental = {
  tooth: number;
  condition: string;
  state: Mark3D['state'];
  surface: string;
  notes?: string;
};
type Endo = { tooth: number; stage: string; diagnosis?: string };

export type Change = {
  tooth: number;
  condition: MarkCondition;
  kind: 'added' | 'changed' | 'removed';
  surface?: string;
  state?: Mark3D['state'];
  from?: Mark3D['state'];
  stage?: string;
};
export type Visit = {
  key: string;
  at: string;
  author: string | null;
  fromQuickConsult: boolean;
  changes: Change[];
  /** Odontograma (y endodograma) tal como quedó al terminar esta visita. */
  dental: Map<string, Dental>;
  endo: Map<string, Endo>;
};

/**
 * Agrupa las revisiones en visitas: los cambios de una misma consulta rápida van juntos; los
 * hechos desde la ficha se agrupan por día y profesional. Reproduce la historia en orden para
 * saber qué se agregó, cambió o quitó en cada visita y cómo quedó la boca al final de cada una.
 */
export function visitsFrom(
  dental: Revision[],
  endo: Revision[],
  dayOf: (iso: string) => string,
): Visit[] {
  const all = [
    ...dental.map((r) => ({ ...r, source: 'DENTAL' as const })),
    ...endo.map((r) => ({ ...r, source: 'ENDO' as const })),
  ].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
  const visits: Visit[] = [];
  const dentalNow = new Map<string, Dental>(),
    endoNow = new Map<string, Endo>();
  for (const r of all) {
    const key = r.consultId ?? dayOf(r.recordedAt) + ':' + (r.recordedBy ?? '');
    let visit = visits.at(-1);
    if (!visit || visit.key !== key) {
      visit = {
        key,
        at: r.recordedAt,
        author: r.recordedBy,
        fromQuickConsult: !!r.consultId,
        changes: [],
        dental: new Map(),
        endo: new Map(),
      };
      visits.push(visit);
    }
    visit.at = r.recordedAt;
    if (r.source === 'DENTAL') {
      const data = r.data as Dental,
        before = dentalNow.get(r.recordId);
      if (r.deleted) dentalNow.delete(r.recordId);
      else dentalNow.set(r.recordId, data);
      visit.changes.push({
        tooth: data.tooth,
        condition: data.condition as MarkCondition,
        surface: data.surface,
        state: data.state,
        kind: r.deleted ? 'removed' : before ? 'changed' : 'added',
        from: before && before.state !== data.state ? before.state : undefined,
      });
    } else {
      const data = r.data as Endo,
        before = endoNow.get(r.recordId);
      if (r.deleted) endoNow.delete(r.recordId);
      else endoNow.set(r.recordId, data);
      visit.changes.push({
        tooth: data.tooth,
        condition: 'ENDO',
        stage: data.stage,
        kind: r.deleted ? 'removed' : before ? 'changed' : 'added',
      });
    }
    visit.dental = new Map(dentalNow);
    visit.endo = new Map(endoNow);
  }
  return visits;
}

/** Marcas para el modelo 3D a partir del estado de una visita. */
export function marksAt(visit: Visit): Mark3D[] {
  return [
    ...[...visit.dental.values()].map((d) => ({
      tooth: d.tooth,
      condition: d.condition as MarkCondition,
      state: d.state,
      surface: d.surface,
    })),
    ...[...visit.endo.values()].map((e) => ({
      tooth: e.tooth,
      condition: 'ENDO' as const,
      state: (e.stage === 'CONTROL' ? 'COMPLETED' : 'PLANNED') as Mark3D['state'],
    })),
  ];
}
