import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Field } from '@dental/ui';
import { localDay, type AnalyticalAnswer, type OperationRow } from '@dental/shared';
import { api } from '../api';
import { Feedback, money } from '../components/PracticeUI';
import { BarList, LineChart, compact } from './Charts';
import type { Patient } from '../pages/Patients';
const suggestions = [
  '¿Cuánto facturé este mes en implantes vs el mes pasado y qué doctores están facturando más?',
  '¿Qué sucursal fue más rentable el mes pasado?',
  '¿Cómo evolucionaron los ingresos en los últimos 12 meses?',
  '¿Qué tratamientos dejan más ingresos este año?',
  '¿Cuántos pacientes nuevos tuvimos este mes?',
];
const fmt = (unit: AnalyticalAnswer['charts'][number]['unit']) => (n: number) =>
  unit === 'USD'
    ? money(n)
    : unit === 'PERCENT'
      ? n.toFixed(1).replace('.', ',') + ' %'
      : String(n);
export function ReportChat() {
  const [question, setQuestion] = useState(''),
    [history, setHistory] = useState<AnalyticalAnswer[]>([]),
    [generative, setGenerative] = useState(false);
  const ready = useQuery({
    queryKey: ['ops-chat-status'],
    queryFn: () => api<{ ready: boolean }>('/operations/report-chat/status'),
  });
  const ask = useMutation({
    mutationFn: (question: string) =>
      api<AnalyticalAnswer>('/operations/report-chat', {
        method: 'POST',
        body: JSON.stringify({
          question,
          generative,
          previousQuestion: history.find((a) =>
            /factur|presupuest|cobr|gastos|ingresos|citas|margen/i.test(a.question),
          )?.question,
        }),
      }),
    onSuccess: (r) => {
      setHistory((prev) => [r, ...prev].slice(0, 8));
      setQuestion('');
    },
  });
  return (
    <section className="card stack">
      <div>
        <h2>Pregúntale a tus indicadores</h2>
        <p>
          Facturación, gastos, utilidad, sucursales, profesionales, tratamientos, citas y pacientes.
          La respuesta llega con su gráfica.
        </p>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask.mutate(question);
        }}
      >
        <Field label="Pregunta sobre tu clínica">
          <textarea
            value={question}
            maxLength={350}
            minLength={4}
            required
            placeholder={suggestions[0]}
            onChange={(e) => setQuestion(e.target.value)}
          />
        </Field>
        <div className="contact-actions">
          {ready.data?.ready && (
            <label className="check">
              <input
                type="checkbox"
                checked={generative}
                onChange={(e) => setGenerative(e.target.checked)}
              />{' '}
              Añadir explicación con IA
            </label>
          )}
          <Button disabled={ask.isPending}>
            {ask.isPending ? 'Consultando…' : 'Consultar y graficar'}
          </Button>
        </div>
      </form>
      <div className="chip-row" role="group" aria-label="Preguntas sugeridas">
        {suggestions.map((s) => (
          <button
            key={s}
            type="button"
            className="chip"
            disabled={ask.isPending}
            onClick={() => {
              setQuestion(s);
              ask.mutate(s);
            }}
          >
            {s}
          </button>
        ))}
      </div>
      <Feedback error={ask.error} />
      {history.map((a, i) => (
        <article className="report-answer" key={history.length - i}>
          <h3>{a.question}</h3>
          <p style={{ whiteSpace: 'pre-line' }}>{a.answer}</p>
          {a.charts.map((c) => (
            <figure key={c.title}>
              <figcaption>
                <strong>{c.title}</strong>
              </figcaption>
              {c.shape === 'trend' ? (
                <LineChart
                  label={c.title}
                  labels={c.rows.map((r) => r.label)}
                  series={[{ name: c.title, tone: 'accent', values: c.rows.map((r) => r.value) }]}
                  format={fmt(c.unit)}
                  axisFormat={c.unit === 'USD' ? compact : fmt(c.unit)}
                  height={220}
                />
              ) : (
                <BarList
                  label={c.title}
                  format={fmt(c.unit)}
                  rows={c.rows.map((r, j) => ({
                    id: String(j),
                    label: r.label,
                    value: r.value,
                    note: r.observations ? undefined : 'Sin registros',
                  }))}
                />
              )}
              <small>{c.detail}</small>
            </figure>
          ))}
          <small>Fuente · {a.source}</small>
        </article>
      ))}
    </section>
  );
}
export function PatientChoice() {
  const [q, setQ] = useState('');
  const patients = useQuery({
    queryKey: ['ops-patient-search', q],
    queryFn: () => api<Patient[]>('/patients?q=' + encodeURIComponent(q)),
    enabled: q.trim().length >= 2,
  });
  return (
    <>
      <Field label="Buscar paciente del movimiento">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por nombre o documento"
        />
      </Field>
      <Field label="Paciente vinculado">
        <select name="patient" defaultValue="">
          <option value="">Sin vincular</option>
          {patients.data?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.firstName} {p.lastName}
            </option>
          ))}
        </select>
      </Field>
    </>
  );
}
export function ExternalInvoices() {
  const qc = useQueryClient(),
    [key, setKey] = useState(() => crypto.randomUUID()),
    [count, setCount] = useState(1);
  const sites = useQuery({
    queryKey: ['operations', 'resources'],
    queryFn: () => api<{ sites: { id: string; name: string }[] }>('/operations/resources'),
  });
  const invoices = useQuery({
    queryKey: ['operations', 'invoices'],
    queryFn: () => api<OperationRow[]>('/operations/invoices'),
  });
  const save = useMutation({
    mutationFn: (f: FormData) =>
      api('/operations/invoices', {
        method: 'POST',
        body: JSON.stringify({
          requestKey: key,
          siteId: f.get('site'),
          patientId: f.get('patient') || undefined,
          number: f.get('number'),
          day: f.get('day'),
          confirmed: f.has('confirmed'),
          lines: f.getAll('treatment').map((t, i) => ({
            treatment: t,
            amountCents: Math.round(Number(f.getAll('amount')[i]) * 100),
          })),
        }),
      }),
    onSuccess: () => {
      setKey(crypto.randomUUID());
      setCount(1);
      void qc.invalidateQueries({ queryKey: ['operations'] });
      void qc.invalidateQueries({ queryKey: ['marketing-report'] });
    },
  });
  return (
    <section className="card stack">
      <div>
        <h2>Comprobantes externos emitidos</h2>
        <p>
          Registra el documento ya emitido para medir facturación por tratamiento. Registra el cobro
          en caja cuando se reciba el pago.
        </p>
      </div>
      <form
        key={key}
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(new FormData(e.currentTarget));
        }}
      >
        <div className="form-grid">
          <Field label="Número de comprobante">
            <input name="number" required minLength={3} />
          </Field>
          <Field label="Fecha de emisión">
            <input type="date" name="day" max={localDay()} defaultValue={localDay()} required />
          </Field>
          <Field label="Sede del comprobante">
            <select name="site" required>
              {sites.data?.sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <PatientChoice />
        </div>
        {Array.from({ length: count }, (_, i) => (
          <div className="form-grid" key={i}>
            <Field label={'Tratamiento ' + (i + 1)}>
              <input name="treatment" required maxLength={160} />
            </Field>
            <Field label={'Importe USD ' + (i + 1)}>
              <input type="number" name="amount" min=".01" step=".01" required />
            </Field>
          </div>
        ))}
        <button
          type="button"
          className="text-button"
          onClick={() => setCount((n) => Math.min(80, n + 1))}
        >
          Añadir línea
        </button>
        <label className="check">
          <input type="checkbox" name="confirmed" required /> Verifiqué la emisión y el total del
          comprobante.
        </label>
        <div className="form-footer">
          <Button disabled={save.isPending}>Registrar comprobante</Button>
        </div>
      </form>
      <Feedback
        error={save.error ?? invoices.error ?? sites.error}
        success={save.isSuccess ? 'Comprobante registrado.' : undefined}
      />
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Emisión</th>
              <th>Documento</th>
              <th>Concepto</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {invoices.data?.map((r) => (
              <tr key={r.id}>
                <td>{r.day.slice(0, 10)}</td>
                <td>{r.reference}</td>
                <td>{r.label}</td>
                <td>{money(r.amountCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
