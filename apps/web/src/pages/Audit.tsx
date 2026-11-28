import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ROLE_LABELS, type Role } from '@dental/domain';
import { Field } from '@dental/ui';
import { api } from '../api';
import { fmtDate } from '../session';

type Row = {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  actorRole: Role | null;
  ip: string | null;
  requestId: string | null;
  at: string;
  hash: string;
};
const ACTION: Record<string, string> = {
  READ: 'Lectura',
  CREATE: 'Creación',
  UPDATE: 'Cambio',
  DELETE: 'Eliminación',
  EXPORT: 'Exportación',
  DOWNLOAD: 'Descarga',
  SHARE: 'Compartido',
  LOGIN: 'Inicio de sesión',
  LOGIN_FAILED: 'Intento fallido',
  LOGOUT: 'Cierre de sesión',
  SWITCH_CLINIC: 'Cambio de clínica',
  TOTP_ENABLED: '2FA activado',
  PERMISSION_DENIED: 'Acceso denegado',
};

export function Audit() {
  const [entity, setEntity] = useState('');
  const verify = useQuery({
    queryKey: ['audit-verify'],
    queryFn: () =>
      api<{ intact: boolean; problems: Array<{ id: string | null; problem: string }> }>(
        '/audit/verify',
      ),
  });
  const rows = useQuery({
    queryKey: ['audit', entity],
    queryFn: () =>
      api<Row[]>(`/audit?limit=200${entity ? `&entity=${encodeURIComponent(entity)}` : ''}`),
  });
  return (
    <div className="stack">
      <div>
        <h1>Auditoría</h1>
        <p className="lead">
          Registro inmutable: nadie puede modificar ni borrar estas filas, ni siquiera el
          administrador de la base. Cada fila guarda el hash de la anterior.
        </p>
      </div>
      <div className={verify.data?.intact ? 'ok-box' : 'alert'} role="status" data-testid="cadena">
        {verify.data
          ? verify.data.intact
            ? '✔ Cadena íntegra: ningún registro fue alterado ni eliminado.'
            : `⚠ ${verify.data.problems.length} problema(s) en la cadena.`
          : 'Verificando cadena…'}
      </div>
      <div className="card">
        <Field label="Filtrar por entidad">
          <select value={entity} onChange={(e) => setEntity(e.target.value)}>
            <option value="">Todas</option>
            {[
              'patient',
              'clinical_alerts',
              'clinical_alert',
              'membership',
              'clinic',
              'clinic_module',
              'session',
              'permission',
              'qr_charge',
            ].map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </Field>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Acción</th>
                <th>Entidad</th>
                <th>Rol</th>
                <th>IP</th>
                <th>Hash</th>
              </tr>
            </thead>
            <tbody>
              {rows.data?.map((r) => (
                <tr key={r.id}>
                  <td className="small">{fmtDate(r.at)}</td>
                  <td>
                    <span
                      className={`badge ${r.action === 'PERMISSION_DENIED' || r.action === 'LOGIN_FAILED' ? 'bad' : r.action === 'READ' ? 'accent' : ''}`}
                    >
                      {ACTION[r.action] ?? r.action}
                    </span>
                  </td>
                  <td className="small">
                    {r.entity}
                    {r.entityId ? (
                      <div className="muted mono">{r.entityId.slice(0, 18)}</div>
                    ) : null}
                  </td>
                  <td className="small">{r.actorRole ? ROLE_LABELS[r.actorRole] : '—'}</td>
                  <td className="small mono">{r.ip ?? '—'}</td>
                  <td className="small mono">{r.hash.slice(0, 10)}…</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
