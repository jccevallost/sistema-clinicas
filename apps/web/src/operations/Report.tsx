import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { OperationsReport, SitePerformance } from '@dental/shared';
import { Button, Field } from '@dental/ui';
import { api } from '../api';
import { Empty, Feedback, money } from '../components/PracticeUI';
import { Icon } from '../components/Icon';
import { localDay } from '../practice';
import { useMe } from '../session';
import { downloadText, reportWorkbook } from './export';

const margin = (income: number, expense: number) =>
  income
    ? new Intl.NumberFormat('es-EC', { style: 'percent', maximumFractionDigits: 1 }).format(
        (income - expense) / income,
      )
    : '—';
export function PeriodFields({
  from,
  to,
  setFrom,
  setTo,
}: {
  from: string;
  to: string;
  setFrom: (d: string) => void;
  setTo: (d: string) => void;
}) {
  return (
    <>
      <Field label="Desde">
        <input
          type="date"
          value={from}
          max={to}
          onChange={(e) => setFrom(e.target.value)}
          required
        />
      </Field>
      <Field label="Hasta">
        <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} required />
      </Field>
    </>
  );
}
export function usePeriod() {
  const today = localDay();
  const [from, setFrom] = useState(today.slice(0, 7) + '-01');
  const [to, setTo] = useState(today);
  return { from, to, setFrom, setTo };
}
function SiteTable({ rows }: { rows: SitePerformance[] }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Sede</th>
            <th>Ingresos</th>
            <th>Gastos</th>
            <th>Resultado</th>
            <th>Margen de caja</th>
            <th>Citas atendidas</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id}>
              <td>{s.name}</td>
              <td>{money(s.income)}</td>
              <td>{money(s.expense)}</td>
              <td>
                <strong>{money(s.income - s.expense)}</strong>
              </td>
              <td>{margin(s.income, s.expense)}</td>
              <td>
                {s.completed} / {s.appointments}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ManagementReport() {
  const { data: me } = useMe();
  const dates = usePeriod();
  const { from, to } = dates;
  const query = useQuery({
    queryKey: ['operations', 'report', me?.activeClinic.id, from, to],
    queryFn: () => api<OperationsReport>('/operations/report?' + new URLSearchParams({ from, to })),
    enabled: !!from && !!to && from <= to,
    refetchInterval: 60_000,
  });
  const [selected, setSelected] = useState('');
  const report = query.data;
  const clinics = report?.clinics ?? [];
  const clinic =
    clinics.find((c) => c.id === selected) ??
    clinics.find((c) => c.id === me?.activeClinic.id) ??
    clinics[0];
  const cashRanking = clinics
    .filter((c) => c.movements)
    .sort((a, b) => b.income - b.expense - (a.income - a.expense) || a.name.localeCompare(b.name));
  const leader = cashRanking[0];
  const siteRanking =
    clinic?.sites
      .filter((s) => s.movements)
      .sort((a, b) => b.income - b.expense - (a.income - a.expense)) ?? [];
  const periodPoints = clinic?.points ?? [];
  const monthly = (Date.parse(to) - Date.parse(from)) / 86_400_000 > 40;
  const buckets = new Map<string, { income: number; expense: number }>();
  for (const point of periodPoints) {
    const key = monthly ? point.day.slice(0, 7) : point.day;
    const b = buckets.get(key) ?? { income: 0, expense: 0 };
    b.income += point.income;
    b.expense += point.expense;
    buckets.set(key, b);
  }
  const max = Math.max(1, ...[...buckets.values()].flatMap((b) => [b.income, b.expense]));
  return (
    <div className="stack">
      <div className="card ops-filters">
        <PeriodFields {...dates} />
        {clinics.length > 1 && (
          <Field label="Clínica para el detalle">
            <select value={clinic?.id ?? ''} onChange={(e) => setSelected(e.target.value)}>
              {clinics.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Button
          variant="secondary"
          disabled={!report || !clinics.length}
          onClick={() => {
            if (report)
              downloadText(
                'gestion-' + from + '-' + to + '.xml',
                reportWorkbook(report),
                'application/xml;charset=utf-8',
              );
          }}
        >
          <Icon name="download" size={18} />
          Exportar para Excel
        </Button>
      </div>
      <Feedback error={query.error} />
      {!clinic ? (
        <p className="note">
          {query.isLoading
            ? 'Calculando indicadores…'
            : 'No hay datos disponibles para esta selección.'}
        </p>
      ) : (
        <>
          <div className="ops-kpis">
            {[
              ['Ingresos registrados', money(clinic.income)],
              ['Gastos pagados', money(clinic.expense)],
              ['Resultado de caja', money(clinic.income - clinic.expense)],
              ['Margen de caja', margin(clinic.income, clinic.expense)],
            ].map(([name, val]) => (
              <div className="card" key={name}>
                <span className="stat-label">{name}</span>
                <strong>{val}</strong>
              </div>
            ))}
          </div>
          <div className="ops-report-grid">
            <section className="card">
              <h2>Flujo de caja</h2>
              <p className="muted">
                Ingresos y gastos por {monthly ? 'mes' : 'día'} con movimientos.
              </p>
              {buckets.size ? (
                <>
                  <div className="ops-legend">
                    <span>Ingresos</span>
                    <span>Gastos</span>
                  </div>
                  <div className="ops-chart" aria-label="Gráfico de ingresos y gastos">
                    {[...buckets.entries()].map(([d, b]) => (
                      <div
                        className="ops-bars"
                        key={d}
                        title={
                          d + ' · Ingresos ' + money(b.income) + ' · Gastos ' + money(b.expense)
                        }
                      >
                        <div>
                          <i style={{ height: (100 * b.income) / max + '%' }} />
                          <i style={{ height: (100 * b.expense) / max + '%' }} />
                        </div>
                        <small>{monthly ? d.slice(5) : d.slice(8)}</small>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <Empty
                  title="Todavía no hay movimientos"
                  text="Registra un ingreso o un egreso en Caja para calcular el flujo del período."
                />
              )}
            </section>
            <section className="card">
              <h2>Señales de gestión</h2>
              <ul className="ops-signals">
                <li>
                  <strong>
                    {clinic.movements
                      ? clinic.income >= clinic.expense
                        ? 'Caja con saldo favorable'
                        : 'Gastos superiores a los ingresos'
                      : 'Caja sin registros'}
                  </strong>
                  <span>
                    {clinic.movements
                      ? money(Math.abs(clinic.income - clinic.expense)) +
                        ' de diferencia en el período.'
                      : 'Los ingresos y gastos manuales alimentan estos indicadores.'}
                  </span>
                </li>
                <li>
                  <strong>{clinic.missed} inasistencias</strong>
                  <span>
                    De {clinic.appointments} citas vigentes en el período, {clinic.completed} se
                    completaron.
                  </span>
                </li>
                {siteRanking[0] && (
                  <li>
                    <strong>{siteRanking[0].name}</strong>
                    <span>
                      {siteRanking.length > 1
                        ? 'Mayor resultado de caja entre las sedes con registros.'
                        : 'Sede con movimientos de caja en este período.'}
                    </span>
                  </li>
                )}
              </ul>
            </section>
          </div>
          <section className="card">
            <h2>Desempeño por sede</h2>
            <SiteTable rows={clinic.sites} />
            <p className="muted small">
              Resultado de caja = ingresos registrados menos gastos pagados. El margen se calcula
              sobre ingresos. La utilidad contable requiere costos devengados, impuestos y
              conciliación.
            </p>
          </section>
          <section className="card">
            <h2>Rentabilidad por tratamiento</h2>
            <p className="muted">
              Margen de contribución de los cobros con costo directo registrado. Los gastos
              generales y los impuestos se revisan por separado.
            </p>
            {clinic.contribution.length ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Tratamiento</th>
                      <th>Cobros</th>
                      <th>Ingreso</th>
                      <th>Costo directo</th>
                      <th>Contribución</th>
                      <th>Margen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clinic.contribution.map((t) => (
                      <tr key={t.name}>
                        <td>{t.name}</td>
                        <td>{t.count}</td>
                        <td>{money(t.income)}</td>
                        <td>{money(t.cost)}</td>
                        <td>{money(t.income - t.cost)}</td>
                        <td>{margin(t.income, t.cost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="note">
                Para medir contribución, indica el tratamiento y su costo directo al registrar un
                cobro.
              </p>
            )}
          </section>
          <section className="card">
            <h2>Seguimiento de tratamientos</h2>
            <dl className="ops-indicators">
              <div>
                <dt>Presupuestos creados</dt>
                <dd>{clinic.plansQuoted}</dd>
              </div>
              <div>
                <dt>De ellos, aceptados</dt>
                <dd>{clinic.plansAccepted}</dd>
              </div>
              <div>
                <dt>Marcas planificadas</dt>
                <dd>{clinic.treatmentsPlanned}</dd>
              </div>
              <div>
                <dt>Marcas completadas</dt>
                <dd>{clinic.treatmentsDone}</dd>
              </div>
            </dl>
            <p className="muted small">
              Los presupuestos se agrupan por fecha de creación y estado actual. Las marcas del
              odontograma se agrupan por su última actualización.
            </p>
          </section>
          <section className="card">
            <h2>Comparación de clínicas</h2>
            <p className="muted">
              {cashRanking.length > 1 && leader
                ? leader.name + ' registra el mayor resultado de caja del período.'
                : 'La comparación incluye tus clínicas con acceso financiero.'}
            </p>
            <SiteTableForClinics rows={clinics} />
          </section>
        </>
      )}
    </div>
  );
}
function SiteTableForClinics({ rows }: { rows: OperationsReport['clinics'] }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Clínica</th>
            <th>Ingresos</th>
            <th>Gastos</th>
            <th>Resultado</th>
            <th>Margen de caja</th>
            <th>Contribución con costo registrado</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id}>
              <td>{c.name}</td>
              <td>{money(c.income)}</td>
              <td>{money(c.expense)}</td>
              <td>{money(c.income - c.expense)}</td>
              <td>{margin(c.income, c.expense)}</td>
              <td>
                {c.contribution.length
                  ? money(c.contribution.reduce((n, t) => n + t.income - t.cost, 0))
                  : 'Sin costos registrados'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
