import { useMe } from '../session';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ROLE_LABELS, ROLES, type Role } from '@dental/domain';
import { Button, Field } from '@dental/ui';
import { api, HttpError } from '../api';
import { Modal } from '../components/PracticeUI';
import { Icon } from '../components/Icon';

type Member = {
  id: string;
  role: Role;
  active: boolean;
  specialty: string | null;
  assignments: { siteId: string }[];
  user: { fullName: string; email: string; totpEnabled: boolean };
};
const ASSIGNABLE = ROLES.filter((r) => r !== 'PATIENT' && r !== 'LAB_EXTERNAL');

export function Team() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const list = useQuery({
    queryKey: ['memberships'],
    queryFn: () => api<Member[]>('/memberships'),
  });
  const onError = (e: unknown) =>
    setMsg({ ok: false, text: e instanceof HttpError ? e.message : 'No se pudo guardar.' });
  const assign = useMutation({
    mutationFn: ({ id, siteIds }: { id: string; siteIds: string[] }) =>
      api('/sites/assignments/' + id, { method: 'PUT', body: JSON.stringify({ siteIds }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['memberships'] }),
    onError,
  });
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
        text: 'Usuario agregado al equipo.',
      });
      void qc.invalidateQueries({ queryKey: ['memberships'] });
    },
    onError,
  });
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Equipo y roles</h1>
          <p className="lead">Asigna a cada persona su rol y las sucursales donde trabaja.</p>
        </div>
        <Button onClick={() => setAdding(true)}>
          <Icon name="plus" size={16} /> Agregar persona
        </Button>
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
              <th>Sucursales</th>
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
                  {m.role === 'OWNER' ? (
                    'Todas las sucursales'
                  ) : (
                    <div className="site-chips">
                      {me?.branches.sites.map((s) => {
                        const ids = m.assignments.map((a) => a.siteId),
                          checked = ids.includes(s.id);
                        return (
                          <label key={s.id} className="check">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={
                                !me.branches.all ||
                                assign.isPending ||
                                (checked && ids.length === 1)
                              }
                              onChange={() =>
                                assign.mutate({
                                  id: m.id,
                                  siteIds: checked
                                    ? ids.filter((id) => id !== s.id)
                                    : [...ids, s.id],
                                })
                              }
                            />
                            {s.name}
                          </label>
                        );
                      })}
                    </div>
                  )}
                </td>
                <td>
                  {m.user.totpEnabled ? (
                    <span className="badge ok">Activo</span>
                  ) : (
                    <span className="badge">No</span>
                  )}
                </td>
                <td>
                  <label className="toggle-inline">
                    <input
                      type="checkbox"
                      aria-label={`Acceso de ${m.user.fullName}`}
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
      {adding && (
        <Modal title="Agregar persona" onClose={() => setAdding(false)} wide>
          <form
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
              setAdding(false);
            }}
          >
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
            <div className="form-footer">
              <Button type="button" variant="secondary" onClick={() => setAdding(false)}>
                Cancelar
              </Button>
              <Button type="submit">Agregar</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
