import { useLayoutEffect, useRef, useState } from 'react';
import { PatientBrief } from '../components/PatientBrief';
import { DentalChart, EndoChart } from '../components/DentalChart';
import { Icon } from '../components/Icon';
import { Feedback, Modal, useRecords, Empty } from '../components/PracticeUI';
import { Quotes } from './Quotes';
import { ClinicalStudio } from '../components/ClinicalStudio';
import { QuickNotes } from './QuickConsult';
import { Referrals, Traceability } from './ClinicalOperations';
import { useParams, Link, useNavigate, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ALERT_TYPES } from '@dental/domain';
import { Button, Field } from '@dental/ui';
import { api, HttpError } from '../api';
import { can, fmtDate, fmtDay, useMe } from '../session';
import { ComboInput } from '../components/ComboInput';
import { OCCUPATIONS } from './Patients';
import type { Patient } from './Patients';

type Alert = {
  id: string;
  type: string;
  code: string | null;
  description: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  active: boolean;
  verifiedAt: string | null;
};
const TYPE_LABEL: Record<string, string> = {
  ALLERGY: 'Alergia',
  MEDICATION: 'Medicación',
  CONDITION: 'Condición',
  PREGNANCY: 'Embarazo',
  OTHER: 'Otra',
};
const SEV: Record<Alert['severity'], string> = { LOW: 'Baja', MEDIUM: 'Media', HIGH: 'Alta' };

export function PatientDetail() {
  const { id = '' } = useParams();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const identity = useMutation({
    mutationFn: (form: FormData) =>
      api<{ patientId: string }>(`/patients/${id}/verify-identity`, {
        method: 'POST',
        body: JSON.stringify({
          idType: form.get('idType'),
          idNumber: form.get('idNumber'),
          confirmed: form.has('confirmed'),
          linkExisting: form.has('linkExisting'),
        }),
      }),
    onSuccess: async (result) => {
      await qc.invalidateQueries({ queryKey: ['patient'] });
      await qc.invalidateQueries({ queryKey: ['patients'] });
      if (result.patientId !== id) navigate('/pacientes/' + result.patientId);
    },
  });
  // ?tab=estetica abre la ficha en esa pestaña (p. ej. desde el simulador de sonrisa).
  const [params] = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') ?? 'resumen');
  // Solo la primera vez el panel espera a que entren el encabezado y las pestañas.
  const [switched, setSwitched] = useState(false);
  const openTab = (key: string) => {
    setSwitched(true);
    setTab(key);
  };
  const tabsRef = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
  useLayoutEffect(() => {
    const bar = tabsRef.current;
    const line = bar?.querySelector<HTMLElement>('.tabs-indicator');
    const move = (animate: boolean) => {
      const active = bar?.querySelector<HTMLElement>('button.active');
      if (!line || !active) return;
      if (!animate) line.style.transition = 'none';
      line.style.width = active.offsetWidth + 'px';
      line.style.transform = `translateX(${active.offsetLeft}px)`;
      if (!animate) {
        void line.offsetWidth;
        line.style.transition = '';
      }
    };
    move(placed.current);
    placed.current = true;
    const onResize = () => move(false);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  });
  const [edit, setEdit] = useState(false);
  const patch = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api(`/patients/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['patient', id] });
      void qc.invalidateQueries({ queryKey: ['patients'] });
      setEdit(false);
    },
  });
  const p = useQuery({ queryKey: ['patient', id], queryFn: () => api<Patient>(`/patients/${id}`) });
  const clinical = can(me, 'patient:read_clinical');
  const alerts = useQuery({
    queryKey: ['alerts', id],
    queryFn: () => api<Alert[]>(`/patients/${id}/alerts`),
    enabled: clinical,
    retry: false,
  });
  const add = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api(`/patients/${id}/alerts`, { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['alerts', id] }),
  });
  if (p.isLoading) return <p>Cargando…</p>;
  if (p.error)
    return (
      <p className="alert">
        {p.error instanceof HttpError ? p.error.message : 'No se pudo cargar.'}
      </p>
    );
  const d = p.data!;
  return (
    <div className="stack patient-enter">
      <Link className="back-link" to="/pacientes">
        <Icon name="chevron" size={15} style={{ transform: 'rotate(180deg)' }} />
        Directorio de pacientes
      </Link>
      <div className="page-head">
        <div className="patient-hero">
          <span className="avatar">
            {d.firstName[0]}
            {d.lastName[0]}
          </span>
          <div>
            <h1>
              {d.firstName} {d.lastName}
            </h1>
            <p className="lead">
              {d.idType === 'PROVISIONAL' ? 'Identidad por revisar' : d.idType + ' ' + d.idNumber} ·{' '}
              <span className="badge ok">
                {d.status === 'PENDING_VERIFICATION'
                  ? 'Pendiente de verificación'
                  : d.status === 'ACTIVE'
                    ? 'Activo'
                    : d.status}
              </span>
            </p>
          </div>
        </div>
        {d.status === 'PENDING_VERIFICATION' && can(me, 'patient:write') && (
          <details className="card">
            <summary>Revisar identificación</summary>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                identity.mutate(new FormData(e.currentTarget));
              }}
            >
              <Field label="Documento presentado">
                <select
                  name="idType"
                  defaultValue={d.idType === 'PROVISIONAL' ? 'CEDULA' : d.idType}
                >
                  <option>CEDULA</option>
                  <option>PASAPORTE</option>
                  <option>RUC</option>
                </select>
              </Field>
              <Field label="Número verificado">
                <input
                  required
                  name="idNumber"
                  maxLength={20}
                  defaultValue={d.idType === 'PROVISIONAL' ? '' : d.idNumber}
                />
              </Field>
              <label>
                <input name="confirmed" type="checkbox" required /> Revisé el documento del
                paciente.
              </label>
              <label>
                <input name="linkExisting" type="checkbox" /> Verifiqué la ficha existente y
                autorizo vincular sus reservas.
              </label>
              <Button disabled={identity.isPending}>Confirmar identidad</Button>
              <Feedback error={identity.error} />
            </form>
          </details>
        )}
        <div className="page-actions">
          {can(me, 'patient:write') && (
            <Button variant="secondary" onClick={() => setEdit(true)}>
              Editar datos
            </Button>
          )}
          {can(me, 'schedule:write') && (
            <Link className="btn" to={`/agenda?nuevo=1&paciente=${id}`}>
              <Icon name="calendar" size={17} />
              Agendar cita
            </Link>
          )}
        </div>
      </div>
      {clinical && !!alerts.data?.some((a) => a.active) && (
        <div className="alert-chips" aria-label="Alertas clínicas">
          <Icon name="alert" size={17} />
          {alerts.data
            .filter((a) => a.active)
            .map((a) => (
              <button
                type="button"
                key={a.id}
                className={`badge ${a.severity === 'HIGH' ? 'bad' : 'warning'}`}
                title={a.description}
                onClick={() => openTab('resumen')}
              >
                {TYPE_LABEL[a.type]} · {a.description}
              </button>
            ))}
        </div>
      )}
      <div className="tabs has-indicator" ref={tabsRef}>
        {[
          ['resumen', 'Resumen'],
          ...(clinical
            ? [
                ['odontograma', 'Odontograma'],
                ['endodograma', 'Endodograma'],
                ['estetica', 'Estética y archivos'],
                ['interconsultas', 'Interconsultas'],
                ['historia', 'Evolución'],
              ]
            : []),
          ...(can(me, 'quote:write') ? [['presupuestos', 'Presupuestos']] : []),
          ...(can(me, 'traceability:write') ? [['trazabilidad', 'Trazabilidad']] : []),
        ].map(([key, label]) => (
          <button
            className={tab === key ? 'active' : ''}
            aria-current={tab === key ? 'true' : undefined}
            data-label={label}
            onClick={() => openTab(key!)}
            key={key}
          >
            {label}
          </button>
        ))}
        <span className="tabs-indicator" aria-hidden="true" />
      </div>
      <div
        className="patient-panel"
        key={tab}
        style={switched ? undefined : { animationDelay: 'calc(var(--duration-stagger) * 3)' }}
      >
        {tab === 'resumen' && (
          <>
            {clinical && <PatientBrief id={id} onOpen={openTab} />}

            <section className="card">
              <h2>Contacto</h2>
              <div className="contact-row">
                {d.phoneE164 ? (
                  <a className="btn secondary" href={'tel:' + d.phoneE164}>
                    <Icon name="phone" size={16} /> {d.phoneE164}
                  </a>
                ) : (
                  <span className="muted">Sin teléfono</span>
                )}
                {d.phoneE164 && d.whatsappOptIn && (
                  <a
                    className="btn secondary"
                    href={'https://wa.me/' + d.phoneE164.replace('+', '')}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Icon name="chat" size={16} /> WhatsApp
                  </a>
                )}
                {d.email && (
                  <a className="btn secondary" href={'mailto:' + d.email}>
                    <Icon name="mail" size={16} /> {d.email}
                  </a>
                )}
                {d.birthDate && <span className="badge">Nació el {fmtDay(d.birthDate)}</span>}
              </div>
              <details className="more-data">
                <summary>Más datos del paciente</summary>
                <dl className="kv">
                  <dt>Dirección</dt>
                  <dd>{d.address || 'Sin registrar'}</dd>
                  <dt>Ocupación</dt>
                  <dd>{d.occupation || 'Sin registrar'}</dd>
                  <dt>Emergencia</dt>
                  <dd>
                    {d.emergencyContact
                      ? `${d.emergencyContact.name} · ${d.emergencyContact.relationship} · ${d.emergencyContact.phone}`
                      : 'Sin registrar'}
                  </dd>
                  <dt>Representante</dt>
                  <dd>
                    {d.guardian ? `${d.guardian.name} · ${d.guardian.phone}` : 'No registrado'}
                  </dd>
                  <dt>Seguro / convenio</dt>
                  <dd>
                    {d.insurance
                      ? `${d.insurance.provider} · ${d.insurance.policy}`
                      : 'Sin registrar'}
                  </dd>
                  <dt>Origen</dt>
                  <dd>{d.referralSource || 'Sin registrar'}</dd>
                  <dt>WhatsApp</dt>
                  <dd>{d.whatsappOptIn ? 'Aceptó' : 'No'}</dd>
                  <dt>Marketing</dt>
                  <dd>{d.marketingOptIn ? 'Aceptó' : 'No'}</dd>
                </dl>
              </details>
            </section>
            <section className="card">
              <h2>Alertas clínicas</h2>
              <Feedback error={alerts.error ?? add.error} />
              {!clinical ? (
                <p className="alert">
                  Su rol no tiene acceso a datos clínicos. Si se intenta leerlos directamente por la
                  API, el sistema lo rechaza y lo registra en la auditoría.
                </p>
              ) : (
                <>
                  <p className="muted small">
                    <Icon name="shield" size={14} /> Cada vez que se abre esta sección, la lectura
                    queda registrada en la auditoría.
                  </p>
                  <ul className="plain-list">
                    {alerts.data?.map((a) => (
                      <li key={a.id} style={{ margin: '8px 0' }}>
                        <span className={`badge ${a.severity === 'HIGH' ? 'bad' : 'accent'}`}>
                          {TYPE_LABEL[a.type]} · {SEV[a.severity]}
                        </span>{' '}
                        {a.description} {a.code && <code>({a.code})</code>}
                        {a.verifiedAt && (
                          <span className="muted small"> — verificada {fmtDate(a.verifiedAt)}</span>
                        )}
                      </li>
                    ))}
                    {alerts.data?.length === 0 && (
                      <li className="muted">Sin alertas registradas.</li>
                    )}
                  </ul>
                  {can(me, 'clinical:write') && (
                    <details className="more-data">
                      <summary>
                        <Icon name="plus" size={15} /> Nueva alerta
                      </summary>
                      <form
                        className="row"
                        aria-label="Nueva alerta"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const f = new FormData(e.currentTarget);
                          add.mutate({
                            type: f.get('type'),
                            code: f.get('code') || undefined,
                            description: f.get('description'),
                            severity: f.get('severity'),
                          });
                          e.currentTarget.reset();
                        }}
                      >
                        <Field label="Tipo">
                          <select name="type">
                            {ALERT_TYPES.map((t) => (
                              <option key={t} value={t}>
                                {TYPE_LABEL[t]}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label="Descripción">
                          <input name="description" required placeholder="Ej.: toma warfarina" />
                        </Field>
                        <Field label="Código">
                          <input name="code" placeholder="ANTICOAGULANT" />
                        </Field>
                        <Field label="Severidad">
                          <select name="severity" defaultValue="MEDIUM">
                            <option value="LOW">Baja</option>
                            <option value="MEDIUM">Media</option>
                            <option value="HIGH">Alta</option>
                          </select>
                        </Field>
                        <Button type="submit">Agregar alerta</Button>
                      </form>
                    </details>
                  )}
                </>
              )}
            </section>
          </>
        )}
        {tab === 'odontograma' && clinical && <DentalChart patientId={id} />}
        {tab === 'endodograma' && clinical && <EndoChart patientId={id} />}
        {tab === 'estetica' && clinical && (
          <ClinicalStudio key={id} patientId={id} writable={can(me, 'clinical:write')} />
        )}
        {tab === 'presupuestos' && can(me, 'quote:write') && <Quotes patientId={id} />}
        {tab === 'interconsultas' && clinical && <Referrals patientId={id} />}
        {tab === 'trazabilidad' && can(me, 'traceability:write') && <Traceability patientId={id} />}
        {tab === 'historia' && clinical && <PatientHistory patientId={id} />}
      </div>
      {edit && (
        <Modal title="Editar datos del paciente" onClose={() => setEdit(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              patch.mutate({
                firstName: f.get('first'),
                lastName: f.get('last'),
                phone: f.get('phone') || undefined,
                email: f.get('email') || undefined,
                address: f.get('address'),
                occupation: f.get('occupation'),
                referralSource: d.referralSource ?? undefined,
              });
            }}
          >
            <div className="form-grid">
              <Field label="Nombres">
                <input name="first" defaultValue={d.firstName} required />
              </Field>
              <Field label="Apellidos">
                <input name="last" defaultValue={d.lastName} required />
              </Field>
              <Field label="Teléfono">
                <input name="phone" defaultValue={d.phoneE164 ?? ''} />
              </Field>
              <Field label="Correo">
                <input name="email" type="email" defaultValue={d.email ?? ''} />
              </Field>
              <Field label="Dirección">
                <input name="address" defaultValue={d.address ?? ''} />
              </Field>
              <Field label="Ocupación">
                <ComboInput
                  name="occupation"
                  defaultValue={d.occupation ?? ''}
                  placeholder="Elige o escribe"
                  options={OCCUPATIONS}
                />
              </Field>
            </div>
            <Feedback error={patch.error} />
            <div className="form-footer">
              <Button disabled={patch.isPending}>Guardar cambios</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

function PatientHistory({ patientId }: { patientId: string }) {
  const dental = useRecords('DENTAL', patientId);
  const endo = useRecords('ENDO', patientId);
  const referrals = useRecords('REFERRAL', patientId);
  const items = [
    ...(dental.data ?? []).map((r) => ({
      id: r.id,
      at: r.updatedAt,
      title: `Pieza ${r.data.tooth} · ${r.data.condition}`,
      text: r.data.notes,
      version: r.version,
    })),
    ...(endo.data ?? []).map((r) => ({
      id: r.id,
      at: r.updatedAt,
      title: `Endodoncia · Pieza ${r.data.tooth}`,
      text: r.data.diagnosis + ' · ' + r.data.notes,
      version: r.version,
    })),
    ...(referrals.data ?? []).map((r) => ({
      id: r.id,
      at: r.updatedAt,
      title: `Interconsulta · ${r.data.specialty}`,
      text: r.data.response || r.data.reason,
      version: r.version,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  return (
    <section className="card">
      <h2>Evolución del paciente</h2>
      <QuickNotes patientId={patientId} />
      <p className="muted small">
        Estado más reciente de cada registro. Las modificaciones previas y su autor se conservan en
        Auditoría.
      </p>
      <Feedback error={dental.error ?? endo.error ?? referrals.error} />
      {items.map((r) => (
        <article className="timeline-item" key={r.id}>
          <time>
            {fmtDate(r.at)} · v{r.version}
          </time>
          <h3>{r.title}</h3>
          <p className="small muted">{r.text || 'Sin observaciones'}</p>
        </article>
      ))}
      {!items.length && (
        <Empty
          title="Sin hallazgos ni interconsultas registrados"
          text="Los hallazgos, tratamientos y respuestas de especialistas aparecerán en esta línea de tiempo."
        />
      )}
    </section>
  );
}
