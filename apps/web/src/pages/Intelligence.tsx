import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { OwnerDashboard } from '@dental/shared';
import { api } from '../api';
import { Feedback, money } from '../components/PracticeUI';
import { BarList, LineChart, compact } from '../operations/Charts';
import { ReportChat } from '../operations/Insights';
import '../operations/operations.css';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const monthLabel = (m: string) => MONTHS[Number(m.slice(5)) - 1] + ' ' + m.slice(2, 4);
const pct = (n: number) => n.toFixed(1).replace('.', ',') + ' %';

function monthsBetween(from: string, to: string) {
  const out: string[] = [];
  let [y, m] = from.slice(0, 7).split('-').map(Number) as [number, number];
  const end = to.slice(0, 7);
  for (;;) {
    const key = y + '-' + String(m).padStart(2, '0');
    out.push(key);
    if (key >= end) return out;
    if (++m > 12) {
      m = 1;
      y++;
    }
  }
}

/** Panel del dueño: indicadores por mes y sucursal, con preguntas en lenguaje natural debajo. */
export function Intelligence() {
  const [months, setMonths] = useState(12);
  const [site, setSite] = useState('all');
  const [pick, setPick] = useState<number>();
  const q = useQuery({
    queryKey: ['owner-dashboard', months],
    queryFn: () => api<OwnerDashboard>('/operations/dashboard?months=' + (months + 1)),
  });
  const d = q.data;
  const view = useMemo(() => {
    if (!d) return null;
    // Solo meses cerrados: el mes en curso, a medias, se leería como una caída.
    const keys = monthsBetween(d.from, d.to).slice(0, -1);
    const inSite = (r: { siteId: string }) => site === 'all' || r.siteId === site;
    const sum = <T,>(rows: T[], f: (r: T) => number) => rows.reduce((a, r) => a + f(r), 0);
    const perMonth = keys.map((k) => {
      const cash = d.cash.filter((r) => r.month === k && inSite(r));
      const appts = d.appointments.filter((r) => r.month === k && inSite(r));
      const income = sum(cash, (r) => r.income),
        expense = sum(cash, (r) => r.expense),
        count = sum(cash, (r) => r.count),
        booked = sum(appts, (r) => r.booked),
        missed = sum(appts, (r) => r.missed);
      return {
        income,
        expense,
        profit: income - expense,
        margin: income ? (100 * (income - expense)) / income : 0,
        ticket: count ? income / count : 0,
        noShow: booked ? (100 * missed) / booked : 0,
      };
    });
    return { keys, perMonth };
  }, [d, site]);

  if (!d || !view) return <Feedback error={q.error} />;
  const { keys, perMonth } = view;
  const sel = pick ?? keys.length - 1;
  const month = keys[sel]!;
  const cur = perMonth[sel]!,
    prev = perMonth[sel - 1];
  const siteName = (id: string) => d.sites.find((s) => s.id === id)?.name ?? 'Sucursal';
  const doctorName = (id: string) => d.doctors.find((s) => s.id === id)?.name ?? 'Sin asignar';

  const bySite = d.sites
    .map((s) => {
      const rows = d.cash.filter((r) => r.month === month && r.siteId === s.id);
      const income = rows.reduce((a, r) => a + r.income, 0),
        expense = rows.reduce((a, r) => a + r.expense, 0);
      return {
        ...s,
        income,
        profit: income - expense,
        margin: income ? (100 * (income - expense)) / income : 0,
      };
    })
    .filter((s) => s.income || s.profit)
    .sort((a, b) => b.profit - a.profit);
  const topIncome = [...bySite].sort((a, b) => b.income - a.income)[0];
  const topMargin = [...bySite].sort((a, b) => b.margin - a.margin)[0];

  const group = <T extends { month: string; siteId: string; income: number }>(
    rows: T[],
    key: (r: T) => string,
  ) => {
    const m = new Map<string, number>();
    for (const r of rows)
      if (r.month === month && (site === 'all' || r.siteId === site))
        m.set(key(r), (m.get(key(r)) ?? 0) + r.income);
    return [...m].sort((a, b) => b[1] - a[1]);
  };
  const doctors = group(d.doctorIncome, (r) => r.doctorId)
    .slice(0, 8)
    .map(([id, v]) => ({ id, label: doctorName(id), value: v }));
  const treatments = group(d.treatments, (r) => r.treatment)
    .slice(0, 8)
    .map(([id, v]) => ({ id, label: id, value: v }));

  const delta = (
    now: number,
    before: number | undefined,
    kind: 'money' | 'points',
    invert = false,
  ) => {
    if (before === undefined) return null;
    const diff =
      kind === 'money' ? (before ? (100 * (now - before)) / Math.abs(before) : 0) : now - before;
    const good = invert ? diff < 0 : diff > 0;
    const text =
      (diff > 0 ? '▲ ' : diff < 0 ? '▼ ' : '') +
      Math.abs(diff).toFixed(1).replace('.', ',') +
      (kind === 'money' ? ' %' : ' pts');
    return (
      <span className={'badge ' + (Math.abs(diff) < 0.05 ? '' : good ? 'ok' : 'bad')}>
        {text} <span className="sr-only">frente al mes anterior</span>
      </span>
    );
  };
  const kpis = [
    { label: 'Ingresos', value: money(cur.income), d: delta(cur.income, prev?.income, 'money') },
    { label: 'Utilidad', value: money(cur.profit), d: delta(cur.profit, prev?.profit, 'money') },
    { label: 'Margen', value: pct(cur.margin), d: delta(cur.margin, prev?.margin, 'points') },
    {
      label: 'Ticket promedio',
      value: money(cur.ticket),
      d: delta(cur.ticket, prev?.ticket, 'money'),
    },
    {
      label: 'Inasistencia',
      value: pct(cur.noShow),
      d: delta(cur.noShow, prev?.noShow, 'points', true),
    },
  ];
  const labels = keys.map(monthLabel);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Reportes IA</h1>
          <p className="lead">
            Cómo va la clínica mes a mes, qué sucursal rinde más y quién está facturando. Pregunta
            lo que necesites al final.
          </p>
        </div>
      </div>
      <div className="dash-filters">
        <div className="chip-row" role="group" aria-label="Período">
          {[6, 12].map((n) => (
            <button
              key={n}
              type="button"
              className="chip"
              aria-pressed={months === n}
              onClick={() => {
                setMonths(n);
                setPick(undefined);
              }}
            >
              {n} meses
            </button>
          ))}
        </div>
        <div className="chip-row" role="group" aria-label="Sucursal">
          {[{ id: 'all', name: 'Todas las sucursales' }, ...d.sites].map((s) => (
            <button
              key={s.id}
              type="button"
              className="chip"
              aria-pressed={site === s.id}
              onClick={() => setSite(s.id)}
            >
              {s.name}
            </button>
          ))}
        </div>
      </div>

      <section aria-label={'Indicadores de ' + monthLabel(month)}>
        <p className="dash-caption">
          Indicadores de <strong>{labels[sel]}</strong>
          {site !== 'all' && <> · {siteName(site)}</>} · comparado con el mes anterior. Toca un mes
          en la gráfica para cambiarlo.
        </p>
        <div className="dash-kpis">
          {kpis.map((k) => (
            <article className="card dash-kpi" key={k.label}>
              <span className="stat-label">{k.label}</span>
              <strong>{k.value}</strong>
              {k.d}
            </article>
          ))}
        </div>
      </section>

      <section className="card stack">
        <h2>Evolución mensual</h2>
        <LineChart
          label="Ingresos y gastos por mes"
          labels={labels}
          series={[
            { name: 'Ingresos', tone: 'income', values: perMonth.map((m) => m.income) },
            { name: 'Gastos', tone: 'expense', values: perMonth.map((m) => m.expense) },
          ]}
          format={money}
          axisFormat={compact}
          selected={sel}
          onSelect={setPick}
        />
      </section>

      <div className="dash-grid">
        <section className="card stack">
          <div>
            <h2>Rentabilidad por sucursal</h2>
            <p className="muted">
              Utilidad de caja de {monthLabel(month)}. Toca una sucursal para filtrar.
            </p>
          </div>
          {topIncome && topMargin && (
            <p className="dash-callout">
              <strong>{topIncome.name}</strong> genera más ingresos ({money(topIncome.income)}) y{' '}
              <strong>{topMargin.name}</strong> tiene el mejor margen ({pct(topMargin.margin)}).
            </p>
          )}
          <BarList
            label="Utilidad por sucursal"
            rows={bySite.map((s) => ({
              id: s.id,
              label: s.name,
              value: s.profit,
              note: 'Ingresos ' + money(s.income) + ' · margen ' + pct(s.margin),
            }))}
            format={money}
            selected={site}
            onSelect={(id) => setSite(site === id ? 'all' : id)}
          />
        </section>
        <section className="card stack">
          <div>
            <h2>Profesionales que más facturan</h2>
            <p className="muted">Cobros atribuidos en {monthLabel(month)}.</p>
          </div>
          <BarList label="Ingresos por profesional" rows={doctors} format={money} />
        </section>
        <section className="card stack">
          <div>
            <h2>Tratamientos que más ingresan</h2>
            <p className="muted">Cobros por tratamiento en {monthLabel(month)}.</p>
          </div>
          <BarList label="Ingresos por tratamiento" rows={treatments} format={money} />
        </section>
      </div>

      <ReportChat />
    </div>
  );
}
