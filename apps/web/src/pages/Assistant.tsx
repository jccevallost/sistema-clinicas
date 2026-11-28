import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Field } from '@dental/ui';
import { api } from '../api';
import { can, useMe } from '../session';
import { addDays, dateLabel, localDay } from '../practice';
import { Icon } from '../components/Icon';
import { Empty, Feedback, Modal, useRecords, useSave } from '../components/PracticeUI';
import type { Patient } from './Patients';
export function Assistant() {
  const aiStatus = useQuery({
    queryKey: ['assistant-status'],
    queryFn: () => api<{ ready: boolean }>('/practice/assistant/status'),
  });
  const ai = useMutation({
    mutationFn: () => api<{ text: string }>('/practice/assistant/summary', { method: 'POST' }),
  });
  const { data: me } = useMe();
  const [show, setShow] = useState(false);
  const [filter, setFilter] = useState('all');
  const recalls = useRecords('RECALL');
  const appointments = useRecords('APPOINTMENT');
  const save = useSave('RECALL');
  const patients = useQuery({
    queryKey: ['patients', 'all'],
    queryFn: () => api<Patient[]>('/patients?limit=50'),
  });
  const today = localDay();
  const name = (id: string | null) => {
    const p = patients.data?.find((p) => p.id === id);
    return p ? `${p.firstName} ${p.lastName}` : 'Paciente asignado';
  };
  const pending = (recalls.data ?? []).filter((r) => r.data.status === 'PENDING');
  const overdue = pending.filter((r) => r.data.dueDate < today);
  const unconfirmed = (appointments.data ?? []).filter(
    (a) =>
      a.data.status === 'SCHEDULED' &&
      localDay(new Date(a.data.startsAt)) >= today &&
      localDay(new Date(a.data.startsAt)) <= addDays(today, 1),
  );
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <span className="eyebrow">NINGÚN SEGUIMIENTO EN EL OLVIDO</span>
          <h1>
            Asistente de la clínica <span className="badge accent">Beta</span>
          </h1>
          <p className="lead">Pendientes claros, contexto y una próxima acción.</p>
        </div>
        {can(me, 'schedule:write') && (
          <Button onClick={() => setShow(true)}>
            <Icon name="plus" size={18} />
            Programar control
          </Button>
        )}
      </div>
      <div className="card welcome-banner">
        <div>
          <span className="eyebrow">SEGUIMIENTO AUTOMÁTICO</span>
          <h2>Cuidar también es volver a contactar.</h2>
          <p>
            Al completar una cita con control indicado, el sistema crea el seguimiento. Revisa aquí
            qué pacientes necesitan una nueva atención.
          </p>
        </div>
        <div className="welcome-graphic">
          <Icon name="spark" size={63} />
        </div>
      </div>
      <div className="grid">
        {[
          [overdue.length, 'Controles vencidos'],
          [pending.length, 'Controles por agendar'],
          [unconfirmed.length, 'Citas próximas sin confirmar'],
        ].map(([n, t]) => (
          <div className="card stat-card" key={t}>
            <div>
              <div className="stat-label">{t}</div>
              <div className="stat">{n}</div>
            </div>
            <span className="stat-icon purple">
              <Icon name="spark" />
            </span>
          </div>
        ))}
      </div>
      <div className="note">
        <strong>Motor de reglas activo.</strong> Los pendientes se calculan a partir de los
        registros de la clínica.{' '}
        {aiStatus.data?.ready
          ? 'La IA puede resumir los indicadores al solicitarlo.'
          : 'La IA generativa está pendiente de configurar.'}{' '}
        Consulta el estado de los canales y las campañas en el{' '}
        <Link to="/contacto">Centro de contacto</Link>.
      </div>
      <section className="card assistant-card">
        <div className="card-header">
          <div>
            <h2>Resumen con IA</h2>
            <p>Prioriza el trabajo de recepción a partir de los indicadores de la clínica.</p>
          </div>
          <Button
            variant="secondary"
            disabled={!aiStatus.data?.ready || ai.isPending}
            onClick={() => ai.mutate()}
          >
            <Icon name="spark" size={17} />
            {ai.isPending ? 'Preparando resumen…' : 'Generar resumen'}
          </Button>
        </div>
        {ai.data ? (
          <p className="small" style={{ whiteSpace: 'pre-wrap' }}>
            {ai.data.text}
          </p>
        ) : (
          <p className="muted small">
            {aiStatus.data?.ready
              ? 'Disponible. Solo se envían contadores operativos, sin nombres ni información clínica.'
              : 'Pendiente de configurar proveedor, modelo y credenciales por el administrador.'}
          </p>
        )}
        <Feedback error={ai.error ?? aiStatus.error} />
      </section>
      <Feedback error={recalls.error ?? appointments.error ?? patients.error ?? save.error} />
      <div className="two-col">
        <section className="card">
          <div className="card-header">
            <div>
              <h2>Controles pendientes</h2>
              <p>Creados automáticamente o indicados por el equipo.</p>
            </div>
            <select
              aria-label="Filtrar controles"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="all">Todos</option>
              <option value="overdue">Vencidos</option>
            </select>
          </div>
          {pending
            .filter((r) => filter === 'all' || r.data.dueDate < today)
            .map((r) => (
              <div className="task-item" key={r.id}>
                <span className={`task-symbol ${r.data.dueDate < today ? 'warning' : ''}`}>
                  <Icon name="calendar" size={18} />
                </span>
                <div>
                  <div className="row between">
                    <h3>{name(r.patientId)}</h3>
                    <span className={`badge ${r.data.dueDate < today ? 'warning' : 'accent'}`}>
                      {r.data.dueDate < today ? 'Vencido' : 'Próximo'} · {dateLabel(r.data.dueDate)}
                    </span>
                  </div>
                  <p>{r.data.reason}</p>
                  <div className="row center">
                    {can(me, 'schedule:write') && (
                      <>
                        <Link
                          className="text-button"
                          to={`/agenda?nuevo=1&paciente=${r.patientId}&control=${r.id}`}
                        >
                          Agendar control <Icon name="chevron" size={14} />
                        </Link>
                        <button
                          className="text-button muted"
                          disabled={save.isPending}
                          onClick={() =>
                            save.mutate({ ...r, data: { ...r.data, status: 'DISMISSED' } })
                          }
                        >
                          Descartar control
                        </button>
                      </>
                    )}
                    <Link className="text-button" to={`/pacientes/${r.patientId}`}>
                      Ver ficha
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          {!pending.length && (
            <Empty
              title="Todo al día"
              text="Los próximos controles aparecerán aquí al completar una atención con seguimiento."
            />
          )}
        </section>
        <section className="card">
          <div className="card-header">
            <h2>Antes de mañana</h2>
            <Icon name="bell" />
          </div>
          {unconfirmed.map((a) => (
            <div className="task-item" key={a.id}>
              <span className="task-symbol warning">
                <Icon name="clock" size={17} />
              </span>
              <div>
                <h3>Confirmar con {name(a.patientId)}</h3>
                <p>
                  {a.data.reason} · {dateLabel(localDay(new Date(a.data.startsAt)))}
                </p>
                <Link className="text-button" to="/agenda">
                  Revisar agenda <Icon name="chevron" size={14} />
                </Link>
              </div>
            </div>
          ))}
          {!unconfirmed.length && (
            <Empty
              title="Sin confirmaciones pendientes"
              text="No hay citas por confirmar para hoy o mañana."
            />
          )}
          <p className="note warning">
            Recepción puede compartir el enlace privado desde Agenda para que el paciente confirme
            su asistencia.
          </p>
        </section>
      </div>
      {show && (
        <Modal title="Programar control" onClose={() => setShow(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              save.mutate(
                {
                  patientId: String(f.get('patient')),
                  data: {
                    reason: String(f.get('reason')),
                    dueDate: String(f.get('date')),
                    status: 'PENDING',
                  },
                },
                { onSuccess: () => setShow(false) },
              );
            }}
          >
            <Field label="Paciente">
              <select name="patient" required>
                <option value="">Seleccionar paciente</option>
                {patients.data?.map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.firstName} {p.lastName}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Motivo del control">
              <input name="reason" required />
            </Field>
            <Field label="Fecha indicada">
              <input name="date" type="date" defaultValue={addDays(today, 30)} required />
            </Field>
            <Feedback error={save.error} />
            <div className="form-footer">
              <Button disabled={save.isPending}>Guardar control</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
