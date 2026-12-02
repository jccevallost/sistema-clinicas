import { Metric, Skeleton } from '@dental/ui';
import { Link, Navigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { type ModuleCode } from '@dental/domain';
import { api } from '../api';
import { can, useMe } from '../session';
import { dateLabel, localDay, timeLabel } from '../practice';
import { Icon } from '../components/Icon';
import { Empty, Feedback, Status, useRecords, useResources } from '../components/PracticeUI';
import type { Patient } from './Patients';
export const MODULE_LABELS: Record<ModuleCode, string> = {
  BASE: 'Base',
  COMMERCIAL: 'Comercial',
  TRACE: 'Trazabilidad',
  FINANCE: 'Financiero',
  LOYALTY: 'Fidelización',
};
export function MyDay() {
  const { data: me } = useMe();
  const patients = useQuery({
    queryKey: ['patients', 'all'],
    queryFn: () => api<Patient[]>('/patients?limit=50'),
    enabled: can(me, 'patient:read_demographics'),
  });
  const appointments = useRecords('APPOINTMENT', undefined, can(me, 'schedule:read'));
  const recalls = useRecords('RECALL', undefined, can(me, 'schedule:read'));
  const referrals = useRecords('REFERRAL', undefined, can(me, 'patient:read_clinical'));
  const resources = useResources();
  const audit = useQuery({
    queryKey: ['audit-verify'],
    queryFn: () => api<{ intact: boolean }>('/audit/verify'),
    enabled: can(me, 'audit:read'),
  });
  const incoming = useQuery({
    queryKey: ['contact-status'],
    queryFn: () => api<{ urgent: number }>('/contact/status'),
    enabled: can(me, 'schedule:read') && !me?.mfaPending,
    refetchInterval: 30000,
  });
  if (!me) return null;
  if (me.mfaPending) return <Navigate to="/seguridad" replace />;
  const activeZone = me.branches.sites.find((s) => s.id === me.branches.scope)?.timezone;
  const chairZone = (id: string) =>
    resources.data?.chairs.find((c) => c.id === id)?.site.timezone ?? activeZone;
  const today = localDay(new Date(), activeZone);
  const rows = (appointments.data ?? [])
    .filter(
      (a) =>
        localDay(new Date(a.data.startsAt), chairZone(a.data.chairId)) ===
          localDay(new Date(), chairZone(a.data.chairId)) && a.data.status !== 'CANCELLED',
    )
    .sort((a, b) => a.data.startsAt.localeCompare(b.data.startsAt));
  const pending = recalls.data?.filter((r) => r.data.status === 'PENDING') ?? [];
  const completed = rows.filter((a) => a.data.status === 'COMPLETED').length;
  const name = (r: { patientId: string | null; patientName?: string }) => {
    if (r.patientName) return r.patientName;
    const p = patients.data?.find((p) => p.id === r.patientId);
    return p ? `${p.firstName} ${p.lastName}` : 'Paciente asignado';
  };
  const inClinic = rows.filter((a) => ['CHECKED_IN', 'IN_CHAIR'].includes(a.data.status)).length;
  const next = rows.find(
    (a) =>
      !['COMPLETED', 'NO_SHOW'].includes(a.data.status) &&
      Date.parse(a.data.startsAt) >= Date.now() - 30 * 60000,
  );
  const first = me.user.fullName.replace(/^(Dra?\.)\s*/, '').split(' ')[0];
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Mi día</h1>
          <p className="lead">Lo que pasa hoy en la sucursal activa.</p>
        </div>
        <div className="page-actions">
          {can(me, 'clinical:write') && (
            <Link className="btn secondary" to="/consulta-rapida">
              <Icon name="tooth" size={17} />
              Abrir consulta rápida
            </Link>
          )}
          {can(me, 'schedule:write') && (
            <Link className="btn" to="/agenda?nuevo=1">
              <Icon name="plus" size={17} />
              Nueva cita
            </Link>
          )}
        </div>
      </div>
      {!!incoming.data?.urgent && (
        <div className="alert">
          <strong>{incoming.data.urgent} conversaciones prioritarias esperan recepción.</strong>{' '}
          <Link to="/contacto?view=inbox">Revisar bandeja</Link>
        </div>
      )}
      <section className="card now-strip" aria-label="Ahora">
        <div>
          <h2>Hola, {first}</h2>
          {next ? (
            <p>
              Siguiente:{' '}
              <strong>{timeLabel(next.data.startsAt, chairZone(next.data.chairId))}</strong>{' '}
              <Link to={`/pacientes/${next.patientId}`}>{name(next)}</Link> · {next.data.reason}
            </p>
          ) : (
            <p>
              {rows.length ? 'Ya no quedan citas por atender hoy.' : 'Hoy no hay citas agendadas.'}
            </p>
          )}
        </div>
        <div className="now-counters">
          <Link to="/agenda?estado=CHECKED_IN">
            <strong>{inClinic}</strong>
            <small>En clínica</small>
          </Link>
          <Link to="/agenda?estado=SCHEDULED">
            <strong>{rows.filter((a) => a.data.status === 'SCHEDULED').length}</strong>
            <small>Por confirmar</small>
          </Link>
          <Link to="/agenda?estado=COMPLETED">
            <strong>{completed}</strong>
            <small>Completadas</small>
          </Link>
        </div>
      </section>
      <div className="grid">
        {[
          {
            label: 'Citas de hoy',
            to: '/agenda',
            visible: can(me, 'schedule:read'),
            value: rows.length,
            icon: 'calendar' as const,
            color: '',
            sub: `${rows.filter((a) => a.data.status === 'CONFIRMED').length} confirmadas`,
          },
          {
            label: 'Pacientes en directorio',
            to: '/pacientes',
            visible: can(me, 'patient:read_demographics'),
            value: patients.data?.length ?? 0,
            icon: 'users' as const,
            color: 'blue',
            sub: 'Abrir directorio',
          },
          {
            label: 'Controles por agendar',
            to: '/asistente',
            visible: can(me, 'schedule:read'),
            value: pending.length,
            icon: 'clock' as const,
            color: 'orange',
            sub: `${pending.filter((r) => r.data.dueDate < today).length} con fecha vencida`,
          },
          {
            label: 'Interconsultas abiertas',
            to: '/interconsultas',
            visible: can(me, 'patient:read_clinical'),
            value:
              referrals.data?.filter((r) => ['REQUESTED', 'ACCEPTED'].includes(r.data.status))
                .length ?? 0,
            icon: 'referral' as const,
            color: 'purple',
            sub: 'En seguimiento',
          },
        ]
          .filter((metric) => metric.visible)
          .map((s) => (
            <Link
              aria-label={s.label + ' · ' + s.value}
              key={s.label}
              to={s.to}
              className="dashboard-metric"
            >
              <Metric
                label={s.label}
                value={
                  appointments.isLoading ? (
                    <Skeleton label={'Cargando ' + s.label} rows={1} />
                  ) : (
                    s.value
                  )
                }
                period=""
                variation={s.sub}
                icon={<Icon name={s.icon} />}
              />
            </Link>
          ))}
      </div>
      <Feedback error={appointments.error ?? patients.error ?? recalls.error} />
      <div className="two-col">
        <section className="card">
          <div className="card-header">
            <div>
              <h2>
                La agenda de hoy <span className="badge">{rows.length} citas</span>
              </h2>
            </div>
            {can(me, 'schedule:read') && (
              <Link className="text-button" to="/agenda">
                Ver agenda <Icon name="chevron" size={14} />
              </Link>
            )}
          </div>
          {rows.slice(0, 6).map((a) => (
            <div className="appointment-row" key={a.id}>
              <span className="appointment-time">
                {timeLabel(a.data.startsAt, chairZone(a.data.chairId))}
              </span>
              <span className="time-track" />
              <span className="avatar blue">
                {name(a)
                  .split(' ')
                  .slice(0, 2)
                  .map((s) => s[0])
                  .join('')}
              </span>
              <div className="details">
                <Link
                  to={`/pacientes/${a.patientId}`}
                  style={{ color: 'inherit', textDecoration: 'none' }}
                >
                  <strong>{name(a)}</strong>
                </Link>
                <small>
                  {a.data.reason} ·{' '}
                  {resources.data?.doctors.find((d) => d.id === a.memberId)?.user.fullName ??
                    'Equipo clínico'}
                </small>
              </div>
              <Status value={a.data.status} />
            </div>
          ))}
          {!rows.length && (
            <Empty
              title="El día está listo para organizarse"
              text="Las citas de hoy aparecerán aquí con su profesional y estado de confirmación."
            />
          )}
        </section>
        <div className="stack">
          <section className="card">
            <div className="card-header">
              <div className="row center">
                <Icon name="spark" />
                <h2>Tu asistente</h2>
              </div>
            </div>
            <p className="small muted">Estos pacientes necesitan una próxima atención.</p>
            {pending.slice(0, 3).map((r) => (
              <div className="task-item" key={r.id}>
                <span className="task-symbol">
                  <Icon name="calendar" size={17} />
                </span>
                <div>
                  <h3>{name(r)}</h3>
                  <p>
                    {r.data.reason} · {dateLabel(r.data.dueDate)}
                  </p>
                  {can(me, 'schedule:write') && (
                    <Link
                      className="text-button"
                      to={`/agenda?nuevo=1&paciente=${r.patientId}&control=${r.id}`}
                    >
                      Agendar control <Icon name="chevron" size={13} />
                    </Link>
                  )}
                </div>
              </div>
            ))}
            {!pending.length && <p className="small muted">Sin controles pendientes por ahora.</p>}
            {can(me, 'schedule:read') && (
              <Link className="text-button" to="/asistente">
                Ver todos los pendientes <Icon name="chevron" size={14} />
              </Link>
            )}
          </section>
          {audit.data && (
            <section className="card">
              <div className="card-header">
                <h2>Ten presente</h2>
                <Icon name="bell" size={19} />
              </div>
              <div className="task-item">
                <span className="task-symbol">
                  <Icon name="shield" size={17} />
                </span>
                <div>
                  <h3>{audit.data.intact ? 'Auditoría íntegra' : 'Revisar auditoría'}</h3>
                  <p>
                    {audit.data.intact
                      ? 'Los registros conservan su cadena de integridad.'
                      : 'Se detectó una inconsistencia en los registros.'}
                  </p>
                  <Link className="text-button" to="/auditoria">
                    Revisar actividad
                  </Link>
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
