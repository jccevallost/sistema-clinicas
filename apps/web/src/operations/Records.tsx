import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Field } from '@dental/ui';
import type { OperationRow, StockBalance } from '@dental/shared';
import { api } from '../api';
import { Empty, Feedback, Modal, money } from '../components/PracticeUI';
import { Icon } from '../components/Icon';
import { dateLabel, localDay } from '../practice';
import { can, fmtDate, useMe } from '../session';
import { PatientChoice } from './Insights';
import { PeriodFields, usePeriod } from './Report';

type Resources = { sites: { id: string; name: string }[]; doctors: { id: string; name: string }[] };
const categories: Record<string, string> = {
  TREATMENT: 'Tratamiento',
  CONSULT: 'Consulta',
  SUPPLIES: 'Insumos',
  LAB: 'Laboratorio',
  STAFF: 'Personal',
  RENT: 'Arriendo',
  OTHER: 'Otros',
};
const methods: Record<string, string> = {
  CASH: 'Efectivo',
  TRANSFER: 'Transferencia',
  CARD: 'Tarjeta',
  OTHER: 'Otro',
};
const statuses: Record<string, string> = {
  REQUESTED: 'Solicitado',
  IN_PROGRESS: 'En elaboración',
  RECEIVED: 'Recibido',
  CANCELLED: 'Cancelado',
};
function useLocations() {
  const { data: me } = useMe();
  return useQuery({
    queryKey: ['operations', 'resources', me?.activeClinic.id],
    queryFn: () => api<Resources>('/operations/resources'),
  });
}
function useWrite(path: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: object) =>
      api<{ id: string }>('/operations/' + path, { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['operations'] }),
  });
}
function SiteField({ sites }: { sites: Resources['sites'] }) {
  return (
    <Field label="Sede">
      <select name="site" required>
        {sites.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </Field>
  );
}
function ActionHeader({
  title,
  detail,
  button,
  action,
}: {
  title: string;
  detail: string;
  button: string;
  action: () => void;
}) {
  return (
    <div className="card-header">
      <div>
        <h2>{title}</h2>
        <p className="muted">{detail}</p>
      </div>
      <Button onClick={action}>
        <Icon name="plus" size={17} />
        {button}
      </Button>
    </div>
  );
}
export function CashBook() {
  const dates = usePeriod();
  const resources = useLocations();
  const { data: me } = useMe();
  const list = useQuery({
    queryKey: ['operations', 'cash', me?.activeClinic.id, dates.from, dates.to],
    queryFn: () =>
      api<OperationRow[]>(
        '/operations/cash?' + new URLSearchParams({ from: dates.from, to: dates.to }),
      ),
    enabled: !!dates.from && !!dates.to && dates.from <= dates.to,
  });
  const save = useWrite('cash');
  const [requestKey, setKey] = useState('');
  const [kind, setKind] = useState('CASH_IN');
  const add = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    save.mutate(
      {
        requestKey,
        kind,
        patientId: f.get('patient') || undefined,
        day: f.get('day'),
        siteId: f.get('site'),
        label: f.get('label'),
        reference: f.get('category'),
        amountCents: Math.round(Number(f.get('amount')) * 100),
        method: f.get('method'),
        doctorId: f.get('doctor') || undefined,
        treatment: f.get('treatment') || undefined,
        directCostCents: f.get('cost') ? Math.round(Number(f.get('cost')) * 100) : undefined,
      },
      { onSuccess: () => setKey('') },
    );
  };
  return (
    <section className="card">
      <ActionHeader
        title="Libro de caja"
        detail="Cobros recibidos y gastos pagados por sede. Los pagos QR requieren conciliación manual."
        button="Registrar movimiento"
        action={() => {
          setKind('CASH_IN');
          setKey(crypto.randomUUID());
          save.reset();
        }}
      />
      <div className="ops-filters">
        <PeriodFields {...dates} />
      </div>
      <Feedback error={list.error ?? resources.error} />
      {list.data?.length ? (
        <>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Fecha / sede</th>
                  <th>Concepto</th>
                  <th>Categoría</th>
                  <th>Medio</th>
                  <th>Ingreso</th>
                  <th>Egreso</th>
                </tr>
              </thead>
              <tbody>
                {list.data.map((r) => (
                  <tr key={r.id}>
                    <td>
                      {dateLabel(r.day.slice(0, 10))}
                      <small className="ops-block">
                        {resources.data?.sites.find((s) => s.id === r.siteId)?.name}
                      </small>
                    </td>
                    <td>{r.label}</td>
                    <td>{categories[r.reference]}</td>
                    <td>{methods[r.data.method ?? '']}</td>
                    <td>{r.kind === 'CASH_IN' ? money(r.amountCents) : '—'}</td>
                    <td>{r.kind === 'CASH_OUT' ? money(r.amountCents) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {list.data.length === 200 && (
            <p className="note">
              Se muestran los últimos 200 movimientos. Reduce el período para ver más detalle.
            </p>
          )}
        </>
      ) : (
        <Empty
          title="Sin movimientos en este período"
          text="Los cobros y pagos que registres se reflejan en la analítica."
        />
      )}
      {requestKey && (
        <Modal title="Registrar movimiento de caja" onClose={() => setKey('')}>
          <form onSubmit={add}>
            <div className="form-grid">
              <Field label="Movimiento">
                <select value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="CASH_IN">Ingreso cobrado</option>
                  {can(me, 'cash:close') && <option value="CASH_OUT">Egreso pagado</option>}
                </select>
              </Field>
              <SiteField sites={resources.data?.sites ?? []} />
              <Field label="Fecha del movimiento">
                <input name="day" type="date" max={localDay()} defaultValue={localDay()} required />
              </Field>
              <Field label="Importe en USD">
                <input name="amount" type="number" min=".01" max="999999.99" step=".01" required />
              </Field>
              <Field label="Categoría">
                <select name="category" key={kind}>
                  {(kind === 'CASH_IN'
                    ? ['TREATMENT', 'CONSULT', 'OTHER']
                    : ['SUPPLIES', 'LAB', 'STAFF', 'RENT', 'OTHER']
                  ).map((c) => (
                    <option key={c} value={c}>
                      {categories[c]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Medio de pago">
                <select name="method">
                  {Object.entries(methods).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
              {kind === 'CASH_IN' && <PatientChoice />}
              {kind === 'CASH_IN' && (
                <Field label="Profesional para comisión">
                  <select name="doctor">
                    <option value="">Sin asignar</option>
                    {resources.data?.doctors.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {kind === 'CASH_IN' && (
                <>
                  <Field label="Tratamiento para análisis de margen">
                    <input
                      name="treatment"
                      minLength={2}
                      maxLength={160}
                      placeholder="Opcional, p. ej. restauración"
                    />
                  </Field>
                  <Field label="Costo directo de este cobro en USD">
                    <input
                      name="cost"
                      type="number"
                      step=".01"
                      min="0"
                      max="999999.99"
                      placeholder="Materiales y costos atribuibles"
                    />
                  </Field>
                </>
              )}
              <Field label="Concepto o comprobante">
                <input name="label" required minLength={2} maxLength={160} />
              </Field>
            </div>
            <Feedback error={save.error} />
            <div className="form-footer">
              <Button disabled={save.isPending || !resources.data?.sites.length}>
                Guardar movimiento
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}

export function Inventory() {
  const resources = useLocations();
  const { data: me } = useMe();
  const save = useWrite('inventory');
  const [requestKey, setKey] = useState('');
  const list = useQuery({
    queryKey: ['operations', 'inventory', me?.activeClinic.id],
    queryFn: () =>
      api<{ balances: StockBalance[]; recent: OperationRow[] }>('/operations/inventory'),
  });
  const site = (id: string | null) =>
    resources.data?.sites.find((s) => s.id === id)?.name ?? 'Sede';
  return (
    <div className="stack">
      <section className="card">
        <ActionHeader
          title="Existencias por sede"
          detail="Registra entradas y salidas por código de material. El saldo se calcula desde los movimientos."
          button="Mover inventario"
          action={() => {
            save.reset();
            setKey(crypto.randomUUID());
          }}
        />
        <Feedback error={list.error ?? resources.error} />
        {list.data?.balances.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Insumo / código</th>
                  <th>Sede</th>
                  <th>Unidades</th>
                  <th>Disponibilidad</th>
                </tr>
              </thead>
              <tbody>
                {list.data.balances.map((b) => (
                  <tr key={b.siteId + b.reference}>
                    <td>
                      {b.label}
                      <small className="ops-block">{b.reference}</small>
                    </td>
                    <td>{site(b.siteId)}</td>
                    <td>{b.units}</td>
                    <td>
                      <span
                        className={'badge ' + (!b.units ? 'bad' : b.units <= 2 ? 'warning' : 'ok')}
                      >
                        {!b.units ? 'Agotado' : b.units <= 2 ? 'Por reponer' : 'En existencia'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="Inventario por iniciar"
            text="Registra las existencias iniciales como una entrada."
          />
        )}
      </section>
      {!!list.data?.recent.length && (
        <section className="card">
          <h2>Últimos movimientos de insumos</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Sede / material</th>
                  <th>Unidades</th>
                  <th>Detalle</th>
                </tr>
              </thead>
              <tbody>
                {list.data.recent.map((r) => (
                  <tr key={r.id}>
                    <td>{fmtDate(r.createdAt)}</td>
                    <td>
                      {site(r.siteId)} · {r.reference}
                    </td>
                    <td>{r.units}</td>
                    <td>{r.data.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {requestKey && (
        <Modal title="Movimiento de inventario" onClose={() => setKey('')}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              save.mutate(
                {
                  requestKey,
                  kind: f.get('kind'),
                  siteId: f.get('site'),
                  label: f.get('label'),
                  reference: f.get('sku'),
                  quantity: Number(f.get('qty')),
                  detail: f.get('detail'),
                },
                { onSuccess: () => setKey('') },
              );
            }}
          >
            <div className="form-grid">
              <SiteField sites={resources.data?.sites ?? []} />
              <Field label="Tipo de movimiento">
                <select name="kind">
                  <option value="STOCK_IN">Entrada</option>
                  <option value="STOCK_OUT">Salida</option>
                </select>
              </Field>
              <Field label="Código de material">
                <input name="sku" list="known-codes" required maxLength={40} />
                <datalist id="known-codes">
                  {[...new Set(list.data?.balances.map((b) => b.reference))].map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              </Field>
              <Field label="Nombre del material">
                <input name="label" required minLength={2} maxLength={160} />
              </Field>
              <Field label="Cantidad en unidades">
                <input name="qty" type="number" min={1} max={999999} step="1" required />
              </Field>
              <Field label="Proveedor o motivo">
                <input name="detail" required minLength={2} maxLength={160} />
              </Field>
            </div>
            <Feedback error={save.error} />
            <div className="form-footer">
              <Button disabled={save.isPending || !resources.data?.sites.length}>
                Registrar movimiento
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

export function Laboratory() {
  const resources = useLocations();
  const { data: me } = useMe();
  const save = useWrite('lab');
  const qc = useQueryClient();
  const [requestKey, setKey] = useState('');
  const list = useQuery({
    queryKey: ['operations', 'lab', me?.activeClinic.id],
    queryFn: () => api<OperationRow[]>('/operations/lab'),
  });
  const change = useMutation({
    mutationFn: ({ id, version, status }: { id: string; version: number; status: string }) =>
      api('/operations/lab/' + id, { method: 'PATCH', body: JSON.stringify({ version, status }) }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['operations', 'lab'] }),
  });
  return (
    <section className="card">
      <ActionHeader
        title="Órdenes de laboratorio"
        detail="Sigue cada trabajo por su referencia, proveedor y fecha de entrega."
        button="Nueva orden"
        action={() => {
          setKey(crypto.randomUUID());
          save.reset();
        }}
      />
      <Feedback error={list.error ?? resources.error ?? change.error} />
      {list.data?.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Trabajo / referencia</th>
                <th>Laboratorio</th>
                <th>Entrega</th>
                <th>Estado</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((r) => {
                const s = r.data.status ?? '';
                const open = s === 'REQUESTED' || s === 'IN_PROGRESS';
                const late = open && String(r.data.dueOn) < localDay();
                return (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.label}</strong>
                      <small className="ops-block">
                        {r.data.workCode} ·{' '}
                        {resources.data?.sites.find((site) => site.id === r.siteId)?.name}
                      </small>
                    </td>
                    <td>{r.reference}</td>
                    <td>
                      {r.data.dueOn && dateLabel(r.data.dueOn)}{' '}
                      {late && <span className="badge bad">Vencida</span>}
                    </td>
                    <td>{statuses[s]}</td>
                    <td>
                      {open && (
                        <div className="row">
                          <button
                            className="text-button"
                            disabled={change.isPending}
                            onClick={() =>
                              change.mutate({
                                id: r.id,
                                version: r.version,
                                status: s === 'REQUESTED' ? 'IN_PROGRESS' : 'RECEIVED',
                              })
                            }
                          >
                            {s === 'REQUESTED' ? 'Iniciar' : 'Recibir'}
                          </button>
                          <button
                            className="text-button"
                            disabled={change.isPending}
                            onClick={() =>
                              change.mutate({ id: r.id, version: r.version, status: 'CANCELLED' })
                            }
                          >
                            Cancelar
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty
          title="Sin órdenes de laboratorio"
          text="Abre la primera orden para seguirla hasta su recepción."
        />
      )}
      {requestKey && (
        <Modal title="Nueva orden de laboratorio" onClose={() => setKey('')}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              save.mutate(
                {
                  requestKey,
                  siteId: f.get('site'),
                  workCode: f.get('code'),
                  label: f.get('label'),
                  reference: f.get('lab'),
                  dueOn: f.get('due'),
                },
                { onSuccess: () => setKey('') },
              );
            }}
          >
            <div className="form-grid">
              <SiteField sites={resources.data?.sites ?? []} />
              <Field label="Referencia de trabajo">
                <input
                  name="code"
                  required
                  minLength={2}
                  maxLength={40}
                  placeholder="LAB-2026-001"
                />
              </Field>
              <Field label="Trabajo solicitado">
                <input name="label" required minLength={2} maxLength={160} />
              </Field>
              <Field label="Laboratorio proveedor">
                <input name="lab" required minLength={2} maxLength={160} />
              </Field>
              <Field label="Fecha de entrega">
                <input name="due" type="date" required />
              </Field>
            </div>
            <Feedback error={save.error} />
            <div className="form-footer">
              <Button disabled={save.isPending || !resources.data?.sites.length}>
                Guardar orden
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}

export function TeamChat() {
  const { data: me } = useMe();
  const create = useWrite('chat');
  const [text, setText] = useState('');
  const [key, setKey] = useState(() => crypto.randomUUID());
  const list = useQuery({
    queryKey: ['operations', 'chat', me?.activeClinic.id],
    queryFn: () => api<OperationRow[]>('/operations/chat'),
    refetchInterval: 8000,
  });
  return (
    <section className="card">
      <h2>Conversación del equipo</h2>
      <p className="muted">Mensajes de coordinación visibles al personal de esta clínica.</p>
      <form
        className="ops-compose"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate(
            { requestKey: key, text },
            {
              onSuccess: () => {
                setText('');
                setKey(crypto.randomUUID());
              },
            },
          );
        }}
      >
        <Field label="Mensaje para el equipo">
          <textarea
            value={text}
            required
            maxLength={600}
            rows={2}
            onChange={(e) => setText(e.target.value)}
          />
        </Field>
        <Button disabled={!text.trim() || create.isPending}>Publicar mensaje</Button>
      </form>
      <Feedback error={list.error ?? create.error} />
      <div className="ops-thread">
        {list.data?.map((row) => (
          <article key={row.id}>
            <strong>{row.data.author}</strong> <small>{fmtDate(row.createdAt)}</small>
            <p>{row.label}</p>
          </article>
        ))}
      </div>
      {!list.data?.length && <p className="muted">El equipo aún no ha publicado mensajes.</p>}
    </section>
  );
}
