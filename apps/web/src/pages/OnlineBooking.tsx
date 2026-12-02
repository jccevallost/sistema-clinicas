import { VerifyBookingPhone } from '../components/VerifyBookingPhone';
import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router';
import { Button, Field } from '@dental/ui';
import { addDays, localDay, MAX_CLINICAL_FILE } from '@dental/shared';
import { Feedback, Status } from '../components/PracticeUI';
import { Icon } from '../components/Icon';
import { dateLabel, timeLabel } from '../practice';
import './contact.css';

type Slot = {
  chairId: string;
  siteId: string;
  timezone: string;
  memberId: string;
  doctor: string;
  site: string;
  startsAt: string;
  minutes: number;
};
type Managed = {
  timezone: string;
  startsAt: string;
  minutes: number;
  version: number;
  status: string;
  open: boolean;
  token?: string;
};
async function publicRequest<T>(clinicId: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch('/api/v1/booking/public/' + encodeURIComponent(clinicId) + path, {
    method: body ? 'POST' : 'GET',
    credentials: 'omit',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const v = await r.json().catch(() => ({}));
  if (!r.ok)
    throw new Error(
      [v.message ?? 'No se pudo conectar con la clínica.', ...Object.values(v.fields ?? {})].join(
        ' · ',
      ),
    );
  return v as T;
}
function PatientDocument({ clinicId, token }: { clinicId: string; token: string }) {
  const upload = useMutation({
    mutationFn: async (f: FormData) => {
      const file = f.get('file');
      if (!(file instanceof File) || file.size > MAX_CLINICAL_FILE)
        throw new Error('Elija un PDF de hasta 8 MB.');
      f.set('token', token);
      const response = await fetch('/api/v1/booking/public/' + clinicId + '/document', {
        method: 'POST',
        body: f,
        credentials: 'omit',
      });
      if (!response.ok) {
        const b = await response.json().catch(() => ({}));
        throw new Error(b.message ?? 'No se pudo entregar el documento.');
      }
    },
  });
  return (
    <details className="patient-document">
      <summary>Entregar un documento firmado</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          upload.mutate(new FormData(e.currentTarget));
        }}
      >
        <Field label="Nombre del documento">
          <input name="title" minLength={2} maxLength={100} required />
        </Field>
        <div className="form-grid">
          <Field label="Nombre del firmante">
            <input name="signer" minLength={2} maxLength={150} required />
          </Field>
          <Field label="Fecha de firma">
            <input type="date" name="signedOn" max={localDay()} required />
          </Field>
        </div>
        <Field label="PDF firmado (hasta 8 MB)">
          <input name="file" type="file" accept="application/pdf" required />
        </Field>
        <Button disabled={upload.isPending}>Entregar PDF a la clínica</Button>
        <Feedback
          error={upload.error}
          success={upload.isSuccess ? 'Documento recibido en tu ficha.' : undefined}
        />
      </form>
    </details>
  );
}
export function OnlineBooking() {
  const { clinicId = '' } = useParams();
  const [params] = useSearchParams();
  const adTags = Object.fromEntries(
    [...params].filter(([k]) =>
      [
        'utm_source',
        'utm_medium',
        'utm_campaign',
        'utm_id',
        'utm_content',
        'utm_term',
        'gclid',
        'gbraid',
        'wbraid',
        'fbclid',
        'ttclid',
        'ctwa_clid',
        'ad_id',
        'source_id',
      ].includes(k),
    ),
  );
  const fragment = new URLSearchParams(location.hash.slice(1));
  const [token, setToken] = useState(fragment.get('c') ?? ''),
    [invitation] = useState(fragment.get('i') ?? '');
  const [day, setDay] = useState(params.get('day') ?? localDay()),
    [member, setMember] = useState(params.get('member') ?? '');
  const [chosen, setChosen] = useState(params.get('time') ?? ''),
    [moving, setMoving] = useState(false);
  const [measureChat, setMeasureChat] = useState(false),
    [site, setSite] = useState('');
  const chat = useMutation({
    mutationFn: () =>
      publicRequest<{ url: string }>(clinicId, '/chat', {
        tags: adTags,
        measure: measureChat,
        siteId: selected?.siteId,
      }),
    onSuccess: (r) => {
      window.location.assign(r.url);
    },
  });
  const [requestId, setRequestId] = useState(() => crypto.randomUUID()),
    [copied, setCopied] = useState(false);
  const info = useQuery({
    queryKey: ['booking-online', clinicId, day],
    queryFn: () =>
      publicRequest<{ name: string; chatAvailable: boolean; slots: Slot[] }>(
        clinicId,
        '?day=' + encodeURIComponent(day),
      ),
    retry: false,
  });
  const managed = useQuery({
    queryKey: ['booking-manage', clinicId, token],
    queryFn: () => publicRequest<Managed>(clinicId, '/manage', { action: 'view', token }),
    enabled: !!token,
    retry: false,
  });
  const alternatives = useQuery({
    queryKey: ['booking-options', clinicId, token, day],
    queryFn: () =>
      publicRequest<{ slots: Slot[] }>(clinicId, '/manage', { action: 'slots', token, date: day }),
    enabled: !!token && moving,
    retry: false,
  });
  const slots = (moving ? alternatives.data?.slots : info.data?.slots) ?? [],
    filtered = slots.filter(
      (s) => moving || ((!member || s.memberId === member) && (!site || s.site === site)),
    ),
    sites = [...new Set(slots.map((s) => s.site))],
    zones = new Set(filtered.map((s) => s.timezone));
  const selected = filtered.find(
    (s) =>
      (s.chairId + s.startsAt === chosen || s.startsAt === chosen) &&
      (moving || !member || member === s.memberId),
  );
  function useToken(t: string) {
    history.replaceState(null, '', location.pathname + '#c=' + t);
    setToken(t);
  }
  const [phoneProof, setPhoneProof] = useState({ verification: '', phone: '' });
  const reserve = useMutation({
    mutationFn: (form: FormData) =>
      publicRequest<{ token: string }>(clinicId, '/reserve', {
        ...phoneProof,
        requestId,
        memberId: selected?.memberId,
        siteId: selected?.siteId,
        startsAt: selected?.startsAt,
        reason: form.get('reason'),
        consent: form.has('consent'),
        whatsappOptIn: form.has('whatsappOptIn'),
        measure: form.has('measure'),
        ...(form.has('measure') ? { adTags, touch: params.get('ref') ?? undefined } : {}),
        ...(invitation
          ? { invitation }
          : {
              patient: {
                firstName: form.get('firstName'),
                lastName: form.get('lastName'),
                phone: phoneProof.phone,
                idType: form.get('idType'),
                idNumber: form.get('idNumber'),
              },
            }),
      }),
    onSuccess: (res) => useToken(res.token),
    onError: () => {
      void info.refetch();
    },
  });
  const change = useMutation({
    mutationFn: (action: 'confirm' | 'move') =>
      publicRequest<Managed>(clinicId, '/manage', {
        action,
        token,
        version: managed.data?.version,
        ...(action === 'move' ? { startsAt: selected?.startsAt } : {}),
      }),
    onSuccess: (res) => {
      if (res.token) useToken(res.token);
      setMoving(false);
      void managed.refetch();
    },
    onError: () => {
      void managed.refetch();
      void alternatives.refetch();
    },
  });
  const availableDay = (
    <>
      <div className="form-grid booking-filters">
        <Field label="Fecha de atención">
          <input
            type="date"
            min={localDay()}
            max={addDays(localDay(), 90)}
            value={day}
            onChange={(e) => {
              if (e.target.value) {
                setDay(e.target.value);
                setChosen('');
              }
            }}
          />
        </Field>
        {!moving && sites.length > 1 && (
          <Field label="Sucursal">
            <select
              value={site}
              onChange={(e) => {
                setSite(e.target.value);
                setChosen('');
              }}
            >
              <option value="">Todas las sucursales</option>
              {sites.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </Field>
        )}
        {!moving && (
          <Field label="Profesional">
            <select
              value={member}
              onChange={(e) => {
                setMember(e.target.value);
                setChosen('');
              }}
            >
              <option value="">Cualquier profesional</option>
              {Array.from(new Map(slots.map((s) => [s.memberId, s.doctor])).entries()).map(
                ([id, name]) => (
                  <option value={id} key={id}>
                    {name}
                  </option>
                ),
              )}
            </select>
          </Field>
        )}
      </div>
      {zones.size > 1 && (
        <p className="muted small">Cada horario está en la hora local de su sucursal.</p>
      )}
      <div className="slot-picker">
        {filtered.map((s) => (
          <button
            type="button"
            className={s === selected ? 'slot chosen' : 'slot'}
            key={s.memberId + s.chairId + s.startsAt}
            aria-pressed={s === selected}
            onClick={() => {
              setChosen(s.chairId + s.startsAt);
              setMember(s.memberId);
              setRequestId(crypto.randomUUID());
            }}
          >
            <strong>{timeLabel(s.startsAt, s.timezone)}</strong>
            <small>
              {s.doctor} · {s.minutes} min
            </small>
            {(!site || sites.length < 2) && <small>{s.site}</small>}
          </button>
        ))}
      </div>
      {!filtered.length && (
        <p role="status" className="note">
          {info.isFetching || alternatives.isFetching
            ? 'Buscando horarios disponibles…'
            : 'Sin horarios publicados para esta fecha. Prueba otro día o comunícate con recepción.'}
        </p>
      )}
    </>
  );
  return (
    <main className="booking-shell">
      <section className="booking-heading">
        <span className="brand-symbol">
          <Icon name="tooth" size={28} />
        </span>
        <div>
          <p className="booking-clinic">{info.data?.name ?? 'Agenda de pacientes'}</p>
          <h1>{token ? 'Gestiona tu cita' : 'Reserva tu cita'}</h1>
        </div>
      </section>
      <div className="card booking-card">
        <Feedback
          error={
            info.error ??
            managed.error ??
            alternatives.error ??
            change.error ??
            reserve.error ??
            chat.error
          }
        />
        {token ? (
          managed.data && (
            <>
              <Status value={managed.data.status} />
              <h2>
                {dateLabel(localDay(new Date(managed.data.startsAt), managed.data.timezone))} ·{' '}
                {timeLabel(managed.data.startsAt, managed.data.timezone)}
              </h2>
              <p>{managed.data.minutes} minutos · Ecuador continental</p>
              <p className="note">Guarda tu enlace privado para volver a esta cita.</p>
              <div className="page-actions">
                <Button
                  variant="secondary"
                  onClick={() => {
                    void navigator.clipboard
                      .writeText(location.href)
                      .then(() => setCopied(true))
                      .catch(() => setCopied(false));
                  }}
                >
                  {copied ? 'Enlace copiado' : 'Copiar mi enlace'}
                </Button>
                {managed.data.open && managed.data.status === 'SCHEDULED' && (
                  <Button disabled={change.isPending} onClick={() => change.mutate('confirm')}>
                    Confirmar asistencia
                  </Button>
                )}
                {managed.data.open && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setMoving(!moving);
                      setChosen('');
                    }}
                  >
                    {moving ? 'Conservar mi hora' : 'Buscar otra hora'}
                  </Button>
                )}
              </div>
              {managed.data.open && <PatientDocument clinicId={clinicId} token={token} />}{' '}
              {moving && (
                <section>
                  <h2>Horarios alternativos</h2>
                  <p>Conservas tu profesional y la duración de tu cita.</p>
                  {availableDay}
                  <Button
                    disabled={!selected || change.isPending}
                    onClick={() => change.mutate('move')}
                  >
                    Confirmar nuevo horario
                  </Button>
                </section>
              )}
            </>
          )
        ) : (
          <>
            <h2>Elige tu horario</h2>
            {availableDay}
            {info.data?.chatAvailable && (
              <div className="note">
                <div>
                  <Button
                    variant="secondary"
                    onClick={() => chat.mutate()}
                    disabled={chat.isPending}
                  >
                    Consultar por WhatsApp
                  </Button>
                  {Object.keys(adTags).length > 0 && (
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={measureChat}
                        onChange={(e) => setMeasureChat(e.target.checked)}
                      />{' '}
                      Permito identificar la campaña que originó este chat.
                    </label>
                  )}
                </div>
              </div>
            )}
            {selected && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  reserve.mutate(new FormData(e.currentTarget));
                }}
              >
                <hr />
                <h2>Completa la reserva</h2>
                <p>
                  {dateLabel(day)} · {timeLabel(selected.startsAt, selected.timezone)} ·{' '}
                  {selected.doctor}
                </p>
                <div className="form-grid">
                  {!invitation && (
                    <>
                      <Field label="Nombres">
                        <input name="firstName" required autoComplete="given-name" maxLength={80} />
                      </Field>
                      <Field label="Apellidos">
                        <input name="lastName" autoComplete="family-name" required maxLength={80} />
                      </Field>
                      <Field label="Tipo de identificación">
                        <select name="idType">
                          <option value="CEDULA">Cédula</option>
                          <option value="PASAPORTE">Pasaporte</option>
                        </select>
                      </Field>
                      <Field label="N.º de identificación">
                        <input name="idNumber" minLength={3} maxLength={20} required />
                      </Field>
                    </>
                  )}
                  <Field label="Motivo">
                    <select name="reason">
                      {[
                        'Primera visita',
                        'Control',
                        'Consulta dental',
                        'Profilaxis',
                        'Ortodoncia',
                      ].map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </Field>
                </div>
                <VerifyBookingPhone
                  siteId={selected?.siteId}
                  initialPhone={phoneProof.phone}
                  request={(path, body) => publicRequest(clinicId, path, body)}
                  verified={!!phoneProof.verification}
                  onVerified={(verification, phone) => setPhoneProof({ verification, phone })}
                />
                <label className="check">
                  <input type="checkbox" name="consent" required /> Autorizo a la clínica a usar
                  estos datos para gestionar mi cita.
                </label>
                {!invitation && (
                  <label className="check">
                    <input type="checkbox" name="whatsappOptIn" /> Si soy paciente nuevo, autorizo
                    recordatorios de mis citas por WhatsApp. Si ya tengo ficha, se usará mi
                    preferencia registrada.
                  </label>
                )}
                {(Object.keys(adTags).length > 0 || params.has('ref')) && (
                  <label className="check">
                    <input type="checkbox" name="measure" /> Permito asociar mi reserva a la campaña
                    por la que llegué.
                  </label>
                )}
                <div className="form-footer">
                  <Button disabled={reserve.isPending || !phoneProof.verification}>
                    Reservar este horario
                  </Button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </main>
  );
}
