import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useSearchParams, Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Button, Field, Skeleton } from '@dental/ui';
import { siteInstant, type PracticeRecord } from '@dental/shared';
import { api } from '../api';
import { can, useMe } from '../session';
import { addDays, dateLabel, localDay, timeLabel } from '../practice';
import { AppointmentLink, SmartTimes } from '../components/AppointmentLinks';
import './contact.css';
import { Icon } from '../components/Icon';
import {
  Empty,
  Feedback,
  Modal,
  Status,
  STATUS,
  useRecords,
  useResources,
  useSave,
} from '../components/PracticeUI';
import type { Patient } from './Patients';

export function AppointmentForm({
  onClose,
  patientId = '',
  recallId,
  appointment,
}: {
  onClose: () => void;
  patientId?: string;
  recallId?: string;
  appointment?: PracticeRecord<'APPOINTMENT'>;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const { data: me } = useMe();
  const activeZone = me?.branches.sites.find((s) => s.id === me.branches.scope)?.timezone;
  const resources = useResources();
  const zone = (id?: string) => resources.data?.chairs.find((c) => c.id === id)?.site.timezone;
  const patients = useQuery({
    queryKey: ['patients', 'all'],
    queryFn: () => api<Patient[]>('/patients?limit=50'),
  });
  const save = useSave('APPOINTMENT');
  const recalls = useRecords('RECALL');
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await save.mutateAsync({
        recallId,
        id: appointment?.id,
        version: appointment?.version,
        patientId: appointment?.patientId ?? String(f.get('patient')),
        memberId: appointment?.memberId ?? String(f.get('doctor')),
        data: {
          startsAt: siteInstant(
            String(f.get('day')),
            String(f.get('time')),
            zone(String(f.get('chair'))),
          ),
          minutes: Number(f.get('minutes')),
          chairId: String(f.get('chair')),
          reason: String(f.get('reason')),
          status: appointment?.data.status ?? 'SCHEDULED',
          recallDays: Number(f.get('recallDays')),
          notes: String(f.get('notes') ?? ''),
        },
      });
      onClose();
    } catch {
      /* mutation feedback */
    }
  }
  return (
    <Modal title={appointment ? 'Reprogramar cita' : 'Nueva cita'} onClose={onClose}>
      <form ref={formRef} onSubmit={(e) => void submit(e)}>
        {appointment && (
          <SmartTimes
            appointment={appointment}
            onChoose={(s) => {
              const form = formRef.current;
              if (!form) return;
              for (const [name, value] of Object.entries({
                day: localDay(new Date(s.startsAt), s.timezone),
                time: timeLabel(s.startsAt, s.timezone),
                chair: s.chairId,
                minutes: String(appointment.data.minutes),
              })) {
                const field = form.elements.namedItem(name) as HTMLInputElement;
                field.value = value;
              }
            }}
          />
        )}
        <div className="form-grid">
          <Field label="Paciente">
            <select
              name="patient"
              defaultValue={appointment?.patientId ?? patientId}
              required
              disabled={!!appointment}
            >
              <option value="">Seleccionar paciente</option>
              {patients.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.firstName} {p.lastName}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Profesional">
            <select
              name="doctor"
              defaultValue={appointment?.memberId ?? ''}
              required
              disabled={!!appointment}
            >
              <option value="">Seleccionar profesional</option>
              {resources.data?.doctors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.user.fullName}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Fecha">
            <input
              name="day"
              type="date"
              min={localDay(new Date(), activeZone)}
              defaultValue={
                appointment
                  ? localDay(new Date(appointment.data.startsAt), zone(appointment.data.chairId))
                  : localDay(new Date(), activeZone)
              }
              required
            />
          </Field>
          <Field label="Hora">
            <input
              name="time"
              type="time"
              defaultValue={
                appointment
                  ? timeLabel(appointment.data.startsAt, zone(appointment.data.chairId))
                  : '09:00'
              }
              required
            />
          </Field>
          <Field label="Duración">
            <select name="minutes" defaultValue={appointment?.data.minutes ?? 30}>
              {[15, 30, 45, 60, 90, 120].map((n) => (
                <option key={n} value={n}>
                  {n} minutos
                </option>
              ))}
            </select>
          </Field>
          <Field label="Sillón y sede">
            <select name="chair" defaultValue={appointment?.data.chairId ?? ''} required>
              <option value="">Seleccionar sillón</option>
              {resources.data?.chairs.map((c) => (
                <option value={c.id} key={c.id}>
                  {c.name} · {c.site.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="span-2">
            <Field label="Motivo de atención">
              <input
                name="reason"
                defaultValue={
                  appointment?.data.reason ??
                  recalls.data?.find((r) => r.id === recallId)?.data.reason
                }
                placeholder="Ej. Evaluación y plan de tratamiento"
                required
                maxLength={1000}
              />
            </Field>
          </div>
          <Field label="Control después de la atención">
            <select name="recallDays" defaultValue={appointment?.data.recallDays ?? 0}>
              <option value="0">Sin control automático</option>
              <option value="7">A los 7 días</option>
              <option value="30">A los 30 días</option>
              <option value="90">A los 3 meses</option>
              <option value="180">A los 6 meses</option>
            </select>
          </Field>
          <Field label="Nota de recepción">
            <input
              name="notes"
              defaultValue={appointment?.data.notes}
              placeholder="Indicación para la atención"
            />
          </Field>
        </div>
        <p className="note">
          <Icon name="spark" size={15} /> Al completar la atención, se creará el control pendiente
          según el intervalo elegido por el profesional.
        </p>
        <Feedback error={save.error ?? resources.error ?? patients.error} />
        <div className="form-footer">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={save.isPending}>
            {appointment ? 'Guardar nueva fecha' : 'Agendar cita'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function Agenda() {
  const { data: me } = useMe();
  const [params, setParams] = useSearchParams();
  const activeZone = me?.branches.sites.find((s) => s.id === me.branches.scope)?.timezone;
  const [selectedDay, setDay] = useState('');
  const day = selectedDay || params.get('day') || localDay(new Date(), activeZone);
  const [doctor, setDoctor] = useState('all');
  const [view, setView] = useState<'calendar' | 'list'>('calendar');
  const [show, setShow] = useState(params.has('nuevo'));
  const [selected, setSelected] = useState<PracticeRecord<'APPOINTMENT'> | null>(null);
  const [reschedule, setReschedule] = useState<PracticeRecord<'APPOINTMENT'> | null>(null);
  const appointments = useRecords('APPOINTMENT');
  const resources = useResources();
  const zone = (id?: string) => resources.data?.chairs.find((c) => c.id === id)?.site.timezone;
  const patients = useQuery({
    queryKey: ['patients', 'all'],
    queryFn: () => api<Patient[]>('/patients?limit=50'),
  });
  const linkedAppointment = params.get('cita');
  useEffect(() => {
    if (!linkedAppointment) return;
    const found = appointments.data?.find((row) => row.id === linkedAppointment);
    if (found) {
      setSelected(found);
      setDay('');
      setParams(
        { day: params.get('day') ?? localDay(new Date(found.data.startsAt), activeZone) },
        { replace: true },
      );
    }
  }, [activeZone, appointments.data, linkedAppointment, params, setParams]);
  const save = useSave('APPOINTMENT');
  const doctors = resources.data?.doctors.filter((d) => doctor === 'all' || d.id === doctor) ?? [];
  const rows = (appointments.data ?? [])
    .filter(
      (a) =>
        localDay(new Date(a.data.startsAt), zone(a.data.chairId)) === day &&
        (doctor === 'all' || a.memberId === doctor),
    )
    .sort((a, b) => a.data.startsAt.localeCompare(b.data.startsAt));
  const patientName = (id: string | null) => {
    const p = patients.data?.find((p) => p.id === id);
    return p ? `${p.firstName} ${p.lastName}` : 'Paciente asignado';
  };
  const close = () => {
    setShow(false);
    setParams({});
  };
  async function change(status: PracticeRecord<'APPOINTMENT'>['data']['status']) {
    if (!selected) return;
    try {
      await save.mutateAsync({ ...selected, data: { ...selected.data, status } });
      setSelected(null);
    } catch {
      /* feedback */
    }
  }
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <span className="eyebrow">ORGANIZA CADA ATENCIÓN</span>
          <h1>Agenda</h1>
          <p className="lead">Una vista clara del día, el equipo y cada paciente.</p>
        </div>
        {can(me, 'schedule:write') && (
          <Button onClick={() => setShow(true)}>
            <Icon name="plus" size={18} />
            Nueva cita
          </Button>
        )}
      </div>
      <div className="card table-card">
        <div className="table-toolbar">
          <div className="row center">
            <button
              className="icon-button"
              aria-label="Día anterior"
              onClick={() => setDay(addDays(day, -1))}
            >
              <Icon name="chevron" style={{ transform: 'rotate(180deg)' }} />
            </button>
            <strong>{dateLabel(day)}</strong>
            <button
              className="icon-button"
              aria-label="Día siguiente"
              onClick={() => setDay(addDays(day, 1))}
            >
              <Icon name="chevron" />
            </button>
            <Button variant="secondary" onClick={() => setDay(localDay(new Date(), activeZone))}>
              Hoy
            </Button>
            <input
              aria-label="Fecha de agenda"
              type="date"
              value={day}
              onChange={(e) => setDay(e.target.value)}
            />
          </div>
          <div className="row center">
            <select
              aria-label="Filtrar profesional"
              value={doctor}
              onChange={(e) => setDoctor(e.target.value)}
            >
              <option value="all">Todos los profesionales</option>
              {resources.data?.doctors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.user.fullName}
                </option>
              ))}
            </select>
            <Button
              variant="secondary"
              onClick={() => setView(view === 'calendar' ? 'list' : 'calendar')}
            >
              {view === 'calendar' ? 'Ver lista' : 'Ver calendario'}
            </Button>
          </div>
        </div>
        <Feedback error={appointments.error ?? resources.error ?? patients.error} />
        {appointments.isLoading ? (
          <Skeleton label="Cargando agenda" />
        ) : !rows.length && !appointments.error ? (
          <Empty
            title="Aún no hay citas en esta fecha"
            text="Cambia la fecha o agenda una atención."
            action={
              can(me, 'schedule:write') ? (
                <Button type="button" onClick={() => setShow(true)}>
                  Crear cita
                </Button>
              ) : undefined
            }
          />
        ) : view === 'calendar' && doctors.length > 0 ? (
          <div className="table-wrap">
            <div className="schedule-grid" style={{ '--doctors': doctors.length } as CSSProperties}>
              <div className="schedule-col-head">Hora</div>
              {doctors.map((d, i) => (
                <div className="schedule-col-head" key={d.id}>
                  <div className="patient-cell">
                    <span className={`avatar ${i % 2 ? 'lilac' : ''}`}>
                      {d.user.fullName
                        .split(' ')
                        .filter((s) => !s.includes('.'))
                        .map((s) => s[0])
                        .slice(0, 2)
                        .join('')}
                    </span>
                    <div>
                      <strong>{d.user.fullName}</strong>
                      <div className="muted tiny">{d.specialty ?? 'Odontología general'}</div>
                    </div>
                  </div>
                </div>
              ))}
              <div>
                {Array.from({ length: 11 }, (_, i) => (
                  <div className="schedule-hour" key={i}>
                    {String(i + 8).padStart(2, '0')}:00
                  </div>
                ))}
              </div>
              {doctors.map((d, i) => (
                <div className="schedule-lane" key={d.id}>
                  {rows
                    .filter((a) => a.memberId === d.id)
                    .map((a) => {
                      const time = timeLabel(a.data.startsAt, zone(a.data.chairId))
                        .split(':')
                        .map(Number);
                      const top = ((time[0] ?? 0) - 8) * 90 + (time[1] ?? 0) * 1.5;
                      if (top < 0 || top >= 990) return null;
                      return (
                        <button
                          className={`schedule-event ${i % 2 ? 'purple' : ''} ${a.data.status === 'CANCELLED' ? 'cancelled' : ''}`}
                          data-compact={a.data.minutes < 30 ? 'true' : undefined}
                          aria-label={
                            patientName(a.patientId) +
                            ' · ' +
                            timeLabel(a.data.startsAt, zone(a.data.chairId)) +
                            ' · ' +
                            a.data.reason
                          }
                          style={{ top, height: Math.min(a.data.minutes * 1.5 - 3, 990 - top) }}
                          key={a.id}
                          onClick={() => {
                            save.reset();
                            setSelected(a);
                          }}
                        >
                          <strong>{patientName(a.patientId)}</strong>
                          <small>
                            {timeLabel(a.data.startsAt, zone(a.data.chairId))} · {a.data.reason}
                          </small>
                          {a.data.minutes >= 45 && <small>{STATUS[a.data.status]}</small>}
                        </button>
                      );
                    })}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div style={{ padding: '0 24px' }}>
            {rows.map((a) => (
              <div className="appointment-row" key={a.id}>
                <span className="appointment-time">
                  {timeLabel(a.data.startsAt, zone(a.data.chairId))}
                </span>
                <span className="time-track" />
                <div className="details">
                  <strong>{patientName(a.patientId)}</strong>
                  <small>
                    {a.data.reason} ·{' '}
                    {resources.data?.doctors.find((d) => d.id === a.memberId)?.user.fullName}
                  </small>
                </div>
                <Status value={a.data.status} />
                <button
                  className="icon-button"
                  aria-label={`Abrir cita de ${patientName(a.patientId)}`}
                  onClick={() => {
                    save.reset();
                    setSelected(a);
                  }}
                >
                  <Icon name="chevron" />
                </button>
              </div>
            ))}
            {!rows.length && (
              <Empty
                title="Un día por organizar"
                text="Agenda la primera atención de esta fecha. Los controles aparecerán también en el asistente."
              />
            )}
          </div>
        )}
        <div style={{ padding: '15px 24px' }} className="muted tiny">
          {rows.length} citas · Vista de 08:00 a 19:00. Las citas fuera de ese horario se muestran
          en la lista.
        </div>
      </div>
      <p className="note warning">
        <Icon name="info" size={16} /> Comparte el enlace privado desde una cita futura para que el
        paciente confirme o elija otro horario.{' '}
        <Link to="/contacto">Configurar disponibilidad online</Link>
      </p>
      {show && (
        <AppointmentForm
          patientId={params.get('paciente') ?? ''}
          recallId={params.get('control') ?? undefined}
          onClose={close}
        />
      )}
      {reschedule && (
        <AppointmentForm appointment={reschedule} onClose={() => setReschedule(null)} />
      )}
      {selected && (
        <Modal title="Detalle de la cita" onClose={() => setSelected(null)}>
          <div className="stack">
            <div>
              <h3>{patientName(selected.patientId)}</h3>
              <p className="muted">{selected.data.reason}</p>
              <Status value={selected.data.status} />
            </div>
            <dl className="kv">
              <dt>Fecha y hora</dt>
              <dd>
                {dateLabel(localDay(new Date(selected.data.startsAt), zone(selected.data.chairId)))}{' '}
                · {timeLabel(selected.data.startsAt, zone(selected.data.chairId))}
              </dd>
              <dt>Duración</dt>
              <dd>{selected.data.minutes} minutos</dd>
              <dt>Profesional</dt>
              <dd>
                {resources.data?.doctors.find((d) => d.id === selected.memberId)?.user.fullName}
              </dd>
              <dt>Control automático</dt>
              <dd>
                {selected.data.recallDays
                  ? `${selected.data.recallDays} días después`
                  : 'No configurado'}
              </dd>
              <dt>Nota</dt>
              <dd>{selected.data.notes || 'Sin nota'}</dd>
            </dl>
            <Link to={`/pacientes/${selected.patientId}`}>Abrir ficha del paciente</Link>
            {can(me, 'schedule:write') &&
              ['SCHEDULED', 'CONFIRMED'].includes(selected.data.status) &&
              Date.parse(selected.data.startsAt) > Date.now() && (
                <AppointmentLink id={selected.id} />
              )}
            <Feedback error={save.error} />
            {can(me, 'schedule:write') && (
              <div className="page-actions">
                {selected.data.status === 'SCHEDULED' && (
                  <Button disabled={save.isPending} onClick={() => void change('CONFIRMED')}>
                    Confirmar cita
                  </Button>
                )}
                {['SCHEDULED', 'CONFIRMED'].includes(selected.data.status) && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setReschedule(selected);
                      setSelected(null);
                    }}
                  >
                    Reprogramar
                  </Button>
                )}
                {['SCHEDULED', 'CONFIRMED'].includes(selected.data.status) && (
                  <Button disabled={save.isPending} onClick={() => void change('CHECKED_IN')}>
                    Registrar llegada
                  </Button>
                )}
                {selected.data.status === 'CHECKED_IN' && (
                  <Button disabled={save.isPending} onClick={() => void change('IN_CHAIR')}>
                    Pasar a sillón
                  </Button>
                )}
                {selected.data.status === 'IN_CHAIR' && (
                  <Button disabled={save.isPending} onClick={() => void change('COMPLETED')}>
                    Completar atención
                  </Button>
                )}
                {['SCHEDULED', 'CONFIRMED'].includes(selected.data.status) && (
                  <Button
                    variant="secondary"
                    disabled={save.isPending}
                    onClick={() => void change('NO_SHOW')}
                  >
                    No asistió
                  </Button>
                )}
                {['SCHEDULED', 'CONFIRMED', 'CHECKED_IN'].includes(selected.data.status) && (
                  <Button
                    variant="secondary"
                    disabled={save.isPending}
                    onClick={() => {
                      if (window.confirm('¿Cancelar esta cita y liberar el horario?'))
                        void change('CANCELLED');
                    }}
                  >
                    Cancelar cita
                  </Button>
                )}
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
