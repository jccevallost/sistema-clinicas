import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Button, Field } from '@dental/ui';
import type { PracticeRecord } from '@dental/shared';
import { api } from '../api';
import { can, useMe, fmtDate } from '../session';
import { addDays, dateLabel, localDay } from '../practice';
import { Icon } from '../components/Icon';
import {
  Empty,
  Feedback,
  Modal,
  Status,
  useRecords,
  useResources,
  useSave,
} from '../components/PracticeUI';
import type { Patient } from './Patients';
export function Referrals({ patientId }: { patientId?: string }) {
  const { data: me } = useMe();
  const list = useRecords('REFERRAL', patientId);
  const save = useSave('REFERRAL');
  const resources = useResources();
  const [show, setShow] = useState(false);
  const [selected, setSelected] = useState<PracticeRecord<'REFERRAL'> | null>(null);
  const patients = useQuery({
    queryKey: ['patients', 'all'],
    queryFn: () => api<Patient[]>('/patients?limit=50'),
  });
  const name = (id: string | null) => {
    const p = patients.data?.find((p) => p.id === id);
    return p ? `${p.firstName} ${p.lastName}` : 'Paciente asignado';
  };
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          {!patientId && <span className="eyebrow">CONTINUIDAD ENTRE PROFESIONALES</span>}
          <h1 style={patientId ? { fontSize: 24 } : undefined}>Interconsultas</h1>
          <p className="lead">Solicitud, responsable, respuesta y cierre en un mismo recorrido.</p>
        </div>
        {can(me, 'phase:assign') && (
          <Button
            onClick={() => {
              save.reset();
              setShow(true);
            }}
          >
            <Icon name="plus" size={18} />
            Nueva interconsulta
          </Button>
        )}
      </div>
      <Feedback error={list.error ?? resources.error ?? patients.error} />
      <div className="grid">
        {[
          ['REQUESTED', 'Por aceptar'],
          ['ACCEPTED', 'En seguimiento'],
          ['COMPLETED', 'Completadas'],
        ].map(([state, label]) => (
          <div className="card stat-card" key={state}>
            <div>
              <div className="stat-label">{label}</div>
              <div className="stat">
                {list.data?.filter((r) => r.data.status === state).length ?? 0}
              </div>
            </div>
            <span className="stat-icon purple">
              <Icon name="referral" />
            </span>
          </div>
        ))}
      </div>
      <section className="card table-card">
        {list.data?.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Paciente / motivo</th>
                  <th>Especialista</th>
                  <th>Fecha límite</th>
                  <th>Estado</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.data.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Link to={`/pacientes/${r.patientId}`}>
                        <strong>{name(r.patientId)}</strong>
                      </Link>
                      <div className="muted">
                        {r.data.specialty} · {r.data.reason}
                      </div>
                      {r.data.priority === 'URGENT' && (
                        <span className="badge bad">Prioridad alta</span>
                      )}
                    </td>
                    <td>
                      {resources.data?.doctors.find((d) => d.id === r.memberId)?.user.fullName ??
                        'Profesional asignado'}
                    </td>
                    <td>
                      {dateLabel(r.data.dueDate)}
                      {r.data.dueDate < localDay() &&
                        ['REQUESTED', 'ACCEPTED'].includes(r.data.status) && (
                          <div className="badge warning">Plazo vencido</div>
                        )}
                    </td>
                    <td>
                      <Status value={r.data.status} />
                    </td>
                    <td>
                      <button
                        className="text-button"
                        onClick={() => {
                          save.reset();
                          setSelected(r);
                        }}
                      >
                        Revisar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="Un equipo conectado"
            text="Solicita la valoración de un especialista y conserva su respuesta en la historia del paciente."
          />
        )}
      </section>
      {show && (
        <Modal title="Nueva interconsulta" onClose={() => setShow(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              save.mutate(
                {
                  patientId: patientId ?? String(f.get('patient')),
                  memberId: String(f.get('member')),
                  data: {
                    specialty: String(f.get('specialty')),
                    reason: String(f.get('reason')),
                    priority: String(f.get('priority')) as 'NORMAL' | 'URGENT',
                    dueDate: String(f.get('due')),
                    status: 'REQUESTED',
                    response: '',
                  },
                },
                { onSuccess: () => setShow(false) },
              );
            }}
          >
            {!patientId && (
              <Field label="Paciente">
                <select name="patient" required>
                  <option value="">Seleccionar paciente</option>
                  {patients.data?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.firstName} {p.lastName}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Profesional responsable">
              <select name="member" required>
                <option value="">Seleccionar profesional</option>
                {resources.data?.doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.user.fullName} · {d.specialty ?? 'General'}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Especialidad solicitada">
              <input name="specialty" required placeholder="Ej. Endodoncia" />
            </Field>
            <Field label="Motivo de interconsulta">
              <textarea name="reason" required />
            </Field>
            <div className="form-grid">
              <Field label="Prioridad">
                <select name="priority">
                  <option value="NORMAL">Normal</option>
                  <option value="URGENT">Alta</option>
                </select>
              </Field>
              <Field label="Responder antes de">
                <input name="due" type="date" required defaultValue={addDays(localDay(), 7)} />
              </Field>
            </div>
            <Feedback error={save.error} />
            <div className="form-footer">
              <Button disabled={save.isPending}>Crear solicitud</Button>
            </div>
          </form>
        </Modal>
      )}
      {selected && (
        <Modal
          title={`Interconsulta · ${selected.data.specialty}`}
          onClose={() => setSelected(null)}
        >
          <div className="stack">
            <div>
              <h3>{name(selected.patientId)}</h3>
              <p className="muted">{selected.data.reason}</p>
              <Status value={selected.data.status} />
            </div>
            <p className="tiny muted">
              Creada {fmtDate(selected.createdAt)} · Actualizada {fmtDate(selected.updatedAt)} ·
              Versión {selected.version}
            </p>
            <Feedback error={save.error} />
            {can(me, 'phase:assign') && selected.data.status === 'REQUESTED' && (
              <Button
                disabled={save.isPending}
                onClick={() =>
                  save.mutate(
                    { ...selected, data: { ...selected.data, status: 'ACCEPTED' } },
                    { onSuccess: (r) => setSelected(r) },
                  )
                }
              >
                Aceptar interconsulta
              </Button>
            )}
            {can(me, 'phase:assign') && selected.data.status === 'ACCEPTED' ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  save.mutate(
                    {
                      ...selected,
                      data: {
                        ...selected.data,
                        status: 'COMPLETED',
                        response: String(f.get('response')),
                      },
                    },
                    { onSuccess: () => setSelected(null) },
                  );
                }}
              >
                <Field label="Respuesta y recomendaciones del especialista">
                  <textarea name="response" required minLength={2} />
                </Field>
                <Button disabled={save.isPending}>Registrar respuesta y cerrar</Button>
              </form>
            ) : (
              selected.data.response && (
                <div className="note">
                  <strong>Respuesta del especialista</strong>
                  <p style={{ whiteSpace: 'pre-wrap', margin: '8px 0 0' }}>
                    {selected.data.response}
                  </p>
                </div>
              )
            )}
            {can(me, 'phase:assign') &&
              ['REQUESTED', 'ACCEPTED'].includes(selected.data.status) && (
                <Button
                  variant="secondary"
                  disabled={save.isPending}
                  onClick={() =>
                    save.mutate(
                      { ...selected, data: { ...selected.data, status: 'CANCELLED' } },
                      { onSuccess: () => setSelected(null) },
                    )
                  }
                >
                  Cancelar solicitud
                </Button>
              )}
          </div>
        </Modal>
      )}
    </div>
  );
}
export function Traceability({ patientId }: { patientId?: string }) {
  const [search, setSearch] = useState('');
  const list = useRecords('TRACE', patientId);
  const save = useSave('TRACE');
  const [show, setShow] = useState(false);
  const patients = useQuery({
    queryKey: ['patients', 'all'],
    queryFn: () => api<Patient[]>('/patients?limit=50'),
  });
  const name = (id: string | null) => {
    const p = patients.data?.find((p) => p.id === id);
    return p ? `${p.firstName} ${p.lastName}` : 'Paciente';
  };
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          {!patientId && <span className="eyebrow">CADA MATERIAL TIENE UNA HISTORIA</span>}
          <h1 style={patientId ? { fontSize: 24 } : undefined}>Trazabilidad</h1>
          <p className="lead">
            Procedimiento, material, lote y ciclo de esterilización vinculados al paciente.
          </p>
        </div>
        <Button onClick={() => setShow(true)}>
          <Icon name="plus" size={18} />
          Registrar uso
        </Button>
      </div>
      <Feedback error={list.error ?? patients.error} />
      <section className="card table-card">
        <div className="table-toolbar">
          <div className="search-box">
            <Icon name="search" size={17} />
            <input
              aria-label="Buscar lote o material"
              placeholder="Buscar lote, material o procedimiento"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
        {list.data?.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Paciente / procedimiento</th>
                  <th>Material y lote</th>
                  <th>Esterilización</th>
                  <th>Caducidad</th>
                  <th>Registro</th>
                </tr>
              </thead>
              <tbody>
                {list.data
                  .filter((r) =>
                    `${r.data.lot} ${r.data.material} ${r.data.procedure} ${name(r.patientId)}`
                      .toLowerCase()
                      .includes(search.toLowerCase()),
                  )
                  .map((r) => (
                    <tr key={r.id}>
                      <td>
                        <strong>{name(r.patientId)}</strong>
                        <div className="muted">
                          {r.data.procedure}
                          {r.data.tooth ? ` · Pieza ${r.data.tooth}` : ''}
                        </div>
                      </td>
                      <td>
                        {r.data.material}
                        <div className="mono muted">{r.data.lot}</div>
                      </td>
                      <td>
                        <span className="badge">{r.data.sterilizationCycle}</span>
                      </td>
                      <td>
                        {dateLabel(r.data.expiresOn)}
                        {r.data.expiresOn < localDay() && (
                          <div className="badge warning">Revisar caducidad actual</div>
                        )}
                      </td>
                      <td>
                        <span className="tiny muted">{fmtDate(r.createdAt)}</span>
                        <div className="tiny">v{r.version}</div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="Trazabilidad desde la atención"
            text="Conserva qué material se utilizó, su lote y el ciclo de esterilización de cada procedimiento."
          />
        )}
      </section>
      <p className="note">
        Cada registro conserva autor y fecha en Auditoría. Para retiro de un lote, busca sus usos
        por paciente en esta tabla.
      </p>
      {show && (
        <Modal title="Registrar material utilizado" onClose={() => setShow(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              save.mutate(
                {
                  patientId: patientId ?? String(f.get('patient')),
                  data: {
                    procedure: String(f.get('procedure')),
                    material: String(f.get('material')),
                    lot: String(f.get('lot')),
                    sterilizationCycle: String(f.get('cycle')),
                    expiresOn: String(f.get('expires')),
                    tooth: f.get('tooth') ? Number(f.get('tooth')) : undefined,
                    notes: String(f.get('notes')),
                  },
                },
                { onSuccess: () => setShow(false) },
              );
            }}
          >
            {!patientId && (
              <Field label="Paciente">
                <select name="patient" required>
                  <option value="">Seleccionar paciente</option>
                  {patients.data?.map((p) => (
                    <option value={p.id} key={p.id}>
                      {p.firstName} {p.lastName}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <div className="form-grid">
              <Field label="Procedimiento">
                <input name="procedure" required />
              </Field>
              <Field label="Pieza FDI (opcional)">
                <input name="tooth" type="number" />
              </Field>
              <Field label="Material / producto">
                <input name="material" required />
              </Field>
              <Field label="Lote / número de serie">
                <input name="lot" required />
              </Field>
              <Field label="Ciclo de esterilización">
                <input name="cycle" required />
              </Field>
              <Field label="Caducidad del material">
                <input name="expires" type="date" min={localDay()} required />
              </Field>
            </div>
            <Field label="Observaciones">
              <textarea name="notes" />
            </Field>
            <Feedback error={save.error} />
            <div className="form-footer">
              <Button disabled={save.isPending}>Guardar trazabilidad</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
