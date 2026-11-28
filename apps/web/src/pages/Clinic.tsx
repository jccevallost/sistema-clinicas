import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MODULE_CODES, type ModuleCode } from '@dental/domain';
import { Button, Field } from '@dental/ui';
import { api, HttpError } from '../api';
import { MODULE_LABELS } from './MyDay';

type Clinic = {
  id: string;
  name: string;
  legalName: string | null;
  ruc: string | null;
  slug: string;
  brandColors: { primary?: string };
  deploymentMode: string;
  settings: { sessionIdleMinutes?: number; messagingWindow?: { start: string; end: string } };
  sites: Array<{ id: string; name: string; address: string | null }>;
  modules: Array<{ moduleCode: ModuleCode; enabled: boolean }>;
};
type Usage = { metric: string; quantity: string; costUsd: string };
const MODULE_HELP: Record<ModuleCode, string> = {
  BASE: 'Agenda, pacientes, ficha, odontograma, presupuestos (obligatorio)',
  COMMERCIAL: 'Web pública, reserva en línea, chatbot, CRM, presupuesto visual',
  TRACE: 'Fases, protocolos, tareas, checklist, consentimientos, lotes, kits, laboratorio',
  FINANCE: 'Cobros (Deuna, tarjeta), cuotas, caja, facturación SRI, comisiones, inventario',
  LOYALTY: 'Recall, membresías, referidos, garantías, encuestas, campañas',
};

export function ClinicPage() {
  const qc = useQueryClient();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // Cambio optimista: el interruptor responde al instante y se revierte si el servidor lo rechaza.
  const [pending, setPending] = useState<Partial<Record<ModuleCode, boolean>>>({});
  const clinic = useQuery({ queryKey: ['clinic'], queryFn: () => api<Clinic>('/clinics/current') });
  const usage = useQuery({
    queryKey: ['usage'],
    queryFn: () => api<Usage[]>('/clinics/current/usage'),
  });
  const done = (text: string) => {
    setMsg({ ok: true, text });
    void qc.invalidateQueries();
  };
  const fail = (e: unknown) =>
    setMsg({
      ok: false,
      text:
        e instanceof HttpError
          ? `${e.message}${e.body.fields ? ' ' + Object.values(e.body.fields).join(' · ') : ''}`
          : 'No se pudo guardar.',
    });
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api('/clinics/current', { method: 'PATCH', body: JSON.stringify(body) }),
    onSuccess: () => done('Datos de la clínica guardados.'),
    onError: fail,
  });
  const toggle = useMutation({
    mutationFn: (body: { module: ModuleCode; enabled: boolean }) =>
      api('/clinics/current/modules', { method: 'PUT', body: JSON.stringify(body) }),
    onMutate: (v) => setPending((p) => ({ ...p, [v.module]: v.enabled })),
    onSuccess: (_d, v) =>
      done(
        `Módulo ${MODULE_LABELS[v.module]} ${v.enabled ? 'activado' : 'desactivado'}. Se publicó el evento clinic.module_changed.`,
      ),
    onError: (e, v) => {
      setPending((p) => {
        const n = { ...p };
        delete n[v.module];
        return n;
      });
      fail(e);
    },
  });
  if (!clinic.data) return <p>Cargando…</p>;
  const c = clinic.data;
  const enabled = new Map(c.modules.map((m) => [m.moduleCode, m.enabled]));
  return (
    <div className="stack">
      <div>
        <h1>Clínica y módulos</h1>
        <p className="lead">
          Configuración sin código. Modo de despliegue:{' '}
          <span className="badge accent">
            {c.deploymentMode === 'DEDICATED' ? 'Instancia propia' : 'SaaS'}
          </span>
        </p>
      </div>
      {msg && (
        <p className={msg.ok ? 'ok-box' : 'alert'} role="status">
          {msg.text}
        </p>
      )}
      <form
        className="card"
        aria-label="Datos de la clínica"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          save.mutate({
            name: f.get('name'),
            legalName: f.get('legalName') || undefined,
            ruc: f.get('ruc') || undefined,
            brandColors: { primary: f.get('primary') },
            settings: { sessionIdleMinutes: Number(f.get('idle')) },
          });
        }}
      >
        <h2>Datos y marca de la clínica</h2>
        <div className="row">
          <Field label="Nombre comercial">
            <input name="name" defaultValue={c.name} required />
          </Field>
          <Field label="Razón social">
            <input name="legalName" defaultValue={c.legalName ?? ''} />
          </Field>
          <Field label="RUC (13 dígitos)">
            <input name="ruc" defaultValue={c.ruc ?? ''} pattern="\d{13}" />
          </Field>
        </div>
        <div className="row">
          <Field label="Color de la marca">
            <input
              name="primary"
              type="color"
              defaultValue={c.brandColors.primary ?? '#0b5fa5'}
              style={{ padding: 4, width: 80 }}
            />
          </Field>
          <Field label="Cierre de sesión por inactividad (minutos)">
            <input
              name="idle"
              type="number"
              min={5}
              max={480}
              defaultValue={c.settings.sessionIdleMinutes ?? 30}
            />
          </Field>
        </div>
        <Button type="submit">Guardar</Button>
      </form>
      <section className="card">
        <h2>Sedes</h2>
        <ul>
          {c.sites.map((s) => (
            <li key={s.id}>
              <strong>{s.name}</strong> <span className="muted">{s.address}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className="card">
        <h2>Módulos contratados</h2>
        {MODULE_CODES.map((m) => (
          <label key={m} className="toggle">
            <span>
              <strong>{MODULE_LABELS[m]}</strong>
              <div className="muted small">{MODULE_HELP[m]}</div>
            </span>
            <input
              type="checkbox"
              checked={pending[m] ?? enabled.get(m) ?? false}
              disabled={m === 'BASE'}
              onChange={(e) => toggle.mutate({ module: m, enabled: e.target.checked })}
              aria-label={`Módulo ${MODULE_LABELS[m]}`}
            />
          </label>
        ))}
        <p className="muted small">
          Con un módulo desactivado, sus pantallas y rutas de la API responden "módulo no activo".
          Pruébelo con Financiero y la página de Cobro con Deuna.
        </p>
      </section>
      <section className="card">
        <h2>Consumo del mes (costo real medido)</h2>
        {usage.data?.length ? (
          <table>
            <thead>
              <tr>
                <th>Métrica</th>
                <th>Cantidad</th>
                <th>Costo USD</th>
              </tr>
            </thead>
            <tbody>
              {usage.data.map((u) => (
                <tr key={u.metric}>
                  <td>{u.metric}</td>
                  <td>{Number(u.quantity)}</td>
                  <td>{Number(u.costUsd).toFixed(4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">
            Aún no hay consumo este mes. Aquí aparecerán los mensajes de WhatsApp por categoría,
            tokens de IA y facturas, al costo real (sin topes artificiales).
          </p>
        )}
      </section>
    </div>
  );
}
