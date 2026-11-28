import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ROLE_LABELS, ROLES, type Role } from '@dental/domain';
import { Button, Field } from '@dental/ui';
import { api, HttpError } from '../api';

type Member = {
  id: string;
  role: Role;
  active: boolean;
  specialty: string | null;
  user: { fullName: string; email: string; totpEnabled: boolean };
};
const ASSIGNABLE = ROLES.filter((r) => r !== 'PATIENT' && r !== 'LAB_EXTERNAL');

export function Team() {
  const qc = useQueryClient();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const list = useQuery({
    queryKey: ['memberships'],
    queryFn: () => api<Member[]>('/memberships'),
  });
  const onError = (e: unknown) =>
    setMsg({ ok: false, text: e instanceof HttpError ? e.message : 'No se pudo guardar.' });
  const patch = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      api(`/memberships/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    onSuccess: () => {
      setMsg({ ok: true, text: 'Cambio guardado y auditado.' });
      void qc.invalidateQueries({ queryKey: ['memberships'] });
    },
    onError,
  });
  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api('/memberships', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => {
      setMsg({
        ok: true,
        text: 'Usuario agregado. Si el correo ya existía en otra clínica, se reutilizó la misma cuenta.',
      });
      void qc.invalidateQueries({ queryKey: ['memberships'] });
    },
    onError,
  });
  return (
    <div className="stack">
      <div>
        <h1>Equipo y roles</h1>
        <p className="lead">
          Usuarios ilimitados. Un especialista puede trabajar en varias clínicas con un solo acceso;
          cada clínica ve solo sus datos.
        </p>
      </div>
      {msg && (
        <p className={msg.ok ? 'ok-box' : 'alert'} role="status">
          {msg.text}
        </p>
      )}
      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Persona</th>
              <th>Rol</th>
              <th>2FA</th>
              <th>Acceso</th>
            </tr>
          </thead>
          <tbody>
            {list.data?.map((m) => (
              <tr key={m.id}>
                <td>
                  <strong>{m.user.fullName}</strong>
                  <div className="muted small">
                    {m.user.email}
                    {m.specialty ? ` · ${m.specialty}` : ''}
                  </div>
                </td>
                <td>
                  <select
                    aria-label={`Rol de ${m.user.fullName}`}
                    value={m.role}
                    onChange={(e) => patch.mutate({ id: m.id, body: { role: e.target.value } })}
                    style={{ minHeight: 44, borderRadius: 10 }}
                  >
                    {ASSIGNABLE.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  {m.user.totpEnabled ? (
                    <span className="badge ok">Activo</span>
                  ) : (
                    <span className="badge">No</span>
                  )}
                </td>
                <td>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={m.active}
                      onChange={(e) =>
                        patch.mutate({ id: m.id, body: { active: e.target.checked } })
                      }
                    />{' '}
                    {m.active ? 'Activo' : 'Desactivado'}
                  </label>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form
        className="card"
        aria-label="Agregar persona"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          create.mutate({
            email: f.get('email'),
            fullName: f.get('fullName'),
            role: f.get('role'),
            specialty: f.get('specialty') || undefined,
            initialPassword: f.get('password') || undefined,
          });
          e.currentTarget.reset();
        }}
      >
        <h2>Agregar persona</h2>
        <div className="row">
          <Field label="Nombre completo">
            <input name="fullName" required />
          </Field>
          <Field label="Correo">
            <input name="email" type="email" required />
          </Field>
        </div>
        <div className="row">
          <Field label="Rol">
            <select name="role" defaultValue="DENTIST">
              {ASSIGNABLE.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Especialidad">
            <input name="specialty" placeholder="Opcional" />
          </Field>
          <Field label="Contraseña inicial (mín. 12)">
            <input name="password" type="password" minLength={12} autoComplete="new-password" />
          </Field>
        </div>
        <Button type="submit">Agregar</Button>
      </form>
    </div>
  );
}
