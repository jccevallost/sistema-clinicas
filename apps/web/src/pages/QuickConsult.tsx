import { siteInstant } from '@dental/shared';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router';
import { hasPlatformAuthenticator } from '../quick/passkey';
import { useConnection, useVaultStatus } from '../quick/status';
import { Button, Field, Skeleton } from '@dental/ui';
import {
  addDays,
  chartFromLines,
  linesFromNote,
  localDay,
  QuickConsultDto,
  SERVICE_CATALOG,
  type QuickConsultCommand,
  type QuickConsultReceipt,
} from '@dental/shared';
import { api, HttpError } from '../api';
import { errorText, Feedback, Modal, money } from '../components/PracticeUI';
import { fmtDate } from '../session';
import { ServiceOptions, ToothOptions } from '../components/ServiceOptions';
import { Icon } from '../components/Icon';
import {
  enableVaultPasskey,
  signalBackgroundSync,
  openVault,
  prepareOfflineShell,
  vaultId,
  writeVault,
  type ConsultContext,
  type OpenVault,
  type PatientSnapshot,
  type QueuedConsult,
  type VaultContents,
  type RecoveryKey,
} from '../quick/vault';
import './quick-consult.css';
import { ClinicalNote } from '../quick/ClinicalNote';
import { conditionForService } from '../odontogram3d/marks';
const Odontogram3D = lazy(() => import('../odontogram3d/Odontogram3D'));
/** Un borrador recuperado ya no trae los códigos del catálogo: se conservan las marcas que tenía. */
function chartFor(
  lines: Parameters<typeof chartFromLines>[0],
  prior?: QuickConsultCommand['chart'],
) {
  const chart = chartFromLines(lines);
  return chart.dental.length || chart.endo.length ? chart : prior;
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
      account={recovering ? context.data : undefined}
    />
  );
}

function Workspace({
  current,
  onRecover,
  account,
}: {
  current?: ConsultContext;
  onRecover?: () => void;
  account?: ConsultContext;
}) {
  const online = useConnection();
  const qc = useQueryClient();
  const stored = useVaultStatus();
  const vaults = account
    ? stored.vaults.filter((row) => row.id === account.clinicId + '/' + account.memberId)
    : stored.vaults;
  const missing = stored.missing;
  const location = useLocation();
  const [selectedVault, setSelectedVault] = useState(current ? vaultId(current) : '');
  const [vault, setVault] = useState<OpenVault | null>(null);
  const [secret, setSecret] = useState('');
  const [password, setPassword] = useState('');
  const [recover, setRecover] = useState(false);
  const [enableRecovery, setEnableRecovery] = useState(false);
  const [biometric, setBiometric] = useState(false);
  const [retryAfter, setRetryAfter] = useState(0);
  const failures = useRef(0);
  const [pending, setPending] = useState(false);
  const unlocking = useRef(false);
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
    setSelectedVault((previous) => previous || vaults[0]?.id || '');
  }, [vaults]);
  useEffect(() => {
    let active = true;
    void hasPlatformAuthenticator()
      .then((supported) => {
        if (active) setBiometric(supported);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (location.hash === '#pendientes')
      document.getElementById(available ? 'pendientes' : 'desbloqueo')?.scrollIntoView();
  }, [location.key, location.hash, available]);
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
      const live = await api<ConsultContext>('/quick-consult/context', {
        signal: AbortSignal.timeout(12000),
      });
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
            signal: AbortSignal.timeout(15000),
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
              j.body.operationId === job.body.operationId
                ? {
                    ...j,
                    conflict:
                      e instanceof HttpError
                        ? errorText(e)
                        : 'No se pudo conectar. La consulta se conserva en este dispositivo y se reintentará.',
                    conflictCode: e.body.code,
                  }
                : j,
            ),
          }));
        }
      }
      failures.current = 0;
      setRetryAfter(0);
    } catch (e) {
      failures.current += 1;
      setRetryAfter(Date.now() + Math.min(120000, 2000 * 2 ** Math.min(failures.current - 1, 6)));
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
    const timer = window.setTimeout(() => void sync(), Math.max(0, retryAfter - Date.now()));
    return () => window.clearTimeout(timer);
  }, [sync, online, firstPending, retryAfter]);
  useEffect(() => {
    if (!firstPending || !available) return;
    void signalBackgroundSync().catch(() => undefined);
    const onWake = (event: MessageEvent) => {
      if (event.data?.type === 'SYNC_QUICK' && Date.now() >= retryAfter) void sync();
    };
    navigator.serviceWorker?.addEventListener('message', onWake);
    return () => navigator.serviceWorker?.removeEventListener('message', onWake);
  }, [sync, firstPending, available, retryAfter]);
  const selectedInfo = vaults.find((v) => v.id === selectedVault);
  useEffect(() => {
    if (current || !contents?.queue.length) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [current, contents?.queue.length]);
  const registered = !!selectedInfo;
  async function unlock(method: 'phrase' | 'recovery' | 'passkey') {
    if (unlocking.current) return;
    unlocking.current = true;
    setError('');
    setPending(true);
    try {
      if (!selectedVault || (!registered && !current))
        throw new Error('Seleccione un espacio local.');
      if (current && online && !registered) await prepareOfflineShell();
      const needsKey =
        !!(current || account) &&
        online &&
        (method === 'recovery' || enableRecovery || !registered);
      const recovery = needsKey
        ? await api<RecoveryKey>('/quick-consult/recovery', {
            method: 'POST',
            body: JSON.stringify({ password, legacy: !!account }),
          })
        : undefined;
      const opened = await openVault(
        selectedVault,
        method === 'passkey'
          ? { passkey: true }
          : method === 'recovery' && recovery
            ? { recovery, newPhrase: secret }
            : { phrase: secret, initial: current, recovery },
      );
      const items = current
        ? {
            context: current,
            patients: opened.contents.patients.map((p) =>
              current.canReadClinical ? p : { ...p, notes: [], alerts: [] },
            ),
            queue: [
              ...opened.contents.queue,
              ...(latest.current.contents?.queue ?? []).filter(
                (job) =>
                  !opened.contents.queue.some(
                    (old) => old.body.operationId === job.body.operationId,
                  ),
              ),
            ],
          }
        : opened.contents;
      const next = await writeVault(opened, items);
      latest.current = { vault: next, contents: next.contents };
      setVault(next);
      setSecret('');
      setPassword('');
      setRecover(false);
      setEnableRecovery(false);
      void navigator.storage?.persist?.().catch(() => undefined);
      if ((current || account) && online && registered)
        void prepareOfflineShell().catch(() => undefined);
      setNotice(
        method === 'recovery'
          ? 'Espacio recuperado. La nueva frase ya está activa.'
          : 'Espacio local desbloqueado.',
      );
    } catch (error) {
      setError(errorText(error));
    } finally {
      unlocking.current = false;
      setPending(false);
    }
  }

  async function activatePasskey() {
    const currentVault = latest.current.vault;
    if (!currentVault) return;
    setError('');
    setPending(true);
    try {
      const next = await enableVaultPasskey(currentVault);
      latest.current = { vault: next, contents: next.contents };
      setVault(next);
      setNotice('Desbloqueo del dispositivo activado.');
    } catch (error) {
      setError(errorText(error));
    } finally {
      setPending(false);
    }
  }

  async function dropAppointment(job: QueuedConsult) {
    const { appointment, ...body } = job.body;
    if (!appointment) return;
    if (body.patient.mode === 'existing' && !body.note && !body.quote) {
      setError('Agregue una evolución o un presupuesto para guardar la consulta sin cita.');
      return;
    }
    try {
      await change((data) => ({
        ...data,
        queue: data.queue.map((item) =>
          item.body.operationId === body.operationId ? { name: item.name, body } : item,
        ),
      }));
      setEdit(null);
      setFormKey((k) => k + 1);
      setRetryAfter(0);
      setNotice('La consulta se guardó sin cita.');
    } catch (error) {
      setError(errorText(error));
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
          <h1>Consulta rápida</h1>
          <p className="lead">Nota, presupuesto y próxima cita en un solo paso.</p>
        </div>
        {!current && (
          <span className={'badge ' + (online ? 'ok' : 'accent')}>
            {online ? 'Con conexión' : 'Sin conexión'}
          </span>
        )}
      </header>
      <Feedback error={error || undefined} success={notice || undefined} />
      {missing && (
        <p className="alert" role="alert">
          Este navegador indicaba que había consultas pendientes, pero el espacio local ya no está
          disponible.
        </p>
      )}
      {!current && online && (
        <a href="/consulta-rapida" className="back-link">
          Volver al panel e iniciar sesión
        </a>
      )}
      {!available ? (
        <details
          id="desbloqueo"
          className="card"
          open={!current || location.hash === '#pendientes' || undefined}
        >
          <summary>
            <strong>{current ? 'Usar sin internet' : 'Desbloquear consultas guardadas'}</strong>
          </summary>
          <p className="muted small">
            Guarda protegidas las fichas que elijas para atender si se cae la conexión. No borres
            los datos del navegador con consultas pendientes.
          </p>
          {current && vaults.some((v) => v.id === current.clinicId + '/' + current.memberId) && (
            <p>
              <button type="button" className="text-button" onClick={onRecover}>
                Recuperar consultas guardadas antes de asignar las sucursales
              </button>
            </p>
          )}
          <form
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              void unlock(recover ? 'recovery' : 'phrase');
            }}
          >
            {!current && (
              <Field label="Espacio de trabajo">
                <select
                  value={selectedVault}
                  onChange={(e) => {
                    setSelectedVault(e.target.value);
                    setSecret('');
                  }}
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
                recover
                  ? 'Nueva frase local (mínimo 12 caracteres)'
                  : registered
                    ? 'Frase de desbloqueo'
                    : 'Crear frase local (mínimo 12 caracteres)'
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
            {(current || account) && online && (!registered || recover || enableRecovery) && (
              <Field label="Contraseña de la cuenta">
                <input
                  required
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </Field>
            )}
            <div className="quick-action">
              <Button busy={pending} disabled={!current && !registered}>
                {recover
                  ? 'Recuperar consultas'
                  : registered
                    ? 'Desbloquear'
                    : 'Activar modo sin conexión'}
              </Button>
            </div>
          </form>
          <div className="row">
            {(current || account) && online && selectedInfo?.canRecover && (
              <button
                className="text-button"
                disabled={pending}
                onClick={() => {
                  setRecover(!recover);
                  setSecret('');
                  setPassword('');
                }}
              >
                {recover ? 'Usar la frase actual' : 'Olvidé mi frase'}
              </button>
            )}
            {(current || account) && online && registered && !recover && (
              <button
                className="text-button"
                disabled={pending}
                onClick={() => setEnableRecovery(!enableRecovery)}
              >
                {enableRecovery
                  ? 'Cancelar configuración'
                  : selectedInfo.canRecover
                    ? 'Actualizar recuperación con mi frase'
                    : 'Activar recuperación con mi frase actual'}
              </button>
            )}
            {selectedInfo?.hasPasskey && (
              <Button
                type="button"
                variant="ghost"
                busy={pending}
                onClick={() => void unlock('passkey')}
              >
                Desbloquear con el dispositivo
              </Button>
            )}
          </div>
        </details>
      ) : (
        <div className="quick-status">
          <div>
            <Icon name="shield" />
            <strong>Guardado local cifrado</strong>
            <span>{vault.info.label}</span>
          </div>
          {biometric && vault.info.canRecover && !vault.info.hasPasskey && (
            <Button
              variant="ghost"
              type="button"
              busy={pending}
              disabled={syncing}
              onClick={() => void activatePasskey()}
            >
              Activar huella o Face ID
            </Button>
          )}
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
          {!!contents.queue.length && (
            <section className="card" id="pendientes" aria-labelledby="pending-heading">
              <div className="page-head">
                <div>
                  <h2 id="pending-heading">Consultas pendientes</h2>
                  <p className="muted small">{contents.queue.length} pendientes</p>
                </div>
                <Button
                  variant="secondary"
                  busy={syncing}
                  disabled={!online || !firstPending}
                  onClick={() => void sync()}
                >
                  Sincronizar ahora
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
                        {j.body.appointment &&
                        [
                          'SCHEDULE_CONFLICT',
                          'ON_LEAVE',
                          'APPOINTMENT_EXPIRED',
                          'DOCTOR_UNAVAILABLE',
                          'CHAIR_INVALID',
                        ].includes(j.conflictCode ?? 'SCHEDULE_CONFLICT')
                          ? 'Elegir otra hora'
                          : 'Corregir consulta'}
                      </button>
                      {j.body.appointment &&
                        [
                          'SCHEDULE_CONFLICT',
                          'ON_LEAVE',
                          'APPOINTMENT_EXPIRED',
                          'DOCTOR_UNAVAILABLE',
                          'CHAIR_INVALID',
                        ].includes(j.conflictCode ?? 'SCHEDULE_CONFLICT') && (
                          <Button
                            type="button"
                            variant="ghost"
                            onClick={() => void dropAppointment(j)}
                          >
                            Guardar sin cita
                          </Button>
                        )}
                    </>
                  ) : (
                    <span className="badge accent">Pendiente</span>
                  )}
                </div>
              ))}
            </section>
          )}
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
  const [remove, setRemove] = useState<string | null>(null);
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
  // Un plan real suele tener varios tratamientos: cada línea con su pieza y cantidad.
  const [lines, setLines] = useState<
    {
      description: string;
      unitCents: number;
      quantity: number;
      tooth?: number;
      needsTooth?: boolean;
      /** Frase de la nota que originó la línea; se borra en cuanto el profesional la edita. */
      suggested?: string;
      /** Código del catálogo, para marcar la pieza en el odontograma. */
      code?: string;
      /** Frase original de la nota; se conserva para leer la cara dictada. */
      evidence?: string;
      /** La nota nombró una pieza inválida (p. ej. "pieza 6"): qué debe elegir el profesional. */
      ask?: string;
    }[]
  >(prior?.quote?.lines ?? []);
  // Por defecto las piezas del presupuesto quedan planificadas en el odontograma y el endodograma.
  const [markChart, setMarkChart] = useState(true);
  const planned = useMemo(
    () =>
      lines.flatMap((l) => {
        const condition = conditionForService(l.code);
        return l.tooth && condition
          ? [{ tooth: l.tooth, condition, state: 'PLANNED' as const }]
          : [];
      }),
    [lines],
  );
  const [noteText, setNoteText] = useState(prior?.note ?? '');
  // Sugerencias quitadas con la ✕: no vuelven aunque la nota las siga nombrando.
  const dismissed = useRef(new Set<string>());
  const lineKey = (l: { code?: string; tooth?: number; ask?: string }) =>
    (l.code ?? '') + ':' + (l.tooth ?? l.ask ?? '');
  // El presupuesto se arma solo mientras se escribe o dicta: las sugerencias sin tocar siguen a la
  // nota (aparecen y desaparecen con ella); una línea editada ya es del profesional y no se toca.
  useEffect(() => {
    if (!quote || !ctx.canNote) return;
    const timer = window.setTimeout(() => {
      const found = linesFromNote(noteText);
      setLines((all) => {
        const keep = all.filter(
          (l) => !l.suggested || found.some((f) => lineKey(f) === lineKey(l)),
        );
        const add = found.filter(
          (f) =>
            !dismissed.current.has(lineKey(f)) &&
            !keep.some(
              (l) =>
                lineKey(l) === lineKey(f) ||
                (l.description === f.description && l.tooth === f.tooth),
            ),
        );
        if (!add.length && keep.length === all.length) return all;
        return [
          ...keep,
          ...add.map((f) => ({
            description: f.description,
            unitCents: f.unitCents,
            quantity: f.quantity,
            tooth: f.tooth,
            needsTooth: f.needsTooth,
            suggested: f.evidence,
            evidence: f.evidence,
            ask: f.ask,
            code: f.code,
          })),
        ];
      });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [noteText, quote, ctx.canNote]);
  const suggestedCount = lines.filter((l) => l.suggested).length;
  const setLine = (i: number, change: Partial<(typeof lines)[number]>) =>
    setLines((all) => all.map((l, j) => (j === i ? { ...l, ...change } : l)));
  const total = lines.reduce((sum, l) => sum + l.unitCents * l.quantity, 0);
  const [minutes, setMinutes] = useState(prior?.appointment?.data.minutes ?? 30);
  const ownDoctor = ctx.selfSchedule
    ? { id: ctx.memberId, user: { fullName: ctx.userName } }
    : ctx.selfSchedule === undefined &&
        ctx.doctors.length === 1 &&
        ctx.doctors[0]?.id === ctx.memberId
      ? ctx.doctors[0]
      : undefined;
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving) return;
    setLocalError('');
    setSaving(true);
    const data = new FormData(e.currentTarget);
    const val = (k: string) => String(data.get(k) ?? '').trim();
    try {
      if (quote && !lines.length)
        throw new Error('Agregue al menos un tratamiento al presupuesto.');
      if (quote && lines.some((l) => !l.description.trim()))
        throw new Error('Escriba el nombre de cada tratamiento del presupuesto.');
      const noTooth = lines.find((l) => l.needsTooth && !l.tooth);
      if (quote && noTooth) throw new Error('Elija la pieza de ' + noTooth.description + '.');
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
        chart: quote && markChart && ctx.canNote ? chartFor(lines, prior?.chart) : undefined,
        quote: quote
          ? {
              title:
                prior?.quote?.title ??
                lines
                  .map((l) => l.description)
                  .join(' + ')
                  .slice(0, 160),
              validUntil: val('valid'),
              status: 'DRAFT',
              lines: lines.map(
                ({
                  needsTooth: _,
                  suggested: __,
                  code: ___,
                  evidence: ____,
                  ask: _____,
                  ...l
                }) => ({
                  ...l,
                  description: l.description.trim(),
                }),
              ),
            }
          : undefined,
        appointment: appointment
          ? {
              memberId: ownDoctor?.id ?? val('doctor'),
              data: {
                chairId: val('chair'),
                startsAt: siteInstant(
                  val('time').slice(0, 10),
                  val('time').slice(11, 16),
                  ctx.chairs.find((c) => c.id === val('chair'))?.site.timezone,
                ),
                status: 'SCHEDULED',
                reason: val('reason'),
                minutes,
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
          <h2>Paciente</h2>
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
                <span className="muted small">{fmtDate(patient.cachedAt)}</span>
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
                  <button type="button" className="link-btn" onClick={() => setRemove(patient.id)}>
                    Retirar copia local
                  </button>
                )}
                {remove && (
                  <Modal
                    title="Retirar la ficha de este dispositivo"
                    onClose={() => setRemove(null)}
                  >
                    <p>
                      La ficha dejará de estar disponible sin conexión en este navegador. Puedes
                      volver a prepararla desde la clínica.
                    </p>
                    <Button
                      variant="danger"
                      type="button"
                      onClick={() => {
                        const id = remove;
                        setRemove(null);
                        void removeCache(id).catch((error) => setLocalError(errorText(error)));
                      }}
                    >
                      Retirar copia local
                    </Button>
                  </Modal>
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
        <h2>Atención de hoy</h2>
        {ctx.canNote && <ClinicalNote initial={prior?.note} onTextChange={setNoteText} />}
        {(ctx.canQuote || ctx.canSchedule) && (
          <div className="chip-row" role="group" aria-label="Agregar a la consulta">
            {ctx.canQuote && (
              <button
                type="button"
                className="chip"
                aria-pressed={quote}
                onClick={() => setQuote(!quote)}
              >
                <Icon name="file" size={16} /> Presupuesto
              </button>
            )}
            {ctx.canSchedule && (
              <button
                type="button"
                className="chip"
                aria-pressed={appointment}
                onClick={() => setAppointment(!appointment)}
              >
                <Icon name="calendar" size={16} /> Próxima cita
              </button>
            )}
          </div>
        )}
        {ctx.canQuote && quote && (
          <div className="stack quote-lines">
            {ctx.canNote && (
              <p className="quote-suggest muted small" role="status">
                <Icon name="spark" size={16} />
                {suggestedCount
                  ? `${suggestedCount} ${suggestedCount === 1 ? 'tratamiento tomado' : 'tratamientos tomados'} de la nota. Revisa pieza, precio y cantidad antes de guardar.`
                  : noteText.trim()
                    ? 'La nota todavía no nombra tratamientos con pieza (p. ej. "resina en la 14"). También puedes elegirlos del catálogo.'
                    : 'Escribe o dicta la nota y el presupuesto se arma solo.'}
              </p>
            )}
            <Field label="Agregar tratamiento">
              <select
                value=""
                onChange={(event) => {
                  const s = SERVICE_CATALOG.find((item) => item.code === event.target.value);
                  if (s)
                    setLines((all) => [
                      ...all,
                      {
                        description: s.name,
                        unitCents: s.cents,
                        quantity: 1,
                        needsTooth: !!s.tooth,
                        code: s.code,
                      },
                    ]);
                }}
              >
                <option value="">Elegir del catálogo…</option>
                <ServiceOptions />
              </select>
            </Field>
            {lines.map((l, i) => (
              <div className="quote-line" key={i}>
                <div className="quote-line-main">
                  <input
                    aria-label={'Tratamiento ' + (i + 1)}
                    value={l.description}
                    maxLength={160}
                    onChange={(e) =>
                      setLine(i, { description: e.target.value, suggested: undefined })
                    }
                  />
                  {l.suggested && (
                    <small className="quote-why">
                      <span className="badge accent">Sugerido</span> «{l.suggested}»
                    </small>
                  )}
                  {l.ask && !l.tooth && <small className="quote-ask">{l.ask}</small>}
                </div>
                {l.needsTooth || l.tooth ? (
                  <select
                    aria-label={'Pieza de ' + l.description}
                    value={l.tooth ?? ''}
                    onChange={(e) => {
                      // Elegir la pieza la hace del profesional: la nota ya no la cambia ni la repone.
                      if (l.suggested) dismissed.current.add(lineKey(l));
                      setLine(i, {
                        tooth: e.target.value ? Number(e.target.value) : undefined,
                        suggested: undefined,
                        ask: undefined,
                      });
                    }}
                  >
                    <ToothOptions required={!!l.needsTooth} />
                  </select>
                ) : (
                  <span aria-hidden="true" />
                )}
                <span className="stepper">
                  <button
                    type="button"
                    aria-label={'Menos ' + l.description}
                    disabled={l.quantity <= 1}
                    onClick={() => setLine(i, { quantity: l.quantity - 1 })}
                  >
                    −
                  </button>
                  <span aria-label="Cantidad">{l.quantity}</span>
                  <button
                    type="button"
                    aria-label={'Más ' + l.description}
                    disabled={l.quantity >= 100}
                    onClick={() => setLine(i, { quantity: l.quantity + 1 })}
                  >
                    +
                  </button>
                </span>
                <label className="quote-price">
                  <span>$</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    aria-label={'Precio unitario de ' + (l.description || 'tratamiento')}
                    value={l.unitCents / 100}
                    onChange={(e) =>
                      setLine(i, {
                        unitCents: Math.max(0, Math.round(Number(e.target.value) * 100) || 0),
                        suggested: undefined,
                      })
                    }
                  />
                </label>
                <span className="quote-subtotal">{money(l.unitCents * l.quantity)}</span>
                <button
                  type="button"
                  className="link-btn"
                  aria-label={'Quitar ' + l.description}
                  onClick={() => {
                    if (l.code) dismissed.current.add(lineKey(l));
                    setLines((all) => all.filter((_, j) => j !== i));
                  }}
                >
                  <Icon name="close" size={16} />
                </button>
              </div>
            ))}
            <div className="quote-foot">
              <Field label="Válido hasta">
                <input
                  type="date"
                  name="valid"
                  required
                  defaultValue={prior?.quote?.validUntil ?? addDays(localDay(), 30)}
                />
              </Field>
              <strong>Total {money(total)}</strong>
            </div>
            {planned.length > 0 && (
              <section className="quote-preview" aria-label="Piezas del presupuesto">
                <h3>Piezas del presupuesto</h3>
                <Suspense fallback={<Skeleton label="Cargando vista 3D" rows={4} />}>
                  <Odontogram3D marks={planned} height={360} />
                </Suspense>
                {ctx.canNote && (
                  <label className="toggle">
                    <span>
                      Marcar en el odontograma y el endodograma al guardar
                      <small className="muted">
                        Quedan como planificados en la ficha, con la fecha de esta consulta.
                      </small>
                    </span>
                    <input
                      type="checkbox"
                      checked={markChart}
                      onChange={(e) => setMarkChart(e.target.checked)}
                    />
                  </label>
                )}
              </section>
            )}
          </div>
        )}
        {ctx.canSchedule && appointment && (
          <div className="form-grid">
            <Field label="Profesional">
              {ownDoctor ? (
                <select disabled value={ownDoctor.id}>
                  <option value={ownDoctor.id}>{ownDoctor.user.fullName}</option>
                </select>
              ) : (
                <select name="doctor" required defaultValue={prior?.appointment?.memberId ?? ''}>
                  <option value="">Seleccione</option>
                  {ctx.doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.user.fullName}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Sillón">
              <select name="chair" required defaultValue={prior?.appointment?.data.chairId ?? ''}>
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
            <Field label="Duración">
              <div className="chip-row" role="group" aria-label="Duración">
                {[15, 30, 45, 60, 90].map((m) => (
                  <button
                    type="button"
                    key={m}
                    className="chip"
                    aria-pressed={minutes === m}
                    onClick={() => setMinutes(m)}
                  >
                    {m} min
                  </button>
                ))}
              </div>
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
