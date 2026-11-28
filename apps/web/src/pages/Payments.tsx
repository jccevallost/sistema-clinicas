import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { Button, Field } from '@dental/ui';
import { api, HttpError } from '../api';

type Charge = {
  provider: 'DEUNA' | 'SIMULATOR';
  providerReference: string;
  status: string;
  amount: string;
  description: string;
  display: { kind: 'simulated-qr'; payload: string } | { kind: 'deuna-widget'; orderToken: string };
};
type Status = {
  providerReference: string;
  status: 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED' | 'REFUNDED';
  rawStatus: string | null;
};
const LABEL: Record<Status['status'], string> = {
  PENDING: 'Pendiente de pago',
  SUCCEEDED: 'Pagado',
  FAILED: 'Rechazado',
  CANCELLED: 'Vencido / anulado',
  REFUNDED: 'Reembolsado',
};

export function Payments() {
  const [charge, setCharge] = useState<Charge | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [webhook, setWebhook] = useState<{
    externalId: string;
    signatureVerified: boolean;
    duplicate: boolean;
  } | null>(null);
  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<Charge>('/payments/qr', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: (c) => {
      setCharge(c);
      setWebhook(null);
      setError(null);
    },
    onError: (e) => setError(e instanceof HttpError ? e.message : 'No se pudo crear el cobro.'),
  });
  const status = useQuery({
    queryKey: ['qr', charge?.providerReference],
    queryFn: () => api<Status>(`/payments/qr/${charge!.providerReference}`),
    enabled: !!charge,
    refetchInterval: (q) => (q.state.data?.status === 'PENDING' ? 2000 : false),
  });
  const pay = useMutation({
    mutationFn: () =>
      api<{ externalId: string; signatureVerified: boolean; duplicate: boolean }>(
        `/payments/qr/${charge!.providerReference}/simulate-paid`,
        { method: 'POST' },
      ),
    onSuccess: (r) => {
      setWebhook(r);
      void status.refetch();
    },
  });
  useEffect(() => {
    if (charge?.display.kind === 'simulated-qr')
      void QRCode.toDataURL(charge.display.payload, { margin: 1, width: 220 }).then(setQr);
    else setQr(null);
  }, [charge]);
  const s = status.data?.status;
  return (
    <div className="stack">
      <div>
        <h1>Cobro con Deuna</h1>
        <p className="lead">
          El paciente paga escaneando el QR con la app Deuna (Banco Pichincha). La confirmación
          llega firmada por DEUNA; los botones del widget no cuentan como pago.
        </p>
      </div>
      <p className="note small">
        En este equipo funciona con el <strong>simulador de Deuna</strong> (mismo contrato que
        DEUNA: orden, estados y aviso firmado). Con las credenciales de sandbox se cambia a la
        integración real sin tocar esta pantalla.
      </p>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      <form
        className="card row"
        aria-label="Nuevo cobro"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          create.mutate({ amount: f.get('amount'), description: f.get('description') });
        }}
      >
        <Field label="Monto (USD)">
          <input
            name="amount"
            inputMode="decimal"
            defaultValue="45.00"
            pattern="\d{1,7}(\.\d{1,2})?"
            required
          />
        </Field>
        <Field label="Concepto">
          <input name="description" defaultValue="Anticipo de tratamiento" required />
        </Field>
        <Button type="submit" disabled={create.isPending}>
          Generar QR de cobro
        </Button>
      </form>
      {charge && (
        <section className="card">
          <h2>
            Cobro de ${charge.amount} — {charge.description}
          </h2>
          <div className="row" style={{ alignItems: 'flex-start', gap: 24 }}>
            {qr ? (
              <img className="qr" src={qr} alt="Código QR de pago Deuna" />
            ) : (
              <p className="muted">
                Con DEUNA real, el QR o el código de 6 dígitos lo muestra su widget.
              </p>
            )}
            <div className="stack" style={{ minWidth: 260, flex: 1 }}>
              <dl className="kv">
                <dt>Estado</dt>
                <dd>
                  <span
                    className={`badge ${s === 'SUCCEEDED' ? 'ok' : s === 'PENDING' ? 'accent' : 'bad'}`}
                    data-testid="estado-cobro"
                  >
                    {s ? LABEL[s] : '…'}
                  </span>
                </dd>
                <dt>Referencia</dt>
                <dd className="mono">{charge.providerReference}</dd>
                <dt>Estado DEUNA</dt>
                <dd className="mono">{status.data?.rawStatus ?? '—'}</dd>
              </dl>
              {charge.provider === 'SIMULATOR' && s === 'PENDING' && (
                <Button onClick={() => pay.mutate()} disabled={pay.isPending}>
                  Simular: el paciente pagó
                </Button>
              )}
              {webhook && (
                <p className="ok-box small">
                  Webhook recibido con firma{' '}
                  {webhook.signatureVerified ? 'verificada (HMAC-SHA256)' : 'inválida'} · id{' '}
                  <code>{webhook.externalId}</code> ·{' '}
                  {webhook.duplicate ? 'duplicado ignorado' : 'registrado una sola vez'}
                </p>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
