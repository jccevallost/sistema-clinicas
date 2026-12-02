import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useSearchParams, Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Button, Field, Skeleton } from '@dental/ui';
import { type PracticeRecord } from '@dental/shared';
import { selfScheduling } from '@dental/domain';
import { CalendarPicker } from '../components/CalendarPicker';
import './agenda-picker.css';
import { api } from '../api';
import { can, useMe } from '../session';
import { addDays, dateLabel, localDay, timeLabel } from '../practice';
import { AppointmentLink } from '../components/AppointmentLinks';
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

const times = Array.from(
  { length: 44 },
  (_, index) =>
    String(8 + Math.floor(index / 4)).padStart(2, '0') +
    ':' +
    String((index % 4) * 15).padStart(2, '0'),
);
const reasons = [
  'Evaluación odontológica',
  'Control',
  'Limpieza y flúor',
  'Control de ortodoncia',
  'Restauración',
  'Endodoncia',
  'Urgencia',
  'Rehabilitación',
];

export function AppointmentForm({
  onClose,
  patientId = '',
  recallId,
  appointment,
  initialDay,
  initialDoctor = '',
  initialTime = '',
}: {
  onClose: (savedDay?: string) => void;
  patientId?: string;
  recallId?: string;
  appointment?: PracticeRecord<'APPOINTMENT'>;
  initialDay?: string;
  initialDoctor?: string;
  initialTime?: string;
}) {
  const { data: me } = useMe();
  const resources = useResources();
  const scoped = !!me && selfScheduling(me.role, me.grants['schedule:write']);
  const patients = useQuery({
    queryKey: ['patients', 'all'],
    queryFn: () => api<Patient[]>('/patients?limit=50'),
  });
  const save = useSave('APPOINTMENT');
  const recalls = useRecords('RECALL', undefined, !!recallId);
  const [selectedDoctor, setDoctor] = useState(appointment?.memberId ?? initialDoctor);
  const [selectedChair, setChair] = useState(appointment?.data.chairId ?? '');
  const chair =
    resources.data?.chairs.find((chair) => chair.id === selectedChair) ?? resources.data?.chairs[0];
  const doctor = scoped ? me.membershipId : selectedDoctor;
  const zone =
    chair?.site.timezone ??
    me?.branches.sites.find((site) => site.id === me.branches.scope)?.timezone;
  const today = localDay(new Date(), zone);
  const [chosenDay, setDay] = useState(initialDay ?? '');
  const day = chosenDay >= today ? chosenDay : today;
  const [minutes, setMinutes] = useState(appointment?.data.minutes ?? 30);
  const [selection, setSelection] = useState('');
  const [reason, setReason] = useState(appointment?.data.reason ?? '');
  const recall = recalls.data?.find((item) => item.id === recallId);
  const slots = useQuery({
    queryKey: ['internal-availability', doctor, chair?.id, day, minutes, appointment?.id],
    enabled: !!doctor && !!chair,
    queryFn: ({ signal }) => {
      const filters = new URLSearchParams({
        memberId: doctor,
        chairId: chair!.id,
        day,
        minutes: String(minutes),
      });
      if (appointment) filters.set('excludeId', appointment.id);
      return api<{ startsAt: string; timezone: string }[]>(
        '/booking/internal-availability?' + filters,
        { signal },
      );
    },
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const startsByTime = new Map(
    (slots.data ?? []).map((slot) => [timeLabel(slot.startsAt, slot.timezone), slot.startsAt]),
  );
  const preset = !selection && initialTime ? startsByTime.get(initialTime) : undefined;
  if (preset) setSelection(preset);
  const chosen = slots.data?.find((slot) => slot.startsAt === selection);
  const days = [...new Set([...times, ...startsByTime.keys()])].sort();
  const reasonChoices = [
    ...new Set(
      [appointment?.data.reason, recall?.data.reason, ...reasons].filter(
        (item): item is string => !!item,
      ),
    ),
  ];
  const pinnedPatient = appointment?.patientId ?? patientId;
  const pinnedName = patients.data?.find((patient) => patient.id === pinnedPatient);
  const doctorName = resources.data?.doctors.find((item) => item.id === doctor)?.user.fullName;
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!chosen || !doctor || !chair) return;
    const fields = new FormData(event.currentTarget);
    try {
      const row = await save.mutateAsync({
        id: appointment?.id,
        version: appointment?.version,
        recallId,
        memberId: doctor,
        patientId: pinnedPatient || String(fields.get('patient')),
        data: {
          startsAt: chosen.startsAt,
          chairId: chair.id,
          minutes,
          reason: reason || recall?.data.reason || 'Evaluación odontológica',
          status: appointment?.data.status ?? 'SCHEDULED',
          recallDays: Number(fields.get('recallDays')),
          notes: String(fields.get('notes') ?? ''),
        },
      });
      onClose(localDay(new Date(row.data.startsAt), zone));
    } catch {
      await slots.refetch();
    }
  }
  return (
    <Modal title={appointment ? 'Reprogramar cita' : 'Nueva cita'} onClose={() => onClose()} wide>
      <form className="appointment-picker" onSubmit={(event) => void submit(event)}>
        <div className="appointment-fields form-grid">
          <Field label="Paciente">
            <select name="patient" defaultValue={pinnedPatient} required disabled={!!pinnedPatient}>
              {pinnedPatient ? (
                <option value={pinnedPatient}>
                  {pinnedName
                    ? pinnedName.firstName + ' ' + pinnedName.lastName
                    : 'Paciente de la ficha'}
                </option>
              ) : (
                <>
                  <option value="">Seleccionar paciente</option>
                  {patients.data?.map((patient) => (
                    <option key={patient.id} value={patient.id}>
                      {patient.firstName} {patient.lastName}
                    </option>
                  ))}
                </>
              )}
            </select>
          </Field>
          <Field label="Profesional">
            {scoped || appointment ? (
              <select disabled value={doctor}>
                <option value={doctor}>
                  {scoped ? me.user.fullName : (doctorName ?? 'Profesional asignado')}
                </option>
              </select>
            ) : (
              <select
                value={doctor}
                onChange={(event) => {
                  setDoctor(event.target.value);
                  setSelection('');
                }}
                required
              >
                <option value="">Seleccionar profesional</option>
                {resources.data?.doctors.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.user.fullName}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Sillón y sede">
            <select
              value={chair?.id ?? ''}
              required
              onChange={(event) => {
                setChair(event.target.value);
                setSelection('');
              }}
            >
              <option value="">Seleccionar sillón</option>
              {resources.data?.chairs.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.name} · {item.site.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="field">
            <span>Duración</span>
            <div className="chip-row" role="group" aria-label="Duración">
              {[...new Set([15, 30, 45, 60, 90, 120, minutes])]
                .sort((x, y) => x - y)
                .map((length) => (
                  <button
                    type="button"
                    key={length}
                    className="chip"
                    aria-pressed={minutes === length}
                    onClick={() => {
                      setMinutes(length);
                      setSelection('');
                    }}
                  >
                    {length} min
                  </button>
                ))}
            </div>
          </div>
          <Field label="Motivo de atención">
            <select
              value={reason || recall?.data.reason || reasons[0]}
              onChange={(event) => setReason(event.target.value)}
            >
              {reasonChoices.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </Field>
          <Field label="Control después de la atención">
            <select name="recallDays" defaultValue={appointment?.data.recallDays ?? 0}>
              <option value="0">Sin control automático</option>
              <option value="7">A los 7 días</option>
              <option value="30">A los 30 días</option>
              <option value="90">A los 3 meses</option>
              <option value="180">A los 6 meses</option>
            </select>
          </Field>
        </div>
        <div className="appointment-availability">
          <div>
            <h3>Fecha</h3>
            <CalendarPicker
              value={day}
              min={today}
              max={addDays(today, 90)}
              onChange={(next) => {
                setDay(next);
                setSelection('');
              }}
            />
          </div>
          <section aria-label="Horarios de la cita">
            <h3>Hora · {dateLabel(day)}</h3>
            {!doctor || !chair ? (
              <p className="muted">Selecciona el profesional y el sillón para ver los horarios.</p>
            ) : slots.isLoading ? (
              <Skeleton label="Buscando horarios" rows={3} />
            ) : (
              !slots.isError && (
                <>
                  <div className="availability-legend">
                    <span>
                      <i />
                      Disponible
                    </span>
                    <span>
                      <i />
                      No disponible
                    </span>
                  </div>
                  <div className="time-grid">
                    {days.map((time) => {
                      const start = startsByTime.get(time);
                      return (
                        <button
                          type="button"
                          key={time}
                          disabled={!start}
                          aria-pressed={!!start && selection === start}
                          aria-label={time + ' ' + (start ? 'disponible' : 'no disponible')}
                          onClick={() => setSelection(start!)}
                        >
                          {time}
                        </button>
                      );
                    })}
                  </div>
                  {!startsByTime.size && (
                    <p className="muted">
                      No hay horarios libres. Prueba otra fecha, duración o sillón.
                    </p>
                  )}
                </>
              )
            )}
            <Feedback error={slots.error} />
          </section>
        </div>
        <details className="appointment-extra">
          <summary>Agregar nota de recepción</summary>
          <Field label="Nota de recepción">
            <textarea name="notes" defaultValue={appointment?.data.notes} maxLength={1000} />
          </Field>
        </details>
        <Feedback error={save.error ?? resources.error ?? patients.error} />
        <div className="form-footer">
          <span className="muted">
            {chosen
              ? dateLabel(day) + ' · ' + timeLabel(chosen.startsAt, chosen.timezone)
              : 'Selecciona una hora disponible'}
          </span>
          <Button type="button" variant="secondary" onClick={() => onClose()}>
            Cancelar
          </Button>
          <Button busy={save.isPending} disabled={!chosen}>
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
  const dateDropdown = useRef<HTMLDetailsElement>(null);
  const [selectedDay, setDay] = useState('');
  const day = selectedDay || params.get('day') || localDay(new Date(), activeZone);
  const self = !!me && selfScheduling(me.role, me.grants['schedule:write']);
  const [chosenDoctor, setDoctor] = useState('all');
  const doctor = self ? me.membershipId : chosenDoctor;
  const statusFilter = params.get('estado');
  const [chosenView, setView] = useState<'calendar' | 'list'>('calendar');
  const view = statusFilter ? 'list' : chosenView;
  const [show, setShow] = useState(params.has('nuevo'));
  const [slotPick, setSlotPick] = useState<{ doctor: string; time: string } | null>(null);
  const canManage = (row: PracticeRecord<'APPOINTMENT'>) =>
    can(me, 'schedule:write') && (!self || row.memberId === me?.membershipId);

  const [selected, setSelected] = useState<PracticeRecord<'APPOINTMENT'> | null>(null);
  const [reschedule, setReschedule] = useState<PracticeRecord<'APPOINTMENT'> | null>(null);
  const appointments = useRecords('APPOINTMENT');
  const resources = useResources();
  const hours = useQuery({
    queryKey: ['booking-hours'],
    queryFn: () =>
      api<
        { key: string; data: { enabled: boolean; days: number[]; start: string; end: string } }[]
      >('/booking/hours'),
    enabled: can(me, 'schedule:read'),
  });
  const leaves = useRecords('LEAVE', undefined, can(me, 'config:users'));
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
  const byDay = new Map<string, PracticeRecord<'APPOINTMENT'>[]>();
  for (const appointment of appointments.data ?? []) {
    if (doctor !== 'all' && appointment.memberId !== doctor) continue;
    const key = localDay(new Date(appointment.data.startsAt), zone(appointment.data.chairId));
    const visits = byDay.get(key) ?? [];
    visits.push(appointment);
    byDay.set(key, visits);
  }
  const rows = [...(byDay.get(day) ?? [])]
    .filter((row) => !statusFilter || row.data.status === statusFilter)
    .sort((left, right) => left.data.startsAt.localeCompare(right.data.startsAt));
  const weekday = new Date(day + 'T12:00:00Z').getUTCDay();
  // Minutes from 08:00 that each professional works today; [] means off (vacation or no hours).
  const workRange = (memberId: string): [number, number] | null => {
    const onLeave = leaves.data?.some(
      (l) =>
        l.memberId === memberId &&
        l.data.status === 'APPROVED' &&
        l.data.startsOn <= day &&
        l.data.endsOn >= day,
    );
    const h = hours.data?.find((row) => row.key === memberId)?.data;
    if (onLeave || !h?.enabled || !h.days.includes(weekday)) return null;
    const minute = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) - 480;
    return [Math.max(0, minute(h.start)), Math.min(660, minute(h.end))];
  };
  const week = addDays(day, -((new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7));
  const patientName = (r: { patientId: string | null; patientName?: string }) => {
    if (r.patientName) return r.patientName;
    const p = patients.data?.find((p) => p.id === r.patientId);
    return p ? `${p.firstName} ${p.lastName}` : 'Paciente asignado';
  };
  const close = (savedDay?: string) => {
    if (savedDay) setDay(savedDay);
    setShow(false);
    setSlotPick(null);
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
          <h1>Agenda</h1>
          <p className="lead">Citas por profesional y sillón.</p>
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
            <details className="agenda-date-dropdown" ref={dateDropdown}>
              <summary>
                <Icon name="calendar" size={17} /> Elegir fecha
              </summary>
              <CalendarPicker
                key={day}
                value={day}
                onChange={(next) => {
                  setDay(next);
                  dateDropdown.current?.removeAttribute('open');
                }}
              />
            </details>
          </div>
          <div className="row center">
            {self ? (
              <span className="badge">Mi agenda · {me?.user.fullName}</span>
            ) : (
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
            )}
            {statusFilter && (
              <button
                type="button"
                className="chip"
                aria-pressed="true"
                onClick={() => setParams({})}
              >
                {STATUS[statusFilter] ?? statusFilter} <Icon name="close" size={14} />
              </button>
            )}
            <Button
              variant="secondary"
              disabled={!!statusFilter}
              onClick={() => setView(view === 'calendar' ? 'list' : 'calendar')}
            >
              {view === 'calendar' ? 'Ver lista' : 'Ver calendario'}
            </Button>
          </div>
        </div>
        <nav className="agenda-week" aria-label="Días de la semana">
          {Array.from({ length: 7 }, (_, index) => {
            const date = addDays(week, index);
            const label = new Intl.DateTimeFormat('es-EC', {
              weekday: 'short',
              timeZone: 'UTC',
            }).format(new Date(date + 'T12:00:00Z'));
            const count = byDay.get(date)?.length ?? 0;
            return (
              <button
                type="button"
                key={date}
                aria-pressed={day === date}
                onClick={() => setDay(date)}
              >
                <span>{label}</span>
                <strong>{Number(date.slice(-2))}</strong>
                <small>
                  {count ? count + ' ' + (count === 1 ? 'cita' : 'citas') : 'Sin citas'}
                </small>
              </button>
            );
          })}
        </nav>
        <Feedback error={appointments.error ?? resources.error ?? patients.error} />
        {appointments.isLoading ? (
          <Skeleton label="Cargando agenda" />
        ) : !rows.length && !appointments.error && (view === 'list' || !doctors.length) ? (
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
              {doctors.map((d) => {
                const range = workRange(d.id);
                const writable = can(me, 'schedule:write') && (!self || d.id === me?.membershipId);
                return (
                  <div
                    className="schedule-lane"
                    key={d.id}
                    data-off={range ? undefined : 'true'}
                    onClick={(event) => {
                      if (!writable || event.target !== event.currentTarget) return;
                      const y = event.clientY - event.currentTarget.getBoundingClientRect().top;
                      const minute = Math.floor(y / 1.5 / 15) * 15;
                      setSlotPick({
                        doctor: d.id,
                        time:
                          String(8 + Math.floor(minute / 60)).padStart(2, '0') +
                          ':' +
                          String(minute % 60).padStart(2, '0'),
                      });
                    }}
                  >
                    {range && (
                      <span
                        className="work-hours"
                        aria-hidden="true"
                        style={{ top: range[0] * 1.5, height: (range[1] - range[0]) * 1.5 }}
                      />
                    )}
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
                            className={`schedule-event status-${a.data.status.toLowerCase()}`}
                            data-compact={a.data.minutes < 30 ? 'true' : undefined}
                            aria-label={
                              patientName(a) +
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
                            <strong>{patientName(a)}</strong>
                            <small>
                              {timeLabel(a.data.startsAt, zone(a.data.chairId))} · {a.data.reason}
                            </small>
                            {a.data.minutes >= 45 && <small>{STATUS[a.data.status]}</small>}
                          </button>
                        );
                      })}
                  </div>
                );
              })}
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
                  <strong>{patientName(a)}</strong>
                  <small>
                    {a.data.reason} ·{' '}
                    {resources.data?.doctors.find((d) => d.id === a.memberId)?.user.fullName}
                  </small>
                </div>
                <Status value={a.data.status} />
                <button
                  className="icon-button"
                  aria-label={`Abrir cita de ${patientName(a)}`}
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
        <div className="agenda-legend muted tiny">
          <span>
            <i className="legend-free" /> Horario de atención
          </span>
          <span>
            <i className="legend-off" /> Fuera de horario o vacaciones
          </span>
          <span>
            <i className="legend-scheduled" /> Por confirmar
          </span>
          <span>
            <i className="legend-confirmed" /> Confirmada
          </span>
          <span>
            <i className="legend-checked_in" /> En clínica
          </span>
          <span>
            <i className="legend-completed" /> Completada
          </span>
          {view === 'calendar' && can(me, 'schedule:write') && (
            <span>Toca un espacio libre para agendar.</span>
          )}
        </div>
      </div>
      {show && (
        <AppointmentForm
          patientId={params.get('paciente') ?? ''}
          recallId={params.get('control') ?? undefined}
          initialDay={day}
          onClose={close}
        />
      )}
      {slotPick && (
        <AppointmentForm
          initialDay={day}
          initialDoctor={slotPick.doctor}
          initialTime={slotPick.time}
          onClose={close}
        />
      )}
      {reschedule && (
        <AppointmentForm
          appointment={reschedule}
          initialDay={day}
          onClose={(savedDay) => {
            if (savedDay) setDay(savedDay);
            setReschedule(null);
          }}
        />
      )}
      {selected && (
        <Modal title="Detalle de la cita" onClose={() => setSelected(null)}>
          <div className="stack">
            <div>
              <h3>{patientName(selected)}</h3>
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
            {canManage(selected) &&
              ['SCHEDULED', 'CONFIRMED'].includes(selected.data.status) &&
              Date.parse(selected.data.startsAt) > Date.now() && (
                <AppointmentLink id={selected.id} />
              )}
            <Feedback error={save.error} />
            {canManage(selected) && (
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
