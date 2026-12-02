import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { fmtDate, localDayOf } from '../session';
import { CONDITION_COLORS, CONDITION_LABELS } from '../odontogram3d/marks';
import { visitsFrom, type Change, type Revision, type Visit } from '../odontogram3d/history';

const STATE = { EXISTING: 'existente', PLANNED: 'planificado', COMPLETED: 'realizado' } as const;
const STAGE: Record<string, string> = {
  DIAGNOSIS: 'diagnóstico',
  ACCESS: 'acceso',
  INSTRUMENTATION: 'instrumentación',
  OBTURATION: 'obturación',
  CONTROL: 'control',
};
const describe = (c: Change) => {
  if (c.kind === 'removed') return 'quitado';
  if (c.condition === 'ENDO') return (c.kind === 'added' ? 'nueva · ' : '') + STAGE[c.stage ?? ''];
  if (c.from && c.state) return `${STATE[c.from]} → ${STATE[c.state]}`;
  return (c.kind === 'added' ? 'nuevo · ' : 'actualizado · ') + (c.state ? STATE[c.state] : '');
};

export function useChartHistory(patientId: string) {
  const query = useQuery({
    // Bajo 'practice' para refrescarse cada vez que se guarda una marca.
    queryKey: ['practice', 'history', patientId],
    queryFn: async () => {
      const [dental, endo] = await Promise.all([
        api<Revision[]>(`/practice/history/DENTAL?patientId=${patientId}`),
        api<Revision[]>(`/practice/history/ENDO?patientId=${patientId}`).catch(() => []),
      ]);
      return { dental, endo };
    },
  });
  const visits = useMemo(
    () => (query.data ? visitsFrom(query.data.dental, query.data.endo, localDayOf) : []),
    [query.data],
  );
  return { ...query, visits };
}

/** Línea de tiempo por consulta: elegir una muestra el odontograma tal como quedó ese día. */
export function ChartHistory({
  visits,
  picked,
  onPick,
}: {
  visits: Visit[];
  picked: Visit | null;
  onPick: (visit: Visit | null) => void;
}) {
  if (!visits.length) return null;
  return (
    <section className="chart-history" aria-label="Historia del odontograma">
      <div className="history-strip">
        <button
          type="button"
          className="history-chip"
          aria-pressed={!picked}
          onClick={() => onPick(null)}
        >
          <strong>Hoy</strong>
          <small>Estado actual</small>
        </button>
        {[...visits].reverse().map((v) => (
          <button
            type="button"
            key={v.key}
            className="history-chip"
            aria-pressed={picked?.key === v.key}
            onClick={() => onPick(v)}
          >
            <strong>{fmtDate(v.at)}</strong>
            <small>
              {v.author ?? 'Registro previo'} · {v.changes.length}{' '}
              {v.changes.length === 1 ? 'cambio' : 'cambios'}
              {v.fromQuickConsult ? ' · consulta rápida' : ''}
            </small>
          </button>
        ))}
      </div>
      {picked && (
        <div className="history-detail" aria-live="polite">
          <p className="muted small">
            Odontograma al {fmtDate(picked.at)} · solo lectura. Para registrar, vuelve a{' '}
            <button type="button" className="text-button" onClick={() => onPick(null)}>
              Hoy
            </button>
          </p>
          <h4>Cambios de esta consulta</h4>
          <ul className="history-changes">
            {picked.changes.map((c, i) => (
              <li key={i} style={{ ['--tag' as string]: CONDITION_COLORS[c.condition] }}>
                <i aria-hidden="true" data-kind={c.kind} />
                <b>{c.tooth}</b> {CONDITION_LABELS[c.condition]}
                {c.surface && c.surface !== 'TOTAL' ? ` (${c.surface})` : ''}
                <span className="muted"> · {describe(c)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
