import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { Feedback, useRecords } from './PracticeUI';
import { fmtDate } from '../session';
import type { PatientSnapshot } from '../quick/vault';
export function PatientBrief({ id }: { id: string }) {
  const dental = useRecords('DENTAL', id),
    endo = useRecords('ENDO', id),
    inter = useRecords('REFERRAL', id);
  const notes = useQuery({
    queryKey: ['quick-patient', id],
    queryFn: () => api<PatientSnapshot>('/quick-consult/patients/' + id),
  });
  const last = notes.data?.notes[0],
    active = inter.data?.filter((r) => ['REQUESTED', 'ACCEPTED'].includes(r.data.status)) ?? [];
  return (
    <section className="card">
      <h2>Antes de atender</h2>
      <Feedback error={dental.error ?? endo.error ?? inter.error ?? notes.error} />
      <dl className="kv">
        <dt>Tratamientos planificados</dt>
        <dd>
          {dental.isLoading
            ? 'Cargando…'
            : (dental.data ?? [])
                .filter((r) => r.data.state === 'PLANNED')
                .map((r) => 'Pieza ' + r.data.tooth + ' · ' + r.data.surface)
                .join(', ') || 'Sin marcas planificadas'}
        </dd>
        <dt>Última revisión de endodoncia</dt>
        <dd>
          {endo.data?.[0]
            ? 'Pieza ' + endo.data[0].data.tooth + ' · ' + endo.data[0].data.diagnosis
            : 'Sin registro'}
        </dd>
        <dt>Interconsultas abiertas</dt>
        <dd>
          {active.map((r) => r.data.specialty + ' · ' + r.data.reason).join(' / ') ||
            'Sin interconsultas abiertas'}
        </dd>
        <dt>Última evolución</dt>
        <dd>
          {last
            ? fmtDate(last.data.capturedAt) + ' · ' + last.data.text
            : 'Sin evolución registrada'}
        </dd>
      </dl>
    </section>
  );
}
