import { useSearchParams } from 'react-router';
import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Field } from '@dental/ui';
import { api } from '../api';
import { can, useMe } from '../session';
import { Feedback, Modal, Empty, useResources } from '../components/PracticeUI';
import { Icon } from '../components/Icon';
import { dateLabel } from '../practice';
import type { Patient } from './Patients';
import './contact.css';

type ChannelStatus = {
  manychat: boolean;
  whatsapp: boolean;
  automatic: boolean;
  reminders: boolean;
  fullAccess: boolean;
  ownId: string;
  ownSchedule: boolean;
};
type Hours = {
  enabled: boolean;
  days: number[];
  start: string;
  end: string;
  chairId: string;
  minutes: string;
};
type Thread = {
  id: string;
  updatedAt: string;
  data: {
    name: string;
    channel: string;
    human: boolean;
    urgent: boolean;
    patientId?: string;
    memo: string;
    demo: boolean;
    period: string;
    messages: { at: string; input: string; reply: string; eventId: string }[];
  };
};
type Tracking = { status: string; reason: string; note: string };
type Candidate = {
  patientId: string;
  name: string;
  eligible: boolean;
  delivery: string;
  evidence: { label: string; date: string; key: string }[];
  tracking: Tracking;
};
type Workspace = {
  threads: Thread[];
  patients: Candidate[];
  reminders: { id: string; updatedAt: string; state: string; patientId: string }[];
};
const situation: Record<string, string> = {
  OPEN: 'Pendiente',
  REVIEW: 'En seguimiento',
  PAUSED: 'En pausa',
  CLOSED: 'Cerrado',
  OPT_OUT: 'Baja de mensajes',
};
const delivery: Record<string, string> = {
  NONE: 'Sin envío',
  ACCEPTED: 'Aceptado por WhatsApp',
  REJECTED: 'Rechazado por el proveedor',
  CHECK: 'Revisar con el proveedor',
  CLAIMED: 'Pendiente de conciliación',
  COOLDOWN: 'Contacto reciente',
};
const labels = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
function Availability({ status, clinicId }: { status: ChannelStatus; clinicId: string }) {
  const { data: me } = useMe(),
    resources = useResources(),
    qc = useQueryClient();
  const windows = useQuery({
    queryKey: ['booking-hours'],
    queryFn: () => api<{ key: string; data: Hours }[]>('/booking/hours'),
  });
  const [doctor, setDoctor] = useState(''),
    [edit, setEdit] = useState(false),
    [copied, setCopied] = useState(false);
  const doctors =
    resources.data?.doctors.filter((d) => !status.ownSchedule || d.id === status.ownId) ?? [];
  const chosen = doctor || doctors[0]?.id,
    existing = windows.data?.find((w) => w.key === chosen)?.data,
    href = location.origin + '/reservar/' + clinicId;
  const save = useMutation({
    mutationFn: (f: FormData) =>
      api('/booking/hours/' + chosen, {
        method: 'PUT',
        body: JSON.stringify({
          enabled: f.has('enabled'),
          days: f.getAll('days').map(Number),
          start: f.get('start'),
          end: f.get('end'),
          minutes: f.get('minutes'),
          chairId: f.get('chair'),
        }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['booking-hours'] });
      setEdit(false);
    },
  });
  return (
    <section className="card contact-panel">
      <div className="card-header">
        <div>
          <h2>Agenda online</h2>
          <p>Publica el tiempo que cada profesional quiere ofrecer a pacientes.</p>
        </div>
        <Icon name="calendar" />
      </div>
      <div className="contact-actions">
        <a className="text-button" href={href} target="_blank" rel="noreferrer">
          Abrir portal del paciente
        </a>
        <Button
          variant="secondary"
          onClick={() =>
            void navigator.clipboard
              .writeText(href)
              .then(() => setCopied(true))
              .catch(() => setCopied(false))
          }
        >
          {copied ? 'Enlace copiado' : 'Copiar enlace público'}
        </Button>
      </div>
      <section>
        <div className="contact-list">
          {doctors.map((d) => {
            const h = windows.data?.find((x) => x.key === d.id)?.data;
            return (
              <div key={d.id} className="contact-entry">
                <div>
                  <h3>{d.user.fullName}</h3>
                  <p>
                    {h?.enabled
                      ? h.days.map((v) => labels[v]).join(', ') +
                        ' · ' +
                        h.start +
                        '–' +
                        h.end +
                        ' · ' +
                        h.minutes +
                        ' min'
                      : 'Sin horario publicado'}
                  </p>
                </div>
                {can(me, 'schedule:write') && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setDoctor(d.id);
                      setEdit(true);
                      save.reset();
                    }}
                  >
                    Configurar horario
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      </section>
      <Feedback error={resources.error ?? windows.error} />
      {edit && (
        <Modal title="Horario para reservas online" onClose={() => setEdit(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate(new FormData(e.currentTarget));
            }}
          >
            <h3>{doctors.find((d) => d.id === chosen)?.user.fullName}</h3>
            <label className="check">
              <input type="checkbox" name="enabled" defaultChecked={existing?.enabled ?? true} />{' '}
              Publicar disponibilidad
            </label>
            <div className="day-checks">
              {labels.map((l, i) => (
                <label className="check" key={l}>
                  <input
                    type="checkbox"
                    name="days"
                    value={i}
                    defaultChecked={(existing?.days ?? [1, 2, 3, 4, 5]).includes(i)}
                  />
                  {l}
                </label>
              ))}
            </div>
            <div className="form-grid">
              <Field label="Desde">
                <input
                  type="time"
                  name="start"
                  defaultValue={existing?.start ?? '09:00'}
                  required
                />
              </Field>
              <Field label="Hasta">
                <input type="time" name="end" defaultValue={existing?.end ?? '17:00'} required />
              </Field>
              <Field label="Duración de primera reserva">
                <select name="minutes" defaultValue={existing?.minutes ?? '30'}>
                  {[15, 30, 45, 60].map((n) => (
                    <option key={n} value={n}>
                      {n} minutos
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Sillón asignado">
                <select name="chair" defaultValue={existing?.chairId ?? ''} required>
                  <option value="">Seleccione</option>
                  {resources.data?.chairs.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.site.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <p className="note">
              Los turnos descuentan citas existentes y vacaciones aprobadas y respetan el horario
              configurado de la sede.
            </p>
            <Feedback error={save.error} />
            <div className="form-footer">
              <Button disabled={save.isPending}>Guardar disponibilidad</Button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
function Followup({ p, onClose }: { p: Candidate; onClose: () => void }) {
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: (f: FormData) =>
      api('/contact/tracking/' + p.patientId, {
        method: 'PUT',
        body: JSON.stringify(Object.fromEntries(f)),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['contact-workspace'] });
      onClose();
    },
  });
  return (
    <Modal title={'Seguimiento de ' + p.name} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(new FormData(e.currentTarget));
        }}
      >
        <Field label="Situación">
          <select name="status" defaultValue={p.tracking.status}>
            {Object.entries(situation).map(([v, t]) => (
              <option key={v} value={v}>
                {t}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Motivo comunicado por el paciente">
          <select name="reason" defaultValue={p.tracking.reason}>
            {[
              'Sin respuesta registrada',
              'Costo',
              'Horario',
              'Cambio de clínica',
              'Tratamiento finalizado',
              'Prefiere no recibir mensajes',
              'Otro',
            ].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </Field>
        <Field label="Próximo paso o contexto">
          <textarea name="note" defaultValue={p.tracking.note} maxLength={400} />
        </Field>
        <Feedback error={save.error} />
        <div className="form-footer">
          <Button disabled={save.isPending}>Guardar seguimiento</Button>
        </div>
      </form>
    </Modal>
  );
}
function Conversation({ thread, onClose }: { thread: Thread; onClose: () => void }) {
  const qc = useQueryClient(),
    { data: me } = useMe();
  const [search, setSearch] = useState(''),
    [patient, setPatient] = useState(thread.data.patientId ?? '');
  const options = useQuery({
    queryKey: ['contact-search', search],
    queryFn: () => api<Patient[]>('/patients?q=' + encodeURIComponent(search)),
    enabled: search.trim().length >= 2,
  });
  const save = useMutation({
    mutationFn: (f: FormData) =>
      api('/contact/thread/' + thread.id, {
        method: 'PUT',
        body: JSON.stringify({
          memo: f.get('memo'),
          patientId: patient || null,
          human: f.has('human'),
          verified: f.has('verified'),
          revision: thread.updatedAt,
        }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['contact-workspace'] });
      onClose();
    },
  });
  return (
    <Modal title={thread.data.name + ' · ' + thread.data.channel} onClose={onClose}>
      <div className="contact-transcript">
        {thread.data.messages.map((m) => (
          <div key={m.eventId}>
            <p>
              <strong>Contacto</strong> · {m.input}
            </p>
            <p>
              <strong>Recepción virtual</strong> · {m.reply}
            </p>
          </div>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(new FormData(e.currentTarget));
        }}
      >
        <p className="small">
          Preferencia recordada ·{' '}
          {thread.data.period === 'morning'
            ? 'Mañana'
            : thread.data.period === 'afternoon'
              ? 'Tarde'
              : 'Cualquier horario'}
        </p>
        <Field label="Memoria de recepción">
          <textarea name="memo" maxLength={500} defaultValue={thread.data.memo} />
        </Field>
        <label className="check">
          <input name="human" type="checkbox" defaultChecked={thread.data.human} /> Mantener en
          atención humana
        </label>
        {patient && (
          <p>
            <Link to={'/pacientes/' + patient}>Abrir ficha vinculada</Link> ·{' '}
            <button type="button" className="text-button" onClick={() => setPatient('')}>
              Quitar vínculo
            </button>
          </p>
        )}
        <Field label="Buscar paciente para vincular">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Nombre o identificación"
          />
        </Field>
        {!!options.data?.length && (
          <Field label="Vincular ficha">
            <select value={patient} onChange={(e) => setPatient(e.target.value)}>
              <option value="">Seleccionar paciente</option>
              {options.data.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.firstName} {p.lastName}
                </option>
              ))}
            </select>
          </Field>
        )}
        {patient && patient !== thread.data.patientId && (
          <label className="check">
            <input type="checkbox" name="verified" required /> Verifiqué que este contacto
            corresponde al paciente.
          </label>
        )}
        <Feedback error={save.error ?? options.error} />
        {can(me, 'schedule:write') && (
          <div className="form-footer">
            <Button disabled={save.isPending}>Guardar conversación</Button>
          </div>
        )}
      </form>
    </Modal>
  );
}
export function ContactCenter() {
  const { data: me } = useMe(),
    qc = useQueryClient();
  const [query, setQuery] = useSearchParams();
  const tab = query.get('view') ?? 'hours';
  const setTab = (view: string) => setQuery({ view });
  const [opened, setOpened] = useState<Thread | null>(null),
    [target, setTarget] = useState<Candidate | null>(null);
  const status = useQuery({
    queryKey: ['contact-status'],
    queryFn: () => api<ChannelStatus>('/contact/status'),
  });
  const workspace = useQuery({
    queryKey: ['contact-workspace'],
    queryFn: () => api<Workspace>('/contact/workspace'),
    enabled: !!status.data?.fullAccess,
    refetchInterval: 30000,
  });
  const sim = useMutation({
    mutationFn: (f: FormData) =>
      api<{ reply: string; link: string }>('/contact/simulate', {
        method: 'POST',
        body: JSON.stringify({ ...Object.fromEntries(f), eventId: crypto.randomUUID() }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['contact-workspace'] });
    },
  });
  const threads = workspace.data?.threads ?? [],
    patients = workspace.data?.patients ?? [],
    writer = can(me, 'schedule:write');
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <span className="eyebrow">RECEPCIÓN DIGITAL</span>
          <h1>Centro de contacto</h1>
          <p className="lead">Reserva online, conversaciones y seguimiento de pacientes.</p>
        </div>
      </div>
      <div className="contact-tabs">
        {[
          ['hours', 'Disponibilidad'],
          ...(status.data?.fullAccess
            ? [
                ['inbox', 'Bandeja (' + threads.filter((t) => t.data.human).length + ')'],
                ['follow', 'Reactivación (' + patients.length + ')'],
                ['channels', 'Canales y prueba'],
              ]
            : []),
        ].map(([v, l]) => (
          <button key={v} aria-pressed={v === tab} onClick={() => setTab(v!)}>
            {l}
          </button>
        ))}
      </div>
      <Feedback error={status.error ?? workspace.error} />
      {tab === 'hours' && status.data && me && (
        <Availability status={status.data} clinicId={me.activeClinic.id} />
      )}
      {tab === 'inbox' && (
        <section className="card">
          <div className="card-header">
            <div>
              <h2>Bandeja de recepción</h2>
              <p>Las prioridades y solicitudes de atención humana aparecen primero.</p>
            </div>
          </div>
          {[...threads]
            .sort(
              (a, b) =>
                Number(b.data.urgent) - Number(a.data.urgent) ||
                Number(b.data.human) - Number(a.data.human),
            )
            .map((t) => (
              <div className="contact-entry" key={t.id}>
                <div>
                  <span className={'badge ' + (t.data.urgent ? 'warning' : 'accent')}>
                    {t.data.urgent ? 'Prioridad' : t.data.human ? 'Atención humana' : 'Asistente'}
                  </span>
                  <h3>{t.data.name}</h3>
                  <p>
                    {t.data.demo ? 'Prueba local · ' : ''}
                    {t.data.channel} · {t.data.messages.at(-1)?.input}
                  </p>
                </div>
                <Button variant="secondary" onClick={() => setOpened(t)}>
                  Abrir conversación
                </Button>
              </div>
            ))}
          {!threads.length && (
            <Empty
              title="Tu bandeja está al día"
              text="Prueba una conversación local o conecta un flujo de Manychat."
            />
          )}
        </section>
      )}
      {tab === 'follow' && (
        <section className="card">
          <div className="card-header">
            <div>
              <h2>Pacientes para retomar contacto</h2>
              <p>
                Señales del historial. Registra el motivo de ausencia cuando lo confirme el
                paciente.
              </p>
            </div>
          </div>
          {patients.map((p) => (
            <div key={p.patientId} className="contact-entry">
              <div>
                <h3>{p.name}</h3>
                {p.evidence.map((e) => (
                  <p key={e.key}>
                    {e.label} · {dateLabel(e.date)}
                  </p>
                ))}
                <small>
                  {situation[p.tracking.status]} · {p.tracking.reason} · {delivery[p.delivery]} ·{' '}
                  {p.eligible ? 'Elegible para WhatsApp' : 'Envío inhabilitado'}
                </small>
              </div>
              <div className="contact-actions">
                <Link to={'/pacientes/' + p.patientId}>Ficha</Link>
                {writer && (
                  <Button variant="secondary" onClick={() => setTarget(p)}>
                    Registrar seguimiento
                  </Button>
                )}
              </div>
            </div>
          ))}
          {!patients.length && (
            <Empty
              title="Sin pacientes que cumplan los criterios"
              text="Se revisan ausencias de ortodoncia, profilaxis, presupuestos rechazados y última atención. Una cita futura suspende la reactivación."
            />
          )}
        </section>
      )}
      {tab === 'channels' && (
        <>
          <section className="card">
            <h2>Canales de la clínica</h2>
            <p>
              WhatsApp, Instagram y Messenger mediante Manychat ·{' '}
              <strong>
                {status.data?.manychat ? 'Puente configurado' : 'Pendiente de conectar'}
              </strong>
            </p>
            <p>
              Reactivación automática por WhatsApp ·{' '}
              <strong>{status.data?.automatic ? 'Activa' : 'Desactivada'}</strong>
            </p>
            <p>
              Recordatorios de citas por WhatsApp ·{' '}
              <strong>{status.data?.reminders ? 'Activos' : 'Desactivados'}</strong>
            </p>
            <p className="muted small">
              Las citas de las próximas 24 horas reciben un enlace de confirmación o cambio de hora
              si el paciente autorizó WhatsApp. Las campañas de reactivación requieren además
              permiso de marketing.
            </p>
            {!!workspace.data?.reminders?.length && (
              <>
                <h3>Últimos recordatorios</h3>
                {workspace.data.reminders.map((r) => (
                  <div className="contact-entry" key={r.id}>
                    <div>
                      <strong>{delivery[r.state]}</strong>
                      <p>
                        {new Date(r.updatedAt).toLocaleString('es-EC', {
                          timeZone: 'America/Guayaquil',
                        })}
                      </p>
                    </div>
                    <Link to={'/pacientes/' + r.patientId}>Ver ficha</Link>
                  </div>
                ))}
              </>
            )}
          </section>
          {writer && (
            <section className="card">
              <h2>Probar la recepción virtual</h2>
              <p>Usa el mismo identificador y canal para continuar una conversación de prueba.</p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sim.mutate(new FormData(e.currentTarget));
                }}
              >
                <div className="form-grid">
                  <Field label="Canal">
                    <select name="channel">
                      <option>WhatsApp</option>
                      <option>Instagram</option>
                      <option>Messenger</option>
                    </select>
                  </Field>
                  <Field label="Identificador de prueba">
                    <input name="contactId" defaultValue="contacto-demo-01" required />
                  </Field>
                  <Field label="Nombre del contacto">
                    <input name="name" defaultValue="Paciente demo" required />
                  </Field>
                  <Field label="Mensaje recibido">
                    <input
                      name="text"
                      placeholder="Quiero una cita por la tarde"
                      required
                      maxLength={1200}
                    />
                  </Field>
                </div>
                <div className="form-footer">
                  <Button disabled={sim.isPending}>Probar mensaje local</Button>
                </div>
                <Feedback error={sim.error} />
                {sim.data && (
                  <div className="note" role="status">
                    <span>{sim.data.reply.split('/reservar/')[0]}</span>
                    {sim.data.link && <Link to={sim.data.link}>Ver horario sugerido</Link>}
                  </div>
                )}
              </form>
            </section>
          )}
        </>
      )}
      {opened && <Conversation thread={opened} onClose={() => setOpened(null)} />}{' '}
      {target && <Followup p={target} onClose={() => setTarget(null)} />}
    </div>
  );
}
