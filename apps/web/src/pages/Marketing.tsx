import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Field, Button } from '@dental/ui';
import { localDay } from '@dental/shared';
import { api } from '../api';
import { useMe } from '../session';
import { Feedback, Empty, money, Modal } from '../components/PracticeUI';
import { Icon } from '../components/Icon';
import { PairBars } from '../operations/Report';
import '../operations/operations.css';
type Row = {
  platform: string;
  campaignId: string;
  name: string;
  spend: number;
  expenseDays: number;
  chats: number;
  bookings: number;
  accepted: number;
  closed: number;
  collected: number;
  invoiced: number;
};
type Report = {
  connected: string[];
  rows: Row[];
  unassignedBookings: number;
  unassignedClosed: number;
};
const sources = ['Meta', 'Google', 'TikTok'];
export function Marketing() {
  const today = localDay(),
    { data: me } = useMe(),
    qc = useQueryClient();
  const [from, setFrom] = useState(today.slice(0, 7) + '-01'),
    [to, setTo] = useState(today),
    [dialog, setDialog] = useState<'cost' | 'link' | null>(null);
  const [platform, setPlatform] = useState('Meta'),
    [name, setName] = useState(''),
    [id, setId] = useState(''),
    [copied, setCopied] = useState(false);
  const query = useQuery({
    queryKey: ['marketing-report', from, to],
    queryFn: () => api<Report>('/marketing/report?from=' + from + '&to=' + to),
    enabled: !!from && !!to,
  });
  const save = useMutation({
    mutationFn: (f: FormData) =>
      api('/marketing/spend', {
        method: 'POST',
        body: JSON.stringify([
          {
            platform,
            campaignId: id.trim(),
            name: name.trim(),
            day: f.get('day'),
            currency: 'USD',
            cents: Math.round(Number(f.get('amount')) * 100),
          },
        ]),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['marketing-report'] });
      setDialog(null);
    },
  });
  const sync = useMutation({
    mutationFn: (platform: string) =>
      api<{ count: number }>('/marketing/sync', {
        method: 'POST',
        body: JSON.stringify({ platform, from, to }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['marketing-report'] });
    },
  });
  const rows = query.data?.rows ?? [],
    total = (key: 'spend' | 'bookings' | 'closed' | 'collected') =>
      rows.reduce((sum, r) => sum + r[key], 0);
  const url =
    location.origin +
    '/reservar/' +
    me?.activeClinic.id +
    '?' +
    new URLSearchParams({
      utm_source: platform.toLowerCase(),
      utm_medium: 'cpc',
      utm_id: id.trim(),
      utm_campaign: name.trim(),
    }).toString();
  function open(kind: 'link' | 'cost') {
    setDialog(kind);
    setCopied(false);
    save.reset();
  }
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Atribución de marketing</h1>
          <p className="lead">Inversión, chats, citas y tratamientos por campaña.</p>
        </div>
        <div className="contact-actions">
          <Button variant="secondary" onClick={() => open('cost')}>
            Registrar inversión
          </Button>
          <Button onClick={() => open('link')}>Crear enlace de campaña</Button>
        </div>
      </div>
      <section className="card">
        <div className="form-grid">
          <Field label="Desde">
            <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="Hasta">
            <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
        <div className="contact-actions">
          {sources.map((p) =>
            query.data?.connected.includes(p) ? (
              <Button
                key={p}
                variant="secondary"
                disabled={sync.isPending}
                onClick={() => sync.mutate(p)}
              >
                Sincronizar {p} Ads
              </Button>
            ) : (
              <small className="muted" key={p}>
                {p} Ads · sin cuenta conectada
              </small>
            ),
          )}
        </div>
        <Feedback
          error={sync.error}
          success={sync.data ? sync.data.count + ' totales diarios recibidos.' : undefined}
        />
      </section>
      <div className="grid">
        {[
          [
            rows.some((r) => r.expenseDays) ? money(total('spend')) : 'Sin registro',
            'Inversión registrada',
          ],
          [total('bookings'), 'Citas atribuidas'],
          [money(total('closed')), 'Tratamientos aceptados'],
          [money(total('collected')), 'Cobros atribuidos'],
        ].map(([n, t]) => (
          <div className="card stat-card" key={t}>
            <div>
              <div className="stat-label">{t}</div>
              <strong className="stat">{n}</strong>
            </div>
          </div>
        ))}
      </div>
      <section className="card">
        <div className="card-header">
          <div>
            <h2>Rendimiento por campaña</h2>
            <p>Último contacto atribuible dentro de los 90 días previos a cada conversión.</p>
          </div>
          <Icon name="grid" />
        </div>
        <Feedback error={query.error} />
        {rows.length ? (
          <>
            <h3>Recuperación de la inversión</h3>
            <PairBars
              legend={['Cobrado', 'Inversión']}
              rows={rows.map((r) => ({ label: r.name.split(' ')[0]!, a: r.collected, b: r.spend }))}
            />
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    {[
                      'Campaña',
                      'Inversión',
                      'Chats únicos',
                      'Citas',
                      'Planes aceptados',
                      'Valor aceptado',
                      'Facturado',
                      'Cobros',
                      'Cobros / inversión',
                    ].map((t) => (
                      <th key={t}>{t}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.platform + r.campaignId}>
                      <td>
                        <strong>{r.name}</strong>
                        <div className="muted small">
                          {r.platform} · {r.campaignId}
                        </div>
                      </td>
                      <td>{r.expenseDays ? money(r.spend) : 'Sin registro'}</td>
                      <td>{r.chats}</td>
                      <td>{r.bookings}</td>
                      <td>{r.accepted}</td>
                      <td>{money(r.closed)}</td>
                      <td>{money(r.invoiced)}</td>
                      <td>{money(r.collected)}</td>
                      <td>{r.spend ? (r.collected / r.spend).toFixed(2) + '×' : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          !query.isFetching && (
            <Empty
              title="Sin campañas registradas en este período"
              text="Genera un enlace con identificador de campaña y registra el gasto diario del administrador de anuncios."
            />
          )
        )}
        <p className="note">
          Sin campaña identificada en el período · {query.data?.unassignedBookings ?? 0} citas y{' '}
          {money(query.data?.unassignedClosed ?? 0)} en presupuestos aceptados. Se excluyen citas
          canceladas. La inversión refleja los días importados o registrados.
        </p>
      </section>
      {dialog && (
        <Modal
          title={dialog === 'cost' ? 'Registrar inversión diaria' : 'Enlace de campaña'}
          onClose={() => setDialog(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (dialog === 'cost') save.mutate(new FormData(e.currentTarget));
              else
                void navigator.clipboard
                  .writeText(url)
                  .then(() => setCopied(true))
                  .catch(() => setCopied(false));
            }}
          >
            <div className="form-grid">
              <Field label="Plataforma">
                <select
                  value={platform}
                  onChange={(e) => {
                    setPlatform(e.target.value);
                    setCopied(false);
                  }}
                >
                  {sources.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </Field>
              <Field label="ID de campaña en la plataforma">
                <input
                  value={id}
                  maxLength={240}
                  required
                  onChange={(e) => {
                    setId(e.target.value);
                    setCopied(false);
                  }}
                />
              </Field>
              <Field label="Nombre de campaña">
                <input
                  value={name}
                  maxLength={240}
                  required
                  onChange={(e) => {
                    setName(e.target.value);
                    setCopied(false);
                  }}
                />
              </Field>
              {dialog === 'cost' && (
                <>
                  <Field label="Día de inversión">
                    <input name="day" type="date" max={today} defaultValue={today} required />
                  </Field>
                  <Field label="Inversión del día (USD)">
                    <input name="amount" type="number" min="0" step=".01" required />
                  </Field>
                </>
              )}
            </div>
            {dialog === 'cost' ? (
              <p className="note">
                Registrar el mismo día, plataforma y campaña actualiza el total diario.
              </p>
            ) : (
              id.trim() &&
              name.trim() && (
                <Field label="Destino para el anuncio">
                  <textarea readOnly value={url} rows={3} />
                </Field>
              )
            )}
            <Feedback error={save.error} />
            <div className="form-footer">
              <Button disabled={save.isPending}>
                {dialog === 'cost'
                  ? 'Guardar inversión'
                  : copied
                    ? 'Enlace copiado'
                    : 'Copiar enlace'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
