import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Field } from '@dental/ui';
import {
  DENTAL_CONDITIONS,
  quoteTotal,
  type PracticeData,
  type PracticeRecord,
} from '@dental/shared';
import { can, useMe } from '../session';
import { api } from '../api';
import { addDays, dateLabel, localDay } from '../practice';
import { exportDocument } from '../documents';
import { useArchive } from '../components/ClinicalStudio';
import { Icon } from '../components/Icon';
import {
  Empty,
  Feedback,
  Modal,
  money,
  Status,
  useRecords,
  useSave,
} from '../components/PracticeUI';
import type { Patient } from './Patients';
export function Quotes({ patientId }: { patientId?: string }) {
  const { data: me } = useMe();
  const list = useRecords('QUOTE', patientId);
  const save = useSave('QUOTE');
  const [show, setShow] = useState(false);
  const [patient, setPatient] = useState(patientId ?? '');
  const [lines, setLines] = useState<PracticeData['QUOTE']['lines']>([
    { description: '', quantity: 1, unitCents: 0 },
  ]);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<PracticeRecord<'QUOTE'> | null>(null);
  const clinical = can(me, 'patient:read_clinical');
  const archive = useArchive(patient, show && !!patient && clinical);
  const patients = useQuery({
    queryKey: ['patients', 'all'],
    queryFn: () => api<Patient[]>('/patients?limit=50'),
  });
  const dental = useRecords('DENTAL', patient, !!patient && can(me, 'patient:read_clinical'));
  const name = (id: string | null) => {
    const p = patients.data?.find((p) => p.id === id);
    return p ? `${p.firstName} ${p.lastName}` : 'Paciente';
  };
  async function download(r: PracticeRecord<'QUOTE'>, format: 'pdf' | 'doc') {
    setError(undefined);
    setBusy(true);
    try {
      await exportDocument('QUOTE', r.id, format);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  function open() {
    setSelected(null);
    setLines([{ description: '', quantity: 1, unitCents: 0 }]);
    setPatient(patientId ?? '');
    save.reset();
    setShow(true);
  }
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          {!patientId && <span className="eyebrow">DEL DIAGNÓSTICO AL PLAN</span>}
          <h1 style={patientId ? { fontSize: 24 } : undefined}>Presupuestos</h1>
          <p className="lead">
            Tratamientos por pieza, valores claros y documentos listos para entregar.
          </p>
        </div>
        <Button onClick={open}>
          <Icon name="plus" size={18} />
          Nuevo presupuesto
        </Button>
      </div>
      <Feedback error={list.error ?? patients.error ?? error} />
      {list.isLoading ? (
        <p>Cargando presupuestos…</p>
      ) : list.data?.length ? (
        <div className="card table-card">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Paciente / plan</th>
                  <th>Vigencia</th>
                  <th>Total</th>
                  <th>Estado</th>
                  <th>Documento</th>
                </tr>
              </thead>
              <tbody>
                {list.data.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{name(r.patientId)}</strong>
                      <div className="muted">{r.data.title}</div>
                    </td>
                    <td>{dateLabel(r.data.validUntil)}</td>
                    <td>
                      <strong>{money(quoteTotal(r.data.lines))}</strong>
                    </td>
                    <td>
                      <Status value={r.data.status} />
                    </td>
                    <td>
                      <div className="row center">
                        <button
                          className="text-button"
                          onClick={() => {
                            setSelected(r);
                            setPatient(r.patientId!);
                            setLines(r.data.lines);
                            save.reset();
                            setShow(true);
                          }}
                        >
                          Abrir
                        </button>
                        <button
                          className="text-button"
                          disabled={busy}
                          onClick={() => void download(r, 'pdf')}
                        >
                          <Icon name="download" size={15} />
                          PDF
                        </button>
                        <button
                          className="text-button"
                          disabled={busy}
                          onClick={() => void download(r, 'doc')}
                        >
                          Word
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <section className="card">
          <Empty
            title="Un plan claro inspira confianza"
            text="Crea el presupuesto a partir de las marcas del odontograma o agrega los tratamientos de forma manual."
          />
        </section>
      )}
      {show && (
        <Modal
          title={selected ? 'Presupuesto de tratamiento' : 'Nuevo presupuesto'}
          onClose={() => setShow(false)}
          wide
        >
          <form
            key={selected?.id ?? 'new'}
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              save.mutate(
                {
                  id: selected?.id,
                  version: selected?.version,
                  patientId: patient,
                  data: {
                    facialAssessmentId: clinical
                      ? String(f.get('facial') ?? '') || undefined
                      : selected?.data.facialAssessmentId,
                    title: String(f.get('title')),
                    validUntil: String(f.get('valid')),
                    status: selected?.data.status ?? 'DRAFT',
                    lines,
                    notes: String(f.get('notes')),
                  },
                },
                { onSuccess: () => setShow(false) },
              );
            }}
          >
            <div className="form-grid">
              <Field label="Paciente">
                <select
                  value={patient}
                  onChange={(e) => setPatient(e.target.value)}
                  required
                  disabled={!!selected || !!patientId}
                >
                  <option value="">Seleccionar paciente</option>
                  {patients.data?.map((p) => (
                    <option value={p.id} key={p.id}>
                      {p.firstName} {p.lastName}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Válido hasta">
                <input
                  name="valid"
                  type="date"
                  required
                  defaultValue={selected?.data.validUntil ?? addDays(localDay(), 30)}
                  readOnly={!!selected && selected.data.status !== 'DRAFT'}
                />
              </Field>
              <div className="span-2">
                <Field label="Nombre del plan">
                  <input
                    name="title"
                    required
                    defaultValue={selected?.data.title ?? 'Plan de tratamiento integral'}
                    readOnly={!!selected && selected.data.status !== 'DRAFT'}
                  />
                </Field>
              </div>
            </div>
            {(!selected || selected.data.status === 'DRAFT') && (
              <div className="row between">
                <h3>Tratamientos</h3>
                <button
                  className="text-button"
                  type="button"
                  disabled={!dental.data?.some((m) => m.data.state === 'PLANNED')}
                  onClick={() => {
                    const items =
                      dental.data
                        ?.filter((m) => m.data.state === 'PLANNED')
                        .map((m) => ({
                          description: DENTAL_CONDITIONS[m.data.condition],
                          tooth: m.data.tooth,
                          quantity: 1,
                          unitCents: 0,
                        })) ?? [];
                    setLines([...lines.filter((l) => l.description), ...items]);
                  }}
                >
                  <Icon name="tooth" size={16} />
                  Importar marcas por tratar
                </button>
              </div>
            )}
            {lines.map((line, i) => (
              <div className="line-item-form" key={i}>
                <Field label="Tratamiento">
                  <input
                    required
                    value={line.description}
                    readOnly={!!selected && selected.data.status !== 'DRAFT'}
                    onChange={(e) =>
                      setLines(
                        lines.map((l, j) => (j === i ? { ...l, description: e.target.value } : l)),
                      )
                    }
                  />
                </Field>
                <Field label="Pieza FDI">
                  <input
                    type="number"
                    value={line.tooth ?? ''}
                    readOnly={!!selected && selected.data.status !== 'DRAFT'}
                    onChange={(e) =>
                      setLines(
                        lines.map((l, j) =>
                          j === i
                            ? { ...l, tooth: e.target.value ? Number(e.target.value) : undefined }
                            : l,
                        ),
                      )
                    }
                  />
                </Field>
                <Field label="Cant.">
                  <input
                    required
                    type="number"
                    min="1"
                    max="100"
                    value={line.quantity}
                    readOnly={!!selected && selected.data.status !== 'DRAFT'}
                    onChange={(e) =>
                      setLines(
                        lines.map((l, j) =>
                          j === i ? { ...l, quantity: Number(e.target.value) } : l,
                        ),
                      )
                    }
                  />
                </Field>
                <Field label="Precio USD">
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="0"
                    value={line.unitCents / 100}
                    readOnly={!!selected && selected.data.status !== 'DRAFT'}
                    onChange={(e) =>
                      setLines(
                        lines.map((l, j) =>
                          j === i
                            ? { ...l, unitCents: Math.round(Number(e.target.value) * 100) }
                            : l,
                        ),
                      )
                    }
                  />
                </Field>
                <button
                  type="button"
                  aria-label={`Quitar tratamiento ${i + 1}`}
                  className="icon-button"
                  style={{ marginBottom: 16 }}
                  disabled={lines.length === 1 || (!!selected && selected.data.status !== 'DRAFT')}
                  onClick={() => setLines(lines.filter((_, j) => j !== i))}
                >
                  <Icon name="close" size={16} />
                </button>
              </div>
            ))}
            {(!selected || selected.data.status === 'DRAFT') && (
              <button
                className="text-button"
                type="button"
                onClick={() => setLines([...lines, { description: '', quantity: 1, unitCents: 0 }])}
              >
                <Icon name="plus" size={15} />
                Agregar tratamiento
              </button>
            )}
            {clinical && patient && (
              <Field label="Valoración facial adjunta">
                <select
                  key={patient}
                  name="facial"
                  defaultValue={selected?.data.facialAssessmentId ?? ''}
                  disabled={!!selected && selected.data.status !== 'DRAFT'}
                >
                  <option value="">Sin valoración adjunta</option>
                  {selected?.data.facialAssessmentId && !archive.data && (
                    <option value={selected.data.facialAssessmentId}>Valoración adjunta</option>
                  )}
                  {archive.data?.items
                    .filter((a) => a.kind === 'FACIAL')
                    .map((a) => (
                      <option value={a.id} key={a.id}>
                        {a.title} · {dateLabel(a.createdAt.slice(0, 10))}
                      </option>
                    ))}
                </select>
              </Field>
            )}
            <Feedback error={archive.error} />
            <Field label="Condiciones y observaciones">
              <textarea
                name="notes"
                defaultValue={selected?.data.notes}
                readOnly={!!selected && selected.data.status !== 'DRAFT'}
                placeholder="Forma de pago, alcance y condiciones del plan"
              />
            </Field>
            <div className="quote-total">
              <span>Total del plan · USD</span>
              <strong>{money(quoteTotal(lines))}</strong>
            </div>
            <Feedback error={save.error} />
            <div className="form-footer">
              {selected && (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void download(selected, 'pdf')}
                  >
                    Descargar PDF
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void download(selected, 'doc')}
                  >
                    Documento Word
                  </Button>
                  {selected.data.status === 'DRAFT' && (
                    <Button
                      type="button"
                      disabled={save.isPending}
                      onClick={() =>
                        save.mutate(
                          { ...selected, data: { ...selected.data, status: 'SENT' } },
                          { onSuccess: () => setShow(false) },
                        )
                      }
                    >
                      Marcar presentado
                    </Button>
                  )}
                  {['SENT', 'OPENED'].includes(selected.data.status) && (
                    <>
                      <Button
                        type="button"
                        disabled={save.isPending}
                        onClick={() =>
                          save.mutate(
                            { ...selected, data: { ...selected.data, status: 'ACCEPTED' } },
                            { onSuccess: () => setShow(false) },
                          )
                        }
                      >
                        Registrar aceptación
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={save.isPending}
                        onClick={() =>
                          save.mutate(
                            { ...selected, data: { ...selected.data, status: 'REJECTED' } },
                            { onSuccess: () => setShow(false) },
                          )
                        }
                      >
                        Registrar rechazo
                      </Button>
                    </>
                  )}
                </>
              )}
              {(!selected || selected.data.status === 'DRAFT') && (
                <Button disabled={save.isPending}>Guardar borrador</Button>
              )}
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
