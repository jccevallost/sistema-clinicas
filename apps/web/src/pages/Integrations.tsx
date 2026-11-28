import { IntegrationSettings } from '../components/IntegrationSettings';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { can, useMe } from '../session';
import { Feedback } from '../components/PracticeUI';
export function Integrations() {
  const { data: me } = useMe(),
    allowed = can(me, 'config:clinic');
  const usage = useQuery({
    queryKey: ['integration-smile', me?.activeClinic.id],
    enabled: allowed,
    queryFn: () =>
      api<{
        enabled: boolean;
        attempts: number;
        generated: number;
        estimated: number;
        model: string;
        limit: number;
        terms: { country: string; region: string; regionNote: string };
      }>('/integrations/smile'),
  });
  if (!allowed) return <p>Configuración de la clínica.</p>;
  const current = usage.data;
  return (
    <main className="stack">
      <h1>Integraciones</h1>
      <IntegrationSettings />
      <Feedback error={usage.error} />
      {current && (
        <section className="card">
          <h2>Gemini · Simulación de sonrisa</h2>
          <p>
            {current.enabled ? 'Configurado' : 'Pendiente de configuración'} · {current.model}
          </p>
          {!current.enabled && (
            <p>
              El envío de fotos requiere una cuenta de Google Cloud, un destino declarado y un
              acuerdo particular que autorice este uso clínico.
            </p>
          )}
          {current.terms.country && (
            <p>
              {current.terms.country} · {current.terms.region} · {current.terms.regionNote}
            </p>
          )}
          <h3>Últimos 30 días</h3>
          <dl>
            <dt>Solicitudes al proveedor preparadas</dt>
            <dd>{current.attempts}</dd>
            <dt>Ilustraciones guardadas</dt>
            <dd>{current.generated}</dd>
            <dt>Costo estimado de imágenes de salida</dt>
            <dd>
              {new Intl.NumberFormat('es-EC', {
                style: 'currency',
                currency: 'USD',
                minimumFractionDigits: 3,
              }).format(current.estimated)}
            </dd>
            <dt>Límite diario por paciente</dt>
            <dd>{current.limit}</dd>
          </dl>
        </section>
      )}
    </main>
  );
}
