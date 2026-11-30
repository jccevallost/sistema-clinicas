import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Field } from '@dental/ui';
import {
  SERVICE_CATALOG,
  linesFromFindings,
  quoteTotal,
  type PracticeData,
  type PracticeRecord,
} from '@dental/shared';
import { can, useMe } from '../session';
import { api } from '../api';
import { addDays, dateLabel, localDay } from '../practice';
import { exportDocument } from '../documents';
import { useArchive } from '../components/ClinicalStudio';
import { ServiceOptions, ToothOptions } from '../components/ServiceOptions';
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
  const [catalogOpen, setCatalogOpen] = useState(false);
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
  const editable = !selected || selected.data.status === 'DRAFT';
  const updateLine = (index: number, changes: Partial<PracticeData['QUOTE']['lines'][number]>) =>
    setLines((current) =>
      current.map((line, position) => (position === index ? { ...line, ...changes } : line)),
    );
  const complete = lines.every(
    (line) =>
      line.description &&
      (!SERVICE_CATALOG.find((service) => service.name === line.description)?.tooth ||
        !!line.tooth),
  );
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1 style={patientId ? { fontSize: 24 } : undefined}>Presupuestos</h1>
          <p className="lead">Planes por pieza desde el odontograma, con PDF y Word.</p>
        </div>
        <div className="page-actions">
          <Button variant="secondary" onClick={() => setCatalogOpen(true)}>
            Catálogo de servicios
          </Button>
          <Button onClick={open}>
            <Icon name="plus" size={18} />
            Nuevo presupuesto
          </Button>
        </div>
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
            title="Aún no hay presupuestos"
            text="Crea uno y trae las marcas por tratar del odontograma con sus precios."
            action={
              can(me, 'quote:write') ? (
                <Button type="button" onClick={open}>
                  <Icon name="plus" size={16} /> Nuevo presupuesto
                </Button>
              ) : undefined
            }
          />
        </section>
      )}
      {catalogOpen && (
        <Modal title="Catálogo de servicios" onClose={() => setCatalogOpen(false)} wide>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Servicio</th>
                  <th>Precio unitario</th>
                  <th>Pieza</th>
                </tr>
              </thead>
              <tbody>
                {SERVICE_CATALOG.map((service) => (
                  <tr key={service.code}>
                    <td>
                      <strong>{service.name}</strong>
                    </td>
                    <td>{money(service.cents)}</td>
                    <td>{service.tooth ? 'Requerida' : 'General'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Modal>
      )}
      {show && (
        <Modal
          title={selected ? 'Presupuesto de tratamiento' : 'Nuevo presupuesto'}
          onClose={() => setShow(false)}
          wide
        >
          <form
            className="quote-editor"
            key={selected?.id ?? 'new'}
            onSubmit={(e) => {
              e.preventDefault();
              if (!complete) return;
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
                  onClick={() =>
                    setLines((current) => {
                      const retained = current.filter((line) => line.description || line.tooth);
                      const found = linesFromFindings(
                        (dental.data ?? [])
                          .filter((mark) => mark.data.state === 'PLANNED')
                          .map((mark) => mark.data),
                      ).filter(
                        (line) =>
                          !retained.some(
                            (kept) =>
                              kept.tooth === line.tooth && kept.description === line.description,
                          ),
                      );
                      return [...retained, ...found].slice(0, 100);
                    })
                  }
                >
                  <Icon name="tooth" size={16} />
                  Traer del odontograma con precios
                </button>
              </div>
            )}
            <div className="quote-services">
              {lines.map((line, index) => {
                const service = SERVICE_CATALOG.find((item) => item.name === line.description);
                const needsTooth = service?.tooth ?? false;
                return (
                  <div className="line-item-form" key={index}>
                    <Field label="Tratamiento">
                      <select
                        value={service?.code ?? (line.description ? 'previous' : '')}
                        required
                        disabled={!editable}
                        onChange={(event) => {
                          const picked = SERVICE_CATALOG.find(
                            (item) => item.code === event.target.value,
                          );
                          if (picked)
                            updateLine(index, {
                              description: picked.name,
                              unitCents: picked.cents,
                              tooth: picked.tooth ? line.tooth : undefined,
                            });
                        }}
                      >
                        <option value="">Seleccionar un servicio</option>
                        {line.description && !service && (
                          <option value="previous">{line.description}</option>
                        )}
                        <ServiceOptions />
                      </select>
                    </Field>
                    <Field label="Pieza FDI">
                      <select
                        value={line.tooth ?? ''}
                        required={needsTooth}
                        disabled={!editable || (!!service && !needsTooth)}
                        onChange={(event) =>
                          updateLine(index, {
                            tooth: event.target.value ? Number(event.target.value) : undefined,
                          })
                        }
                      >
                        <ToothOptions required={needsTooth} />
                      </select>
                    </Field>
                    <Field label="Cantidad">
                      <select
                        value={line.quantity}
                        disabled={!editable}
                        onChange={(event) =>
                          updateLine(index, { quantity: Number(event.target.value) })
                        }
                      >
                        {Array.from({ length: 100 }, (_, i) => (
                          <option key={i + 1}>{i + 1}</option>
                        ))}
                      </select>
                    </Field>
                    <div className="quote-line-price">
                      <span>Precio unitario</span>
                      <strong>{line.description ? money(line.unitCents) : '—'}</strong>
                    </div>
                    {editable && (
                      <button
                        type="button"
                        aria-label={'Quitar tratamiento ' + (index + 1)}
                        className="icon-button"
                        disabled={lines.length === 1}
                        onClick={() =>
                          setLines((current) => current.filter((_, position) => position !== index))
                        }
                      >
                        <Icon name="close" size={16} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            {(!selected || selected.data.status === 'DRAFT') && (
              <button
                className="text-button"
                type="button"
                disabled={lines.length >= 100}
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
            <details className="quote-extra" open={!!selected?.data.notes || undefined}>
              <summary>Condiciones y observaciones</summary>
              <Field label="Observaciones del presupuesto">
                <textarea
                  name="notes"
                  defaultValue={selected?.data.notes}
                  readOnly={!editable}
                  placeholder="Forma de pago, alcance y condiciones"
                />
              </Field>
            </details>
            <Feedback error={save.error} />
            <div className="form-footer">
              <div className="quote-total">
                <span>Total · USD</span>
                <strong>{money(quoteTotal(lines))}</strong>
              </div>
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
                <Button busy={save.isPending} disabled={!complete}>
                  Guardar borrador
                </Button>
              )}
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
