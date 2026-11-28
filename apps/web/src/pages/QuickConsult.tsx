import { siteInstant } from '@dental/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Button, Field } from '@dental/ui';
import {
  addDays,
  localDay,
  QuickConsultDto,
  type QuickConsultCommand,
  type QuickConsultReceipt,
} from '@dental/shared';
import { api, HttpError } from '../api';
import { errorText, Feedback, money } from '../components/PracticeUI';
import { fmtDate } from '../session';
import { Icon } from '../components/Icon';
import {
  listVaults,
  openVault,
  prepareOfflineShell,
  vaultId,
  writeVault,
  type ConsultContext,
  type OpenVault,
  type PatientSnapshot,
  type QueuedConsult,
  type VaultContents,
  type VaultInfo,
} from '../quick/vault';
import './quick-consult.css';
import { ClinicalNote } from '../quick/ClinicalNote';

function useConnection() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

export function QuickNotes({ patientId }: { patientId: string }) {
  const snapshot = useQuery({
    queryKey: ['quick-patient', patientId],
    queryFn: () => api<PatientSnapshot>('/quick-consult/patients/' + patientId),
  });
  return (
    <div>
      <Feedback error={snapshot.error} />
      {snapshot.data?.notes.map((note) => (
        <article className="timeline-item" key={note.id}>
          <time>{fmtDate(note.data.capturedAt)}</time>
          <h3>Nota de evolución</h3>
          <p className="quick-note">{note.data.text}</p>
        </article>
      ))}
    </div>
  );
}

export function QuickConsult({ offlineOnly = false }: { offlineOnly?: boolean }) {
  const [recovering, setRecovering] = useState(false);
  const context = useQuery({
    queryKey: ['quick-context'],
    queryFn: () => api<ConsultContext>('/quick-consult/context'),
    enabled: !offlineOnly,
  });
  if (!offlineOnly && !context.data)
    return (
      <section className="card" role="status">
        {context.error ? <Feedback error={context.error} /> : 'Cargando permisos de la consulta…'}
      </section>
    );
  return (
    <Workspace
      key={!recovering && context.data ? vaultId(context.data) : 'local'}
      onRecover={recovering || offlineOnly ? undefined : () => setRecovering(true)}
      current={offlineOnly || recovering ? undefined : context.data}
    />
  );
}

function Workspace({ current, onRecover }: { current?: ConsultContext; onRecover?: () => void }) {
  const online = useConnection();
  const qc = useQueryClient();
  const [vaults, setVaults] = useState<VaultInfo[]>([]);
  const [selectedVault, setSelectedVault] = useState(current ? vaultId(current) : '');
  const [vault, setVault] = useState<OpenVault | null>(null);
  const [secret, setSecret] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [edit, setEdit] = useState<QueuedConsult | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [lastReceipt, setLastReceipt] = useState<QuickConsultReceipt | null>(null);
  const [transient, setTransient] = useState<VaultContents | null>(
    current ? { context: current, patients: [], queue: [] } : null,
  );
  const latest = useRef({ vault, contents: vault?.contents ?? transient });
  const writes = useRef(Promise.resolve());
  const sending = useRef(false);
  const [syncing, setSyncing] = useState(false);
  const ctx = current ?? vault?.contents.context;
  const contents = vault?.contents ?? transient;
  const available = !!vault;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    listVaults()
      .then((list) => {
        if (!mounted.current) return;
        setVaults(list);
        if (!current && list[0]) setSelectedVault(list[0].id);
      })
      .catch(() => setError('El navegador no permite almacenamiento local.'));
  }, [current]);
  const change = useCallback((apply: (data: VaultContents) => VaultContents) => {
    const action = writes.current.then(async () => {
      const prev = latest.current;
      if (!prev.contents) throw new Error('Desbloquee la consulta.');
      const next = apply(prev.contents);
      const saved = prev.vault ? await writeVault(prev.vault, next) : null;
      latest.current = { vault: saved, contents: next };
      if (mounted.current) {
        if (saved) setVault(saved);
        else setTransient(next);
      }
    });
    writes.current = action.catch(() => undefined);
    return action;
  }, []);
  const sync = useCallback(async () => {
    if (
      sending.current ||
      !navigator.onLine ||
      !latest.current.contents?.queue.some((j) => !j.conflict)
    )
      return;
    sending.current = true;
    setSyncing(true);
    setError('');
    try {
      const live = await api<ConsultContext>('/quick-consult/context');
      const saved = latest.current.contents.context;
      const legacy =
        !saved.siteId && live.clinicId === saved.clinicId && live.memberId === saved.memberId;
      if (!legacy && vaultId(live) !== vaultId(saved))
        throw new Error(
          'Vuelva a iniciar sesión en la clínica y con el usuario que guardó estos borradores.',
        );
      for (const job of latest.current.contents.queue.filter((j) => !j.conflict)) {
        if (
          legacy &&
          job.body.appointment &&
          !live.chairs.some((c) => c.id === job.body.appointment?.data.chairId)
        ) {
          setError('Quedan borradores de otra sucursal. Selecciónela para sincronizarlos.');
          continue;
        }
        try {
          const receipt = await api<QuickConsultReceipt>('/quick-consult/sync', {
            method: 'POST',
            body: JSON.stringify(job.body),
          });
          await change((d) => ({
            ...d,
            queue: d.queue.filter((j) => j.body.operationId !== job.body.operationId),
          }));
          if (mounted.current) {
            setLastReceipt(receipt);
            setNotice('Consulta sincronizada. Los registros ya están disponibles en la clínica.');
          }
          for (const key of ['practice', 'patients', 'quick-patient'])
            void qc.invalidateQueries({ queryKey: [key] });
        } catch (e) {
          if (!(e instanceof HttpError) || e.status === 401 || e.status >= 500 || e.status === 429)
            throw e;
          await change((d) => ({
            ...d,
            queue: d.queue.map((j) =>
              j.body.operationId === job.body.operationId ? { ...j, conflict: errorText(e) } : j,
            ),
          }));
        }
      }
    } catch (e) {
      if (mounted.current)
        setError(
          e instanceof HttpError && e.status === 401
            ? 'Inicie sesión otra vez para sincronizar los borradores.'
            : errorText(e),
        );
    } finally {
      sending.current = false;
      if (mounted.current) setSyncing(false);
    }
  }, [change, qc]);
  const firstPending = contents?.queue.find((j) => !j.conflict)?.body.operationId;
  useEffect(() => {
    if (!online || !firstPending) return;
    void sync();
    const timer = window.setInterval(() => void sync(), 30000);
    return () => window.clearInterval(timer);
  }, [sync, online, firstPending]);
  const registered = vaults.some((v) => v.id === selectedVault);
  async function unlock(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setPending(true);
    try {
      if (!selectedVault || (!registered && !current))
        throw new Error('Seleccione un espacio local.');
      if (current && online) await prepareOfflineShell();
      const opened = await openVault(selectedVault, secret, current);
      const items = current
        ? {
            context: current,
            patients: opened.contents.patients.map((p) =>
              current.canReadClinical ? p : { ...p, notes: [], alerts: [] },
            ),
            queue: [
              ...opened.contents.queue,
              ...(latest.current.contents?.queue ?? []).filter(
                (j) =>
                  !opened.contents.queue.some((old) => old.body.operationId === j.body.operationId),
              ),
            ],
          }
        : opened.contents;
      const next = current ? await writeVault(opened, items) : opened;
      latest.current = { vault: next, contents: next.contents };
      setVault(next);
      setSecret('');
      setNotice('Espacio local desbloqueado.');
      setVaults(await listVaults());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPending(false);
    }
  }
  async function lock() {
    await writes.current;
    if (sending.current || !latest.current.vault) return;
    const empty = current ? { context: current, patients: [], queue: [] } : null;
    latest.current = { vault: null, contents: empty };
    setVault(null);
    setTransient(empty);
    setEdit(null);
    setFormKey((k) => k + 1);
    setNotice('Espacio local bloqueado.');
    setLastReceipt(null);
    setSecret('');
  }
  return (
    <div className={'stack quick-workspace' + (!current ? ' quick-offline' : '')}>
      <header className="page-head">
        <div>
          <span className="eyebrow">ATENCIÓN CLÍNICA</span>
          <h1>Consulta rápida</h1>
          <p className="lead">Paciente, evolución, presupuesto y próxima cita en una sola vista.</p>
        </div>
        <span className={'badge ' + (online ? 'ok' : 'accent')}>
          {online ? 'Con conexión' : 'Sin conexión'}
        </span>
      </header>
      <Feedback error={error || undefined} success={notice || undefined} />
      {!current && online && (
        <a href="/consulta-rapida" className="back-link">
          Volver al panel e iniciar sesión
        </a>
      )}
      {!available ? (
        <details className="card" open={!current || undefined}>
          <summary>
            <strong>
              {current
                ? 'Preparar este dispositivo para atender sin conexión'
                : 'Desbloquear consultas guardadas'}
            </strong>
          </summary>
          <p className="muted small">
            Se guardan cifrados los pacientes que elijas y las consultas pendientes. Necesitarás la
            misma frase para recuperarlos.
          </p>
          {current && vaults.some((v) => v.id === current.clinicId + '/' + current.memberId) && (
            <p>
              <button type="button" className="text-button" onClick={onRecover}>
                Recuperar consultas guardadas antes de asignar las sucursales
              </button>
            </p>
          )}
          <form className="form-grid" onSubmit={unlock}>
            {!current && (
              <Field label="Espacio de trabajo">
                <select
                  value={selectedVault}
                  onChange={(e) => setSelectedVault(e.target.value)}
                  required
                >
                  <option value="">Seleccione su clínica y usuario</option>
                  {vaults.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field
              label={
                registered ? 'Frase de desbloqueo' : 'Crear frase local (mínimo 12 caracteres)'
              }
            >
              <input
                type="password"
                required
                minLength={12}
                maxLength={200}
                autoComplete={registered ? 'current-password' : 'new-password'}
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
              />
            </Field>
            <div className="quick-action">
              <Button disabled={pending || (!current && !registered)}>
                {pending ? 'Preparando…' : registered ? 'Desbloquear' : 'Activar modo sin conexión'}
              </Button>
            </div>
          </form>
        </details>
      ) : (
        <div className="quick-status">
          <div>
            <Icon name="shield" />
            <strong>Guardado local cifrado</strong>
            <span>{vault.info.label}</span>
          </div>
          <button className="link-btn" onClick={() => void lock()} disabled={syncing || pending}>
            Bloquear
          </button>
        </div>
      )}
      {ctx && contents && (
        <>
          <ConsultForm
            key={formKey}
            ctx={ctx}
            cached={contents.patients}
            online={online && !!current}
            initial={edit}
            canCache={available}
            busy={pending || syncing}
            onCache={async (p) => {
              if (!available) return;
              await change((d) => {
                if (!d.patients.some((x) => x.id === p.id) && d.patients.length >= 30)
                  throw new Error('Ya preparó 30 fichas. Retire una ficha para guardar otra.');
                return { ...d, patients: [p, ...d.patients.filter((x) => x.id !== p.id)] };
              });
              setNotice('Ficha disponible en este dispositivo.');
            }}
            removeCache={async (id) => {
              await change((d) => ({ ...d, patients: d.patients.filter((p) => p.id !== id) }));
              setNotice('Ficha retirada de la caché local.');
            }}
            submit={async (body, name) => {
              if (!available && !navigator.onLine)
                throw new Error(
                  'Active el espacio cifrado para conservar la consulta en este dispositivo.',
                );
              await change((d) => {
                if (!edit && d.queue.length >= 100)
                  throw new Error('Sincronice las consultas pendientes antes de agregar otra.');
                return {
                  ...d,
                  queue: [
                    ...d.queue.filter((j) => j.body.operationId !== body.operationId),
                    { body, name },
                  ],
                };
              });
              setLastReceipt(null);
              setEdit(null);
              setFormKey((k) => k + 1);
              setError('');
              setNotice(
                available
                  ? 'Consulta guardada en este dispositivo y pendiente de sincronización.'
                  : 'Enviando la consulta. Mantenga abierta esta pantalla.',
              );
            }}
          />
          {lastReceipt && current && (
            <Link className="back-link" to={'/pacientes/' + lastReceipt.patientId}>
              Abrir ficha sincronizada
            </Link>
          )}
          <section className="card">
            <div className="page-head">
              <div>
                <h2>Consultas pendientes</h2>
                <p className="muted small">
                  {contents.queue.length} pendientes · Las citas ocupan el horario al sincronizar.
                </p>
              </div>
              <Button
                variant="secondary"
                disabled={!online || syncing || !firstPending}
                onClick={() => void sync()}
              >
                {syncing ? 'Sincronizando…' : 'Sincronizar ahora'}
              </Button>
            </div>
            {contents.queue.map((j) => (
              <div key={j.body.operationId} className="quick-job">
                <strong>{j.name}</strong>{' '}
                <span className="muted">{fmtDate(j.body.capturedAt)}</span>
                {j.conflict ? (
                  <>
                    <p className="alert">{j.conflict}</p>
                    <button
                      className="link-btn"
                      onClick={() => {
                        setEdit(j);
                        setFormKey((k) => k + 1);
                        document.getElementById('quick-form')?.scrollIntoView();
                      }}
                    >
                      Corregir consulta
                    </button>
                  </>
                ) : (
                  <span className="badge accent">Pendiente</span>
                )}
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}

type FormProps = {
  ctx: ConsultContext;
  cached: PatientSnapshot[];
  online: boolean;
  initial: QueuedConsult | null;
  canCache: boolean;
  busy: boolean;
  onCache: (p: PatientSnapshot) => Promise<void>;
  removeCache: (id: string) => Promise<void>;
  submit: (body: QuickConsultCommand, name: string) => Promise<void>;
};
function ConsultForm({
  ctx,
  cached,
  online,
  initial,
  canCache,
  busy,
  onCache,
  removeCache,
  submit,
}: FormProps) {
  const prior = initial?.body;
  const existing = prior?.patient.mode === 'existing' ? prior.patient.id : '';
  const newPerson = prior?.patient.mode === 'new' ? prior.patient.details : undefined;
  const [mode, setMode] = useState<'existing' | 'new'>(newPerson ? 'new' : 'existing');
  const [patientId, setPatientId] = useState(existing);
  const [search, setSearch] = useState('');
  const [quote, setQuote] = useState(!!prior?.quote);
  const [appointment, setAppointment] = useState(!!prior?.appointment);
  const [localError, setLocalError] = useState('');
  const [saving, setSaving] = useState(false);
  const candidates = useQuery({
    queryKey: ['quick-search', ctx.clinicId, search],
    queryFn: () =>
      api<{ id: string; firstName: string; lastName: string }[]>(
        '/patients?q=' + encodeURIComponent(search) + '&limit=20',
      ),
    enabled: online && mode === 'existing',
  });
  const live = useQuery({
    queryKey: ['quick-patient', patientId],
    queryFn: () => api<PatientSnapshot>('/quick-consult/patients/' + patientId),
    enabled: !!patientId && mode === 'existing' && online,
  });
  const cachedPatient = cached.find((p) => p.id === patientId);
  const patient = online ? (live.data ?? cachedPatient) : cachedPatient;
  const offlineChoices = cached.filter((p) =>
    (p.firstName + ' ' + p.lastName).toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  );
  const choices = online
    ? [
        ...(candidates.data ?? []),
        ...offlineChoices.filter((p) => !candidates.data?.some((c) => c.id === p.id)),
      ]
    : offlineChoices;
  const [amount, setAmount] = useState(
    prior?.quote ? (prior.quote.lines[0]!.unitCents / 100).toFixed(2) : '',
  );
  const [quantity, setQuantity] = useState(prior?.quote?.lines[0]?.quantity ?? 1);
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving) return;
    setLocalError('');
    setSaving(true);
    const data = new FormData(e.currentTarget);
    const val = (k: string) => String(data.get(k) ?? '').trim();
    try {
      const parsed = QuickConsultDto.safeParse({
        clinicId: ctx.clinicId,
        memberId: ctx.memberId,
        operationId: prior?.operationId ?? crypto.randomUUID(),
        capturedAt: prior?.capturedAt ?? new Date().toISOString(),
        patient:
          mode === 'existing'
            ? { mode, id: patientId }
            : {
                mode,
                details: {
                  firstName: val('first'),
                  lastName: val('last'),
                  idType: val('idType'),
                  idNumber: val('idNumber'),
                  phone: val('phone') || undefined,
                  dataOptIn: data.has('consent'),
                },
              },
        note: val('note') || undefined,
        quote: quote
          ? {
              title: val('procedure'),
              validUntil: val('valid'),
              status: 'DRAFT',
              lines: [
                {
                  description: val('procedure'),
                  quantity,
                  unitCents: Math.round(Number(amount) * 100),
                },
              ],
            }
          : undefined,
        appointment: appointment
          ? {
              memberId: val('doctor'),
              data: {
                chairId: val('chair'),
                startsAt: siteInstant(
                  val('time').slice(0, 10),
                  val('time').slice(11, 16),
                  ctx.chairs.find((c) => c.id === val('chair'))?.site.timezone,
                ),
                status: 'SCHEDULED',
                reason: val('reason'),
                minutes: Number(val('minutes')),
              },
            }
          : undefined,
      });
      if (!parsed.success) throw new Error(parsed.error.issues.map((i) => i.message).join(' · '));
      const name =
        mode === 'new'
          ? val('first') + ' ' + val('last')
          : patient
            ? patient.firstName + ' ' + patient.lastName
            : initial?.name || 'Paciente seleccionado';
      await submit(parsed.data, name);
    } catch (e) {
      setLocalError(errorText(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <form id="quick-form" className="stack" onSubmit={save}>
      <section className="card stack">
        <div className="page-head">
          <div>
            <span className="eyebrow">FICHA</span>
            <h2>Paciente de la consulta</h2>
          </div>
          {ctx.canCreate && (
            <div className="tabs quick-tabs">
              <button
                type="button"
                onClick={() => setMode('existing')}
                className={mode === 'existing' ? 'active' : ''}
              >
                Existente
              </button>
              <button
                type="button"
                onClick={() => setMode('new')}
                className={mode === 'new' ? 'active' : ''}
              >
                Nuevo paciente
              </button>
            </div>
          )}
        </div>
        {mode === 'existing' ? (
          <>
            <div className="form-grid">
              <Field label={online ? 'Buscar en el directorio' : 'Buscar en fichas preparadas'}>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Nombre o apellido"
                />
              </Field>
              <Field label="Paciente">
                <select required value={patientId} onChange={(e) => setPatientId(e.target.value)}>
                  <option value="">Seleccione el paciente</option>
                  {!choices.some((p) => p.id === patientId) && patientId && (
                    <option value={patientId}>
                      {patient
                        ? patient.firstName + ' ' + patient.lastName
                        : initial?.name || 'Paciente seleccionado'}
                    </option>
                  )}
                  {choices.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.firstName} {p.lastName}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Feedback error={online ? candidates.error || live.error : undefined} />
            {patient && (
              <div className="quick-snapshot">
                <strong>
                  {patient.firstName} {patient.lastName}
                </strong>{' '}
                <span className="muted small">Ficha consultada el {fmtDate(patient.cachedAt)}</span>
                {ctx.canReadClinical && (
                  <>
                    <p className={patient.alerts.length ? 'alert' : 'small muted'}>
                      {patient.alerts.length
                        ? 'Alertas activas · ' +
                          patient.alerts.map((a) => a.description).join(' · ')
                        : 'Sin alertas activas en esta ficha.'}
                    </p>
                    {patient.notes[0] && (
                      <details>
                        <summary>Última evolución</summary>
                        <p className="quick-note">{patient.notes[0].data.text}</p>
                      </details>
                    )}
                  </>
                )}
                {canCache && online && (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => void onCache(patient).catch((e) => setLocalError(errorText(e)))}
                  >
                    {cachedPatient ? 'Actualizar copia local' : 'Preparar ficha sin conexión'}
                  </button>
                )}
                {canCache && cachedPatient && (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() =>
                      void removeCache(patient.id).catch((e) => setLocalError(errorText(e)))
                    }
                  >
                    Retirar copia local
                  </button>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="form-grid">
            <Field label="Nombres">
              <input name="first" defaultValue={newPerson?.firstName} required maxLength={80} />
            </Field>
            <Field label="Apellidos">
              <input name="last" defaultValue={newPerson?.lastName} required maxLength={80} />
            </Field>
            <Field label="Tipo de identificación">
              <select name="idType" defaultValue={newPerson?.idType ?? 'CEDULA'}>
                <option value="CEDULA">Cédula</option>
                <option value="PASAPORTE">Pasaporte</option>
                <option value="RUC">RUC</option>
              </select>
            </Field>
            <Field label="Identificación">
              <input name="idNumber" required maxLength={20} defaultValue={newPerson?.idNumber} />
            </Field>
            <Field label="Teléfono">
              <input name="phone" type="tel" defaultValue={newPerson?.phone} />
            </Field>
            <label className="check">
              <input type="checkbox" name="consent" defaultChecked={newPerson?.dataOptIn} />
              Autoriza tratamiento de datos
            </label>
          </div>
        )}
      </section>
      <section className="card stack">
        <div>
          <span className="eyebrow">ATENCIÓN</span>
          <h2>Registro de la visita</h2>
        </div>
        {ctx.canNote && <ClinicalNote initial={prior?.note} />}
        {ctx.canQuote && (
          <>
            <label className="quick-option">
              <input type="checkbox" checked={quote} onChange={(e) => setQuote(e.target.checked)} />
              <Icon name="file" /> Preparar presupuesto
            </label>
            {quote && (
              <div className="form-grid">
                <Field label="Tratamiento presupuestado">
                  <input
                    name="procedure"
                    required
                    maxLength={1000}
                    defaultValue={prior?.quote?.title}
                  />
                </Field>
                <Field label="Cantidad">
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={quantity}
                    onChange={(e) => setQuantity(Number(e.target.value))}
                    required
                  />
                </Field>
                <Field label="Precio unitario (USD)">
                  <input
                    type="number"
                    min="0"
                    max="1000000"
                    step=".01"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </Field>
                <Field label="Válido hasta">
                  <input
                    type="date"
                    name="valid"
                    required
                    defaultValue={prior?.quote?.validUntil ?? addDays(localDay(), 30)}
                  />
                </Field>
                <strong>Total {money(Math.round(Number(amount) * 100) * quantity)}</strong>
              </div>
            )}
          </>
        )}
        {ctx.canSchedule && (
          <>
            <label className="quick-option">
              <input
                type="checkbox"
                checked={appointment}
                onChange={(e) => setAppointment(e.target.checked)}
              />
              <Icon name="calendar" /> Agendar próxima cita
            </label>
            {appointment && (
              <div className="form-grid">
                <Field label="Profesional">
                  <select name="doctor" required defaultValue={prior?.appointment?.memberId ?? ''}>
                    <option value="">Seleccione</option>
                    {ctx.doctors.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.user.fullName}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Sillón">
                  <select
                    name="chair"
                    required
                    defaultValue={prior?.appointment?.data.chairId ?? ''}
                  >
                    <option value="">Seleccione</option>
                    {ctx.chairs.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} · {c.site.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Inicio (hora de Ecuador)">
                  <input
                    type="datetime-local"
                    required
                    name="time"
                    defaultValue={prior?.appointment?.data.startsAt.slice(0, 16)}
                  />
                </Field>
                <Field label="Duración en minutos">
                  <input
                    type="number"
                    required
                    name="minutes"
                    min={15}
                    max={240}
                    defaultValue={prior?.appointment?.data.minutes ?? 30}
                  />
                </Field>
                <Field label="Motivo de la cita">
                  <input
                    name="reason"
                    required
                    defaultValue={prior?.appointment?.data.reason}
                    maxLength={1000}
                  />
                </Field>
              </div>
            )}
          </>
        )}
        <Feedback error={localError || undefined} />
        <div className="form-footer">
          <Button disabled={busy || saving} type="submit">
            {initial
              ? 'Guardar corrección'
              : canCache
                ? 'Guardar consulta'
                : 'Guardar y sincronizar'}
          </Button>
        </div>
      </section>
    </form>
  );
}
