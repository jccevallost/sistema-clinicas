import { useSearchParams } from 'react-router';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Field } from '@dental/ui';
import { daysInclusive, payrollTotals, type PracticeRecord } from '@dental/shared';
import { api } from '../api';
import { dateLabel, localDay } from '../practice';
import { exportDocument } from '../documents';
import { Icon } from '../components/Icon';
import {
  Empty,
  Feedback,
  Modal,
  money,
  Status,
  useRecords,
  useSave,
} from '../components/PracticeUI';
type Member = {
  id: string;
  active: boolean;
  specialty: string | null;
  role: string;
  user: { fullName: string; email: string };
};
export function Personnel() {
  const members = useQuery({
    queryKey: ['memberships'],
    queryFn: () => api<Member[]>('/memberships'),
  });
  const profiles = useRecords('STAFF');
  const leaves = useRecords('LEAVE');
  const save = useSave('STAFF');
  const leaveSave = useSave('LEAVE');
  const [member, setMember] = useState<Member | null>(null);
  const [leaveForm, setLeaveForm] = useState(false);
  const [query, setQuery] = useSearchParams();
  const tab = query.get('view') === 'leave' ? 'leave' : 'team';
  const setTab = (view: string) => setQuery({ view });
  const profile = profiles.data?.find((r) => r.memberId === member?.id);
  const name = (id: string | null) =>
    members.data?.find((m) => m.id === id)?.user.fullName ?? 'Profesional';
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <span className="eyebrow">EL EQUIPO DETRÁS DE CADA SONRISA</span>
          <h1>Doctores y personal</h1>
          <p className="lead">Perfil profesional, condiciones económicas y vacaciones.</p>
        </div>
        <Button
          onClick={() => {
            leaveSave.reset();
            setLeaveForm(true);
          }}
        >
          <Icon name="plus" size={18} />
          Solicitar vacaciones
        </Button>
      </div>
      <div className="tabs">
        <button className={tab === 'team' ? 'active' : ''} onClick={() => setTab('team')}>
          Equipo de la clínica
        </button>
        <button className={tab === 'leave' ? 'active' : ''} onClick={() => setTab('leave')}>
          Vacaciones y ausencias{' '}
          <span className="badge">
            {leaves.data?.filter((r) => r.data.status === 'REQUESTED').length ?? 0}
          </span>
        </button>
      </div>
      <Feedback error={members.error ?? profiles.error ?? leaves.error ?? leaveSave.error} />
      {tab === 'team' ? (
        <div className="staff-grid">
          {members.data
            ?.filter((m) => m.active)
            .map((m, i) => {
              const p = profiles.data?.find((r) => r.memberId === m.id);
              const used =
                leaves.data
                  ?.filter(
                    (r) =>
                      r.memberId === m.id &&
                      r.data.status === 'APPROVED' &&
                      r.data.startsOn.slice(0, 4) === localDay().slice(0, 4),
                  )
                  .reduce((n, r) => n + daysInclusive(r.data.startsOn, r.data.endsOn), 0) ?? 0;
              return (
                <section className="card staff-card" key={m.id}>
                  <span className={`avatar ${i % 2 ? 'lilac' : ''}`}>
                    {m.user.fullName
                      .split(' ')
                      .filter((s) => !s.includes('.'))
                      .map((s) => s[0])
                      .slice(0, 2)
                      .join('')}
                  </span>
                  <h3>{m.user.fullName}</h3>
                  <p className="muted small">
                    {m.specialty ?? (m.role === 'RECEPTION' ? 'Recepción' : 'Equipo de la clínica')}
                  </p>
                  <span className={`badge ${p ? 'ok' : ''}`}>
                    {p
                      ? p.data.contract === 'EMPLOYEE'
                        ? 'Relación de dependencia'
                        : 'Servicios profesionales'
                      : 'Contrato por configurar'}
                  </span>
                  <dl className="kv" style={{ margin: '20px 0' }}>
                    <dt>Base mensual</dt>
                    <dd>{p ? money(p.data.baseCents) : 'Sin configurar'}</dd>
                    <dt>Comisión</dt>
                    <dd>{p ? `${p.data.commissionPct}%` : '—'}</dd>
                    <dt>Vacaciones {localDay().slice(0, 4)}</dt>
                    <dd>
                      {p
                        ? `${Math.max(0, p.data.vacationDays - used)} de ${p.data.vacationDays} días disponibles`
                        : 'Sin cupo configurado'}
                    </dd>
                    <dt>Registro profesional</dt>
                    <dd>{p?.data.registry || 'Sin registrar'}</dd>
                  </dl>
                  <Button
                    variant="secondary"
                    style={{ width: '100%' }}
                    onClick={() => {
                      save.reset();
                      setMember(m);
                    }}
                  >
                    Configurar perfil
                  </Button>
                </section>
              );
            })}
        </div>
      ) : (
        <section className="card table-card">
          {leaves.data?.length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Persona</th>
                    <th>Período</th>
                    <th>Días calendario</th>
                    <th>Estado</th>
                    <th>Aprobación</th>
                  </tr>
                </thead>
                <tbody>
                  {leaves.data.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <strong>{name(r.memberId)}</strong>
                        <div className="muted">{r.data.notes}</div>
                      </td>
                      <td>
                        {dateLabel(r.data.startsOn)} – {dateLabel(r.data.endsOn)}
                      </td>
                      <td>{daysInclusive(r.data.startsOn, r.data.endsOn)}</td>
                      <td>
                        <Status value={r.data.status} />
                      </td>
                      <td>
                        {r.data.status === 'REQUESTED' && (
                          <div className="row">
                            <button
                              className="text-button"
                              disabled={leaveSave.isPending}
                              onClick={() =>
                                leaveSave.mutate({ ...r, data: { ...r.data, status: 'APPROVED' } })
                              }
                            >
                              Aprobar
                            </button>
                            <button
                              className="text-button muted"
                              disabled={leaveSave.isPending}
                              onClick={() =>
                                leaveSave.mutate({ ...r, data: { ...r.data, status: 'REJECTED' } })
                              }
                            >
                              Rechazar
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="Sin solicitudes de vacaciones"
              text="Los períodos aprobados bloquean la creación de citas del profesional."
            />
          )}
        </section>
      )}
      <p className="note">
        Las vacaciones se cuentan en días calendario, contra el cupo anual configurado por la
        clínica. Al aprobar, se revisan citas existentes y cruces con otras vacaciones.
      </p>
      {member && (
        <Modal title={`Perfil · ${member.user.fullName}`} onClose={() => setMember(null)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              save.mutate(
                {
                  id: profile?.id,
                  version: profile?.version,
                  memberId: member.id,
                  data: {
                    registry: String(f.get('registry')),
                    contract: String(f.get('contract')) as 'EMPLOYEE' | 'SERVICES',
                    baseCents: Math.round(Number(f.get('base')) * 100),
                    commissionPct: Number(f.get('commission')),
                    deductionPct: Number(f.get('deduction')),
                    vacationDays: Number(f.get('vacation')),
                    startedOn: String(f.get('started')),
                  },
                },
                { onSuccess: () => setMember(null) },
              );
            }}
          >
            <div className="form-grid">
              <Field label="Registro profesional">
                <input name="registry" defaultValue={profile?.data.registry} />
              </Field>
              <Field label="Modalidad de contratación">
                <select name="contract" defaultValue={profile?.data.contract ?? 'EMPLOYEE'}>
                  <option value="EMPLOYEE">Relación de dependencia</option>
                  <option value="SERVICES">Servicios profesionales</option>
                </select>
              </Field>
              <Field label="Sueldo / honorario base USD">
                <input
                  name="base"
                  type="number"
                  min="0"
                  step="0.01"
                  defaultValue={(profile?.data.baseCents ?? 0) / 100}
                  required
                />
              </Field>
              <Field label="Comisión sobre producción %">
                <input
                  name="commission"
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  defaultValue={profile?.data.commissionPct ?? 0}
                  required
                />
              </Field>
              <Field label="Deducción configurada %">
                <input
                  name="deduction"
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  defaultValue={profile?.data.deductionPct ?? 0}
                  required
                />
              </Field>
              <Field label="Cupo anual de vacaciones (días)">
                <input
                  name="vacation"
                  type="number"
                  min="0"
                  max="365"
                  defaultValue={profile?.data.vacationDays ?? 0}
                  required
                />
              </Field>
              <Field label="Fecha de ingreso">
                <input
                  name="started"
                  type="date"
                  defaultValue={profile?.data.startedOn ?? localDay()}
                  required
                />
              </Field>
            </div>
            <Feedback error={save.error} />
            <div className="form-footer">
              <Button disabled={save.isPending}>Guardar perfil</Button>
            </div>
          </form>
        </Modal>
      )}
      {leaveForm && (
        <Modal title="Solicitar vacaciones" onClose={() => setLeaveForm(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              leaveSave.mutate(
                {
                  memberId: String(f.get('member')),
                  data: {
                    startsOn: String(f.get('start')),
                    endsOn: String(f.get('end')),
                    notes: String(f.get('notes')),
                    status: 'REQUESTED',
                  },
                },
                {
                  onSuccess: () => {
                    setLeaveForm(false);
                    setTab('leave');
                  },
                },
              );
            }}
          >
            <Field label="Persona">
              <select name="member" required>
                <option value="">Seleccionar persona</option>
                {members.data
                  ?.filter((m) => m.active)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.user.fullName}
                    </option>
                  ))}
              </select>
            </Field>
            <div className="form-grid">
              <Field label="Desde">
                <input name="start" type="date" required />
              </Field>
              <Field label="Hasta">
                <input name="end" type="date" required />
              </Field>
            </div>
            <Field label="Observación">
              <textarea name="notes" />
            </Field>
            <Feedback error={leaveSave.error} />
            <div className="form-footer">
              <Button disabled={leaveSave.isPending}>Crear solicitud</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
export function Payroll() {
  const list = useRecords('PAYROLL');
  const save = useSave('PAYROLL');
  const members = useQuery({
    queryKey: ['payroll-resources'],
    queryFn: () =>
      api<{ id: string; name: string; profile: PracticeRecord<'STAFF'> | null }[]>(
        '/practice/payroll-resources',
      ),
  });
  const [show, setShow] = useState(false);
  const [member, setMember] = useState('');
  const [period, setPeriod] = useState(localDay().slice(0, 7));
  const [production, setProduction] = useState(0);
  const [bonus, setBonus] = useState(0);
  const [deduction, setDeduction] = useState(0);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const cashProduction = useQuery({
    queryKey: ['operations', 'production', member, period],
    queryFn: () =>
      api<{ productionCents: number; movements: number }>(
        '/operations/production/' + member + '?period=' + period,
      ),
    enabled: show && !!member && !!period,
  });
  const p = members.data?.find((m) => m.id === member)?.profile;
  const base = p?.data.baseCents ?? 0;
  const pct = p?.data.commissionPct ?? 0;
  const totals = payrollTotals(base, production, pct, bonus, deduction);
  async function download(r: PracticeRecord<'PAYROLL'>, format: 'pdf' | 'doc') {
    setBusy(true);
    setError(undefined);
    try {
      await exportDocument('PAYROLL', r.id, format);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <span className="eyebrow">VALORES CLAROS PARA TU EQUIPO</span>
          <h1>Nómina y roles de pago</h1>
          <p className="lead">Borradores por período, comisiones y aprobación administrativa.</p>
        </div>
        <Button
          onClick={() => {
            save.reset();
            setShow(true);
          }}
        >
          <Icon name="plus" size={18} />
          Generar rol de pagos
        </Button>
      </div>
      <div className="note warning">
        <strong>Revisión contable requerida.</strong> Se usan valores y deducciones configurados por
        la clínica. Puedes cargar los cobros asignados al profesional desde caja y revisar la base
        de comisión. No incluye liquidación legal automática, aportes ni beneficios normativos
        precargados.
      </div>
      <Feedback error={list.error ?? members.error ?? save.error ?? error} />
      <div className="grid">
        <div className="card stat-card">
          <div>
            <div className="stat-label">Neto de los roles visibles</div>
            <div className="stat">
              {money(list.data?.reduce((n, r) => n + r.data.netCents, 0) ?? 0)}
            </div>
          </div>
          <span className="stat-icon">
            <Icon name="wallet" />
          </span>
        </div>
        <div className="card stat-card">
          <div>
            <div className="stat-label">Por revisar</div>
            <div className="stat">
              {list.data?.filter((r) => r.data.status === 'DRAFT').length ?? 0}
            </div>
          </div>
          <span className="stat-icon orange">
            <Icon name="file" />
          </span>
        </div>
      </div>
      <section className="card table-card">
        {list.data?.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Persona / período</th>
                  <th>Base</th>
                  <th>Comisión</th>
                  <th>Deducción</th>
                  <th>Neto</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {list.data.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>
                        {members.data?.find((m) => m.id === r.memberId)?.name ?? 'Persona'}
                      </strong>
                      <div className="muted">{r.data.period}</div>
                    </td>
                    <td>{money(r.data.baseCents)}</td>
                    <td>{money(r.data.commissionCents)}</td>
                    <td>{money(r.data.deductionCents)}</td>
                    <td>
                      <strong>{money(r.data.netCents)}</strong>
                    </td>
                    <td>
                      <Status value={r.data.status} />
                    </td>
                    <td>
                      <div className="row center">
                        <button
                          className="text-button"
                          disabled={busy}
                          onClick={() => void download(r, 'pdf')}
                        >
                          PDF
                        </button>
                        <button
                          className="text-button"
                          disabled={busy}
                          onClick={() => void download(r, 'doc')}
                        >
                          Word
                        </button>
                        {r.data.status === 'DRAFT' && (
                          <button
                            className="text-button"
                            disabled={save.isPending}
                            onClick={() =>
                              save.mutate({ ...r, data: { ...r.data, status: 'APPROVED' } })
                            }
                          >
                            Aprobar
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="Prepara el primer período"
            text="Configura el perfil económico del personal y genera los roles de pago para revisión."
          />
        )}
      </section>
      {show && (
        <Modal title="Generar rol de pagos" onClose={() => setShow(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              save.mutate(
                {
                  memberId: member,
                  data: {
                    period,
                    baseCents: base,
                    productionCents: production,
                    commissionPct: pct,
                    commissionCents: totals.commissionCents,
                    bonusCents: bonus,
                    deductionCents: deduction,
                    netCents: totals.netCents,
                    status: 'DRAFT',
                    notes: String(f.get('notes')),
                  },
                },
                { onSuccess: () => setShow(false) },
              );
            }}
          >
            <div className="form-grid">
              <Field label="Persona">
                <select
                  value={member}
                  onChange={(e) => {
                    setMember(e.target.value);
                    setProduction(0);
                    const profile = members.data?.find((m) => m.id === e.target.value)?.profile;
                    setDeduction(
                      Math.round(
                        ((profile?.data.baseCents ?? 0) * (profile?.data.deductionPct ?? 0)) / 100,
                      ),
                    );
                  }}
                  required
                >
                  <option value="">Seleccionar perfil configurado</option>
                  {members.data
                    ?.filter((m) => m.profile)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label="Período">
                <input
                  type="month"
                  value={period}
                  onChange={(e) => {
                    setPeriod(e.target.value);
                    setProduction(0);
                  }}
                  required
                />
              </Field>
              <Field label="Base mensual USD">
                <input value={(base / 100).toFixed(2)} readOnly />
              </Field>
              <Field label="Comisión configurada %">
                <input value={pct} readOnly />
              </Field>
              <Field label="Producción declarada USD">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={production / 100}
                  onChange={(e) => setProduction(Math.round(Number(e.target.value) * 100))}
                />
              </Field>
              <div className="field">
                <span>Producción del libro de caja</span>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!cashProduction.data}
                  onClick={() => setProduction(cashProduction.data?.productionCents ?? 0)}
                >
                  {cashProduction.data
                    ? 'Aplicar ' +
                      money(cashProduction.data.productionCents) +
                      ' · ' +
                      cashProduction.data.movements +
                      ' cobros'
                    : 'Selecciona persona y período'}
                </Button>
                <Feedback error={cashProduction.error} />
              </div>
              <Field label="Bonos USD">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={bonus / 100}
                  onChange={(e) => setBonus(Math.round(Number(e.target.value) * 100))}
                />
              </Field>
              <Field label="Deducciones USD">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={deduction / 100}
                  onChange={(e) => setDeduction(Math.round(Number(e.target.value) * 100))}
                />
              </Field>
            </div>
            <Field label="Detalle de deducciones y observaciones">
              <textarea
                name="notes"
                required
                placeholder="Documenta los conceptos y valores antes de aprobar."
              />
            </Field>
            <div className="quote-total">
              <span>Neto a recibir</span>
              <strong>{money(totals.netCents)}</strong>
            </div>
            <Feedback error={save.error} />
            <div className="form-footer">
              <Button disabled={save.isPending || !p || totals.netCents < 0}>
                Generar borrador
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
