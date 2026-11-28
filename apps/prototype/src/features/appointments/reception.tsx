'use client';
import { useRef, useState } from 'react';
import { Badge, Icon } from '@/components/ui';
import {
  type Appointment,
  doctors,
  dateLabel,
  doctorName,
  serviceName,
  useAppointments,
} from './store';
import { OperationDialog } from './operation-dialog';
import { clinicName } from './catalog';
export function Reception() {
  const { appointments, events, tasks, ready, error, refresh, update } = useAppointments();
  const [view, setView] = useState('pending');
  const [doctor, setDoctor] = useState('all');
  const [query, setQuery] = useState('');
  const [operation, setOperation] = useState<{
    appointment: Appointment;
    mode: 'cancel' | 'move';
  } | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState('');
  const [history, setHistory] = useState<string | null>(null);
  if (!ready)
    return (
      <p className="page-width loading-state" role="status">
        Cargando agenda de recepción…
      </p>
    );
  const pending = appointments.filter((a) => a.status === 'pending'),
    confirmed = appointments.filter((a) => a.status === 'confirmed'),
    cancelled = appointments.filter((a) => a.status === 'cancelled');
  const visible = appointments.filter(
    (a) =>
      (view === 'all' || a.status === view) &&
      (doctor === 'all' || a.doctor === doctor) &&
      (!query ||
        `${a.name} ${a.id}`.toLocaleLowerCase('es').includes(query.toLocaleLowerCase('es'))),
  );
  async function confirm(a: Appointment) {
    if (busy) return;
    setBusy(a.id);
    setFailure('');
    try {
      const result = await update(a, 'confirmed');
      if (result.ok) setNotice(`Cita ${a.id} de ${a.name} confirmada.`);
      else setFailure(result.message);
    } finally {
      setBusy('');
    }
  }
  return (
    <div className="reception-layout page-width">
      <aside className="admin-sidebar" aria-label="Herramientas de recepción">
        <span className="eyebrow">PANEL ADMINISTRATIVO</span>
        <div className="sidebar-current">
          <Icon name="grid" /> Agenda y solicitudes
        </div>
        <div className="sidebar-note">
          <Icon name="shield" />
          <strong>Tareas pendientes</strong>
          <p>{pending.length} solicitudes requieren revisión.</p>
          <p>
            {tasks.filter((t) => t.status === 'pending').length} solicitudes de personal pendientes.
          </p>
        </div>
        <button className="button secondary" onClick={() => void refresh()}>
          Actualizar agenda
        </button>
      </aside>
      <section className="admin-main">
        <div className="page-heading heading-row">
          <div>
            <span className="eyebrow">{clinicName.toUpperCase()}</span>
            <h1>Agenda de recepción</h1>
            <p>Revisa solicitudes, organiza visitas y consulta cada cambio.</p>
          </div>
          <span className="admin-date">
            <Icon name="calendar" /> Hora de Ecuador
          </span>
        </div>
        <div className="metrics">
          {[
            ['pending', 'Por confirmar', pending.length, 'Solicitudes que requieren revisión'],
            ['confirmed', 'Confirmadas', confirmed.length, 'Visitas listas para su atención'],
            ['cancelled', 'Canceladas', cancelled.length, 'Horarios liberados'],
          ].map(([status, label, count, help]) => (
            <button
              key={status}
              className={`metric ${view === status ? 'active' : ''}`}
              aria-pressed={view === status}
              onClick={() => setView(String(status))}
            >
              <span>
                <Icon name={status === 'pending' ? 'clock' : 'calendar'} />
                {label}
              </span>
              <strong>{String(count).padStart(2, '0')}</strong>
              <small>{help}</small>
            </button>
          ))}
        </div>
        {(error || failure) && (
          <div className="error-note" role="alert">
            {failure || error}
          </div>
        )}
        {notice && (
          <p className="success-note" role="status">
            {notice}
          </p>
        )}
        <div className="panel agenda-panel">
          <div className="agenda-heading">
            <div>
              <h2>
                {view === 'pending'
                  ? 'Solicitudes por confirmar'
                  : view === 'confirmed'
                    ? 'Citas confirmadas'
                    : view === 'cancelled'
                      ? 'Citas canceladas'
                      : 'Todas las citas'}
              </h2>
              <p>Agenda · {visible.length} resultados</p>
            </div>
            <button
              className="button secondary"
              onClick={() => {
                setView('all');
                setDoctor('all');
                setQuery('');
              }}
            >
              Ver todas
            </button>
          </div>
          <div className="agenda-filters">
            <label>
              Buscar paciente o solicitud
              <input
                type="search"
                placeholder="Nombre o CT-1001"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <label>
              Profesional
              <select value={doctor} onChange={(e) => setDoctor(e.target.value)}>
                <option value="all">Todos los profesionales</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="reception-rows">
            {!visible.length ? (
              <div className="empty">
                <Icon name="check" size={32} />
                <h3>No hay solicitudes para estos filtros.</h3>
                <p>Consulta todas las citas o actualiza la agenda.</p>
              </div>
            ) : (
              visible.map((a) => (
                <article className="reception-row" key={a.id}>
                  <div className="row-time">
                    <strong>{a.time}</strong>
                    <small>{dateLabel(a.date, true)}</small>
                  </div>
                  <div className="row-patient">
                    <h3>{a.name}</h3>
                    <span>{serviceName(a.service)}</span>
                    <small>
                      {a.id} · {a.channel}
                    </small>
                    <button
                      className="button history-button"
                      aria-label={`Historial de ${a.id}`}
                      aria-expanded={history === a.id}
                      onClick={() => setHistory(history === a.id ? null : a.id)}
                    >
                      Historial
                    </button>
                  </div>
                  <div className="row-doctor">
                    <span>{doctorName(a.doctor)}</span>
                    <Badge status={a.status} />
                  </div>
                  <div className="row-actions">
                    {a.status === 'pending' && (
                      <button
                        disabled={!!busy}
                        className="button primary compact"
                        aria-label={`Confirmar cita ${a.id} de ${a.name}`}
                        onClick={() => void confirm(a)}
                      >
                        {busy === a.id ? 'Guardando…' : 'Confirmar'}
                      </button>
                    )}
                    {a.status !== 'cancelled' && (
                      <>
                        <button
                          className="button secondary compact"
                          aria-label={`Mover cita ${a.id}`}
                          onClick={(event) => {
                            trigger.current = event.currentTarget;
                            setOperation({ appointment: a, mode: 'move' });
                          }}
                        >
                          Mover
                        </button>
                        <button
                          className="button text-danger compact"
                          aria-label={`Cancelar cita ${a.id} de ${a.name}`}
                          onClick={(event) => {
                            trigger.current = event.currentTarget;
                            setOperation({ appointment: a, mode: 'cancel' });
                          }}
                        >
                          Cancelar
                        </button>
                      </>
                    )}
                  </div>
                  {history === a.id && (
                    <ul className="history-list row-history">
                      {events
                        .filter((e) => e.appointment === a.id)
                        .map((e) => (
                          <li key={e.id}>
                            <strong>
                              {new Date(e.at).toLocaleString('es-EC', {
                                timeZone: 'America/Guayaquil',
                              })}{' '}
                              · {e.actor}
                            </strong>
                            <p>{e.text}</p>
                          </li>
                        ))}
                    </ul>
                  )}
                </article>
              ))
            )}
          </div>
        </div>
        <section className="staff-tasks panel">
          <h2>Solicitudes del personal</h2>
          <p>Permisos recibidos que requieren coordinación de agenda.</p>
          {tasks.map((task) => (
            <article key={task.id}>
              <span className="badge pending">
                {task.status === 'pending' ? 'Requiere revisión' : 'Revisada'}
              </span>
              <h3>{doctorName(task.doctor)} · Vacaciones</h3>
              <p>
                {dateLabel(task.starts_on)} al {dateLabel(task.ends_on)}
              </p>
              <p>{task.reason}</p>
              <small>
                La solicitud no bloquea horarios ni cancela citas. Coordina la cobertura antes de
                aprobarla.
              </small>
            </article>
          ))}
        </section>
        <section className="activity">
          <div className="section-heading">
            <Icon name="clock" />
            <h2>Registro de actividad</h2>
          </div>
          <ul>
            {events.slice(0, 14).map((e) => (
              <li key={e.id}>
                <span className="dot" />
                <span>
                  <strong>{e.appointment}</strong> · {e.actor}
                  <small className="event-date">
                    {new Date(e.at).toLocaleString('es-EC', { timeZone: 'America/Guayaquil' })}
                  </small>
                  {e.text}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </section>
      {operation && (
        <OperationDialog
          {...operation}
          returnFocus={trigger.current}
          onClose={() => setOperation(null)}
        />
      )}
    </div>
  );
}
