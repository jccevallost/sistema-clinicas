'use client';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { Badge, Icon } from '@/components/ui';
import { type Appointment, dateLabel, doctorName, serviceName, useAppointments } from './store';
import { OperationDialog } from './operation-dialog';
import { clinicAddress } from './catalog';
export function MyAppointments() {
  const { appointments, events, patient, ready, error, refresh } = useAppointments();
  const [cancel, setCancel] = useState<Appointment | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const [tab, setTab] = useState('active');
  const [history, setHistory] = useState<string | null>(null);
  if (!ready)
    return (
      <p className="page-width loading-state" role="status">
        Cargando tus citas…
      </p>
    );
  if (!patient)
    return (
      <section className="page-width empty">
        <h1>Tu agenda en un solo lugar.</h1>
        <p>Inicia sesión para consultar tus citas.</p>
        <Link className="button primary" href="/ingresar">
          Iniciar sesión
        </Link>
      </section>
    );
  const visible = appointments.filter((a) =>
    tab === 'active' ? a.status !== 'cancelled' : a.status === 'cancelled',
  );
  return (
    <div className="page-width appointments-page">
      <div className="page-heading heading-row">
        <div>
          <span className="eyebrow">TU ESPACIO PERSONAL</span>
          <h1>
            Hola, {patient.name.split(' ')[0]}
            <span className="text-blue">.</span>
          </h1>
          <p>Aquí puedes consultar y organizar tus próximas visitas.</p>
        </div>
        <Link href="/agendar" className="button primary">
          <Icon name="plus" /> Nueva cita
        </Link>
      </div>
      {error && (
        <div className="error-note" role="alert">
          {error}
          <button className="button secondary" onClick={() => void refresh()}>
            Actualizar
          </button>
        </div>
      )}
      <div className="filter-tabs" role="group" aria-label="Filtrar mis citas">
        <button aria-pressed={tab === 'active'} onClick={() => setTab('active')}>
          Próximas citas <span>{appointments.filter((a) => a.status !== 'cancelled').length}</span>
        </button>
        <button aria-pressed={tab === 'cancelled'} onClick={() => setTab('cancelled')}>
          Canceladas
        </button>
      </div>
      <div className="appointments-list">
        {!visible.length ? (
          <div className="panel empty">
            <Icon name="calendar" size={36} />
            <h2>{tab === 'active' ? 'Tu agenda está libre.' : 'No tienes citas canceladas.'}</h2>
            <p>Las citas de esta sección aparecerán aquí.</p>
          </div>
        ) : (
          visible.map((a) => (
            <article key={a.id} className="panel appointment-card">
              <div className="appointment-date">
                <span>
                  {new Date(`${a.date}T12:00:00-05:00`)
                    .toLocaleString('es-EC', { month: 'short', timeZone: 'America/Guayaquil' })
                    .toUpperCase()}
                </span>
                <strong>{Number(a.date.slice(-2))}</strong>
                <small>{dateLabel(a.date, true).split(' ')[0]}</small>
              </div>
              <div className="appointment-body">
                <div className="appointment-title">
                  <h2>{serviceName(a.service)}</h2>
                  <Badge status={a.status} />
                </div>
                <p>{doctorName(a.doctor)}</p>
                <div className="appointment-meta">
                  <span>
                    <Icon name="clock" size={16} />
                    {dateLabel(a.date)} · {a.time}
                  </span>
                  <span>
                    <Icon name="pin" size={16} />
                    {clinicAddress}
                  </span>
                  <span>{a.id}</span>
                </div>
                {a.status === 'pending' && (
                  <p className="pending-explanation">
                    El horario está reservado. Recepción debe confirmar tu atención.
                  </p>
                )}
                <button
                  className="button history-button"
                  aria-expanded={history === a.id}
                  onClick={() => setHistory(history === a.id ? null : a.id)}
                >
                  Ver historial
                </button>
                {history === a.id && (
                  <ul className="history-list">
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
              </div>
              {a.status !== 'cancelled' && (
                <div className="appointment-actions">
                  <Link className="button secondary" href={`/agendar?reprogramar=${a.id}`}>
                    Cambiar horario
                  </Link>
                  <button
                    className="button text-danger"
                    onClick={(event) => {
                      trigger.current = event.currentTarget;
                      setCancel(a);
                    }}
                  >
                    Cancelar cita
                  </button>
                </div>
              )}
            </article>
          ))
        )}
      </div>
      {cancel && (
        <OperationDialog
          appointment={cancel}
          mode="cancel"
          returnFocus={trigger.current}
          onClose={() => setCancel(null)}
        />
      )}
    </div>
  );
}
