import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { Feedback, useRecords } from './PracticeUI';
import { fmtDate } from '../session';
import { Icon, type IconName } from './Icon';
import type { PatientSnapshot } from '../quick/vault';

/** Clinical summary as cards; each card opens the tab that holds its detail. */
export function PatientBrief({ id, onOpen }: { id: string; onOpen: (tab: string) => void }) {
  const dental = useRecords('DENTAL', id),
    endo = useRecords('ENDO', id),
    inter = useRecords('REFERRAL', id);
  const notes = useQuery({
    queryKey: ['quick-patient', id],
    queryFn: () => api<PatientSnapshot>('/quick-consult/patients/' + id),
  });
  const planned = (dental.data ?? []).filter((r) => r.data.state === 'PLANNED');
  const teeth = [...new Set(planned.map((r) => r.data.tooth))];
  const last = notes.data?.notes[0],
    active = inter.data?.filter((r) => ['REQUESTED', 'ACCEPTED'].includes(r.data.status)) ?? [];
  const cards: {
    tab: string;
    icon: IconName;
    title: string;
    value: string;
    detail: string;
    loading: boolean;
  }[] = [
    {
      loading: dental.isLoading,
      tab: 'odontograma',
      icon: 'tooth',
      title: 'Por tratar',
      value: String(teeth.length),
      detail: teeth.length ? 'Piezas ' + teeth.join(', ') : 'Sin marcas planificadas',
    },
    {
      loading: endo.isLoading,
      tab: 'endodograma',
      icon: 'layers',
      title: 'Endodoncia',
      value: endo.data?.[0] ? 'Pieza ' + endo.data[0].data.tooth : '—',
      detail: endo.data?.[0]?.data.diagnosis ?? 'Sin registro',
    },
    {
      loading: inter.isLoading,
      tab: 'interconsultas',
      icon: 'referral',
      title: 'Interconsultas',
      value: String(active.length),
      detail: active.map((r) => r.data.specialty).join(', ') || 'Ninguna abierta',
    },
    {
      loading: notes.isLoading,
      tab: 'historia',
      icon: 'history',
      title: 'Última evolución',
      value: last ? fmtDate(last.data.capturedAt) : '—',
      detail: last?.data.text ?? 'Sin evolución registrada',
    },
  ];
  return (
    <>
      <Feedback error={dental.error ?? endo.error ?? inter.error ?? notes.error} />
      <div className="brief-grid">
        {cards.map((card) => (
          <button
            type="button"
            className="card brief-card"
            key={card.tab}
            onClick={() => onOpen(card.tab)}
          >
            <span className="stat-icon">
              <Icon name={card.icon} />
            </span>
            <span className="stat-label">{card.title}</span>
            {card.loading ? (
              <span className="brief-skel" aria-label="Cargando" role="status" />
            ) : (
              <>
                <strong className="brief-reveal">{card.value}</strong>
                <small className="brief-reveal">{card.detail}</small>
              </>
            )}
            <span className="brief-go">
              <Icon name="chevron" size={14} />
            </span>
          </button>
        ))}
      </div>
    </>
  );
}
