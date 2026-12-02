import { useState } from 'react';
import { Icon } from '../components/Icon';
import { Modal, Feedback } from '../components/PracticeUI';
import { useSearchParams, Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Field, Skeleton } from '@dental/ui';
import { normalizeEcuadorPhone, validateCedula, validateRuc } from '@dental/shared';
import { api, HttpError } from '../api';
import { can, useMe } from '../session';
import { ComboInput } from '../components/ComboInput';

export type Patient = {
  sex?: string;
  address?: string;
  occupation?: string;
  emergencyContact?: { name: string; relationship: string; phone: string };
  guardian?: { name: string; relationship: string; phone: string };
  insurance?: { provider: string; policy: string };
  referralSource?: string;
  id: string;
  idType: string;
  idNumber: string;
  firstName: string;
  lastName: string;
  phoneE164: string | null;
  email: string | null;
  whatsappOptIn: boolean;
  marketingOptIn: boolean;
  status: string;
  birthDate: string | null;
};

function idHint(type: string, value: string) {
  if (!value) return null;
  if (type === 'CEDULA') {
    const r = validateCedula(value);
    return r.valid ? { ok: true, text: 'Cédula válida' } : { ok: false, text: r.reason };
  }
  if (type === 'RUC') {
    const r = validateRuc(value, { strictSocietyChecksum: false });
    return r.valid
      ? {
          ok: true,
          text: `RUC válido (${r.type === 'NATURAL' ? 'persona natural' : r.type === 'PUBLIC' ? 'sector público' : 'sociedad'})`,
        }
      : { ok: false, text: r.reason };
  }
  return null;
}

const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const THIS_YEAR = new Date().getFullYear();
const RELATIONS = [
  'Madre',
  'Padre',
  'Cónyuge o pareja',
  'Hijo/a',
  'Hermano/a',
  'Abuelo/a',
  'Otro familiar',
  'Amigo/a',
];
const ID_TYPES = [
  ['CEDULA', 'Cédula'],
  ['RUC', 'RUC'],
  ['PASAPORTE', 'Pasaporte'],
] as const;
export const OCCUPATIONS = ['Estudiante', 'Empleado/a', 'Independiente', 'Jubilado/a', 'Ama de casa'];
const INSURERS = [
  'Particular',
  'IESS',
  'ISSFA',
  'ISSPOL',
  'Salud S.A.',
  'Ecuasanitas',
  'BMI',
  'Bupa',
  'Confiamed',
];
const SEXES = [
  ['', 'Sin especificar'],
  ['F', 'Femenino'],
  ['M', 'Masculino'],
  ['X', 'Otro'],
] as const;

export function Patients() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [showForm, setShowForm] = useState(false);
  const [idType, setIdType] = useState('CEDULA');
  const [idNumber, setIdNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [birth, setBirth] = useState({ d: '', m: '', y: '' });
  const [sex, setSex] = useState('');
  const monthDays = birth.y && birth.m ? new Date(+birth.y, +birth.m, 0).getDate() : 31;
  const birthDate =
    birth.d && birth.m && birth.y && +birth.d <= monthDays
      ? `${birth.y}-${birth.m.padStart(2, '0')}-${birth.d.padStart(2, '0')}`
      : '';
  const now = new Date();
  const age = birthDate
    ? now.getFullYear() -
      +birth.y -
      (now.getMonth() + 1 < +birth.m ||
      (now.getMonth() + 1 === +birth.m && now.getDate() < +birth.d)
        ? 1
        : 0)
    : null;
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const fieldError = (name: string) => fields[name];
  const list = useQuery({
    queryKey: ['patients', q],
    queryFn: () => api<Patient[]>(`/patients?q=${encodeURIComponent(q)}`),
  });
  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<Patient & { warnings: string[] }>('/patients', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    onSuccess: (p) => {
      setResult({
        ok: true,
        text: `Paciente ${p.firstName} ${p.lastName} creado.${p.warnings.includes('POSSIBLE_DUPLICATE') ? ' Atención: hay otro paciente con el mismo apellido y teléfono.' : ''}`,
      });
      setShowForm(false);
      setIdNumber('');
      setBirth({ d: '', m: '', y: '' });
      setSex('');
      setPhone('');
      void qc.invalidateQueries({ queryKey: ['patients'] });
    },
    onError: (e: unknown) => {
      setFields(e instanceof HttpError ? (e.body.fields ?? {}) : {});
      setResult({
        ok: false,
        text:
          e instanceof HttpError
            ? `${e.message}${e.body.fields ? ' ' + Object.values(e.body.fields).join(' · ') : ''}`
            : 'No se pudo crear.',
      });
    },
  });
  const hint = idHint(idType, idNumber);
  const phoneNorm = phone ? normalizeEcuadorPhone(phone) : null;

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    create.mutate({
      idType,
      idNumber,
      firstName: f.get('firstName'),
      lastName: f.get('lastName'),
      ...(phone ? { phone } : {}),
      ...(f.get('email') ? { email: f.get('email') } : {}),
      ...(birthDate ? { birthDate } : {}),
      whatsappOptIn: f.get('whatsapp') === 'on',
      marketingOptIn: f.get('marketing') === 'on',
      dataOptIn: f.get('dataConsent') === 'on',
      sex: sex || undefined,
      address: f.get('address') || undefined,
      occupation: f.get('occupation') || undefined,
      referralSource: f.get('source') || undefined,
      ...(f.get('emergencyName')
        ? {
            emergencyContact: {
              name: f.get('emergencyName'),
              relationship: f.get('emergencyRelationship'),
              phone: f.get('emergencyPhone'),
            },
          }
        : {}),
      ...(f.get('guardianName')
        ? {
            guardian: {
              name: f.get('guardianName'),
              relationship: f.get('guardianRelationship'),
              phone: f.get('guardianPhone'),
            },
          }
        : {}),
      ...(f.get('insurance')
        ? { insurance: { provider: f.get('insurance'), policy: f.get('policy') } }
        : {}),
    });
  }

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Pacientes</h1>
          <p className="lead">Busca un paciente o registra uno nuevo.</p>
        </div>
        {can(me, 'patient:write') && (
          <Button onClick={() => setShowForm((s) => !s)}>
            <Icon name="plus" size={18} />
            Nuevo paciente
          </Button>
        )}
      </div>
      {result && (
        <p className={result.ok ? 'ok-box' : 'alert'} role="status">
          {result.text}
        </p>
      )}
      {showForm && (
        <Modal title="Nuevo paciente" onClose={() => setShowForm(false)} wide>
          <form
            onSubmit={(event) => {
              setFields({});
              submit(event);
            }}
            aria-label="Nuevo paciente"
          >
            <h3>Identificación y datos personales</h3>
            <div className="choice-field" role="group" aria-labelledby="new-patient-idtype">
              <span id="new-patient-idtype">Tipo de identificación</span>
              <div className="chip-row">
                {ID_TYPES.map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className="chip"
                    aria-pressed={idType === value}
                    onClick={() => setIdType(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="row">
              <Field label="Número" error={fieldError('idNumber')}>
                <input
                  value={idNumber}
                  onChange={(e) => setIdNumber(e.target.value)}
                  required
                  inputMode={idType === 'PASAPORTE' ? 'text' : 'numeric'}
                />
              </Field>
            </div>
            {hint && (
              <p className={hint.ok ? 'badge ok' : 'badge bad'} aria-live="polite">
                {hint.text}
              </p>
            )}
            <div className="row">
              <Field label="Nombres" error={fieldError('firstName')}>
                <input name="firstName" required />
              </Field>
              <Field label="Apellidos" error={fieldError('lastName')}>
                <input name="lastName" required />
              </Field>
            </div>
            <div className="row">
              <Field
                label={'Fecha de nacimiento' + (age !== null ? ` · ${age} años` : '')}
                error={fieldError('birthDate')}
              >
                <div className="birth-picker">
                  <select
                    aria-label="Día de nacimiento"
                    value={birth.d}
                    onChange={(e) => setBirth({ ...birth, d: e.target.value })}
                  >
                    <option value="">Día</option>
                    {Array.from({ length: monthDays }, (_, i) => (
                      <option key={i} value={i + 1}>
                        {i + 1}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Mes de nacimiento"
                    value={birth.m}
                    onChange={(e) => setBirth({ ...birth, m: e.target.value })}
                  >
                    <option value="">Mes</option>
                    {MONTHS.map((m, i) => (
                      <option key={m} value={i + 1}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Año de nacimiento"
                    value={birth.y}
                    onChange={(e) => setBirth({ ...birth, y: e.target.value })}
                  >
                    <option value="">Año</option>
                    {Array.from({ length: 111 }, (_, i) => THIS_YEAR - i).map((y) => (
                      <option key={y}>{y}</option>
                    ))}
                  </select>
                </div>
              </Field>
            </div>
            <div className="choice-field" role="group" aria-labelledby="new-patient-sex">
              <span id="new-patient-sex">Género</span>
              <div className="chip-row">
                {SEXES.map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className="chip"
                    aria-pressed={sex === value}
                    onClick={() => setSex(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="row">
              <Field label="Teléfono (WhatsApp)" error={fieldError('phone')}>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="099 123 4567"
                  inputMode="tel"
                />
              </Field>
              <Field label="Correo" error={fieldError('email')}>
                <input name="email" type="email" />
              </Field>
            </div>
            {phone && (
              <p className={phoneNorm ? 'badge ok' : 'badge bad'} aria-live="polite">
                {phoneNorm
                  ? `Se guardará como ${phoneNorm.e164} (${phoneNorm.type === 'MOBILE' ? 'móvil' : 'fijo'})`
                  : 'Teléfono de Ecuador inválido'}
              </p>
            )}
            <div className="form-section">
              <h3>Contacto y contexto del paciente</h3>
              <div className="form-grid">
                <Field label="Dirección">
                  <input name="address" autoComplete="street-address" />
                </Field>
                <Field label="Ocupación">
                  <ComboInput
                    name="occupation"
                    placeholder="Elige o escribe"
                    options={OCCUPATIONS}
                  />
                </Field>
                <Field label="Aseguradora / convenio">
                  <ComboInput
                    name="insurance"
                    placeholder="Particular si no tiene"
                    options={INSURERS}
                  />
                </Field>
                <Field label="Póliza / afiliación">
                  <input name="policy" placeholder="Ej. 0012345 · N/A si no tiene" maxLength={60} />
                </Field>
                <Field label="¿Cómo conoció la clínica?">
                  <select name="source">
                    <option value="">Sin registrar</option>
                    <option>Recomendación</option>
                    <option>Redes sociales</option>
                    <option>Buscador web</option>
                    <option>Convenio</option>
                    <option>Otro</option>
                  </select>
                </Field>
              </div>
            </div>
            <div className="form-section">
              <h3>Contacto de emergencia</h3>
              <div className="form-grid">
                <Field label="Nombre del contacto">
                  <input name="emergencyName" />
                </Field>
                <Field label="Parentesco del contacto">
                  <select name="emergencyRelationship" defaultValue="">
                    <option value="" disabled>
                      Elegir…
                    </option>
                    {RELATIONS.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Teléfono de emergencia">
                  <input name="emergencyPhone" type="tel" placeholder="099 123 4567" />
                </Field>
              </div>
            </div>
            <details className="form-section" open={age !== null && age < 18}>
              <summary>
                Representante del paciente
                {age !== null && age < 18
                  ? ' · obligatorio, es menor de edad'
                  : ' (si corresponde)'}
              </summary>
              <div className="form-grid" style={{ marginTop: 18 }}>
                <Field label="Nombre del representante">
                  <input name="guardianName" />
                </Field>
                <Field label="Relación con el paciente">
                  <select name="guardianRelationship" defaultValue="">
                    <option value="" disabled>
                      Elegir…
                    </option>
                    {['Madre', 'Padre', 'Tutor legal', 'Abuelo/a', 'Otro familiar'].map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Teléfono del representante">
                  <input name="guardianPhone" type="tel" />
                </Field>
              </div>
            </details>
            <div className="form-section">
              <h3>Consentimientos</h3>
              {(
                [
                  [
                    'dataConsent',
                    'Acepta el tratamiento de sus datos personales',
                    'Requerido por la LOPDP',
                  ],
                  [
                    'whatsapp',
                    'Acepta recibir mensajes por WhatsApp',
                    'Recordatorios de citas y seguimiento',
                  ],
                  ['marketing', 'Acepta recibir promociones', 'Opcional, se pide por separado'],
                ] as const
              ).map(([name, label, help]) => (
                <label key={name} className="toggle">
                  <span>
                    <strong>{label}</strong>
                    <div className="muted small">{help}</div>
                  </span>
                  <input type="checkbox" name={name} />
                </label>
              ))}
            </div>
            <Feedback error={create.error} />
            <div className="form-footer">
              <Button type="button" variant="secondary" onClick={() => setShowForm(false)}>
                Cancelar
              </Button>
              <Button type="submit" busy={create.isPending}>
                Guardar paciente
              </Button>
            </div>
          </form>
        </Modal>
      )}
      <div className="card table-card">
        <div className="table-toolbar">
          <div style={{ width: 360, maxWidth: '100%' }}>
            <Field label="Buscar">
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Nombre, cédula o teléfono"
              />
            </Field>
          </div>
          {list.data && (
            <span className="muted tiny">{list.data.length} pacientes en esta vista</span>
          )}
        </div>
        <Feedback error={list.error} />
        {list.isLoading ? (
          <Skeleton label="Cargando pacientes" />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Paciente</th>
                  <th>Identificación</th>
                  <th>Teléfono</th>
                  <th>Consentimientos</th>
                </tr>
              </thead>
              <tbody>
                {list.data?.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div className="patient-cell">
                        <span className="avatar">
                          {p.firstName[0]}
                          {p.lastName[0]}
                        </span>
                        <div>
                          <Link to={`/pacientes/${p.id}`}>
                            {p.lastName}, {p.firstName}
                          </Link>
                          <div className="muted">{p.email ?? 'Sin correo registrado'}</div>
                        </div>
                      </div>
                    </td>
                    <td className="mono">
                      {p.idType === 'PROVISIONAL'
                        ? 'Identidad por revisar'
                        : p.idType + ' ' + p.idNumber}
                      {p.status === 'PENDING_VERIFICATION' && (
                        <small> · Pendiente de verificación</small>
                      )}
                    </td>
                    <td className="mono">{p.phoneE164 ?? '—'}</td>
                    <td>
                      {p.whatsappOptIn && <span className="badge ok">WhatsApp</span>}{' '}
                      {p.marketingOptIn && <span className="badge accent">Marketing</span>}
                    </td>
                  </tr>
                ))}
                {list.data?.length === 0 && (
                  <tr>
                    <td colSpan={4} className="muted">
                      {me?.role === 'SPECIALIST'
                        ? 'Como especialista solo verá los pacientes con citas o interconsultas asignadas.'
                        : q
                          ? 'No hay pacientes que coincidan con la búsqueda.'
                          : 'Aún no hay pacientes registrados.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
