import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Field } from '@dental/ui';
import {
  FACIAL_ZONES,
  MAX_CLINICAL_FILE,
  MEDIA_STAGES,
  localDay,
  type ClinicalArtifact,
  type FacialZone,
} from '@dental/shared';
import { api } from '../api';
import { downloadFile } from '../documents';
import { facePaths, zoneLocations, zoneNumber } from '../facialDrawing';
import { fmtDate } from '../session';
import { Feedback, Modal } from './PracticeUI';
import { SmilePreview } from './SmilePreview';
import './clinicalStudio.css';

type Archive = { items: ClinicalArtifact[]; smileEnabled: boolean };
const zones = Object.keys(FACIAL_ZONES) as FacialZone[];
export function useArchive(patientId: string, enabled = true) {
  return useQuery({
    queryKey: ['clinical-archive', patientId],
    queryFn: () => api<Archive>(`/patients/${patientId}/artifacts`),
    enabled,
  });
}

function FaceMap({
  selected,
  marked,
  onSelect,
}: {
  selected?: FacialZone;
  marked: FacialZone[];
  onSelect?: (z: FacialZone) => void;
}) {
  return (
    <svg
      viewBox="0 0 300 305"
      className="face-map"
      aria-label="Esquema facial frontal de ocho zonas"
      role={onSelect ? 'group' : 'img'}
    >
      <g
        fill="none"
        stroke="#536c63"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {facePaths.map((d) => (
          <path d={d} key={d} />
        ))}
      </g>
      <g stroke="#9eafa6" strokeWidth=".8" strokeDasharray="3 4">
        <path d="M150 27 V260 M75 134 H225 M84 180 H217 M105 205 H196" />
      </g>
      {zones
        .filter((z) => onSelect || marked.includes(z))
        .map((zone) => {
          const [x, y] = zoneLocations[zone];
          const active = selected === zone || marked.includes(zone);
          return (
            <g
              key={zone}
              transform={`translate(${x} ${y})`}
              role={onSelect ? 'button' : undefined}
              aria-label={FACIAL_ZONES[zone]}
              tabIndex={onSelect ? 0 : undefined}
              onClick={onSelect ? () => onSelect(zone) : undefined}
              onKeyDown={(e) => {
                if (onSelect && ['Enter', ' '].includes(e.key)) {
                  e.preventDefault();
                  onSelect(zone);
                }
              }}
            >
              <title>{FACIAL_ZONES[zone]}</title>
              <circle r="12" fill="transparent" />
              <circle
                r={selected === zone ? 9 : 7}
                stroke={active ? '#0d6258' : '#647f74'}
                fill={active ? '#0d6258' : 'white'}
              />
              <text
                y="3.3"
                textAnchor="middle"
                fontSize="9"
                fontWeight="700"
                fill={active ? 'white' : '#445e54'}
              >
                {zoneNumber(zone)}
              </text>
            </g>
          );
        })}
    </svg>
  );
}

function AssessmentEditor({ patientId, onClose }: { patientId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [zone, setZone] = useState<FacialZone>('SMILE');
  const [notes, setNotes] = useState<Partial<Record<FacialZone, string>>>({});
  const findings = zones
    .filter((z) => notes[z]?.trim())
    .map((z) => ({ zone: z, note: notes[z]!.trim() }));
  const save = useMutation({
    mutationFn: (data: object) =>
      api(`/patients/${patientId}/artifacts/assessments`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['clinical-archive', patientId] });
      onClose();
    },
  });
  return (
    <Modal title="Nueva valoración facial" wide onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          save.mutate({ title: f.get('title'), findings, plan: f.get('plan') });
        }}
      >
        <Field label="Título de la valoración">
          <input
            name="title"
            defaultValue="Valoración estética facial"
            minLength={2}
            maxLength={100}
            required
          />
        </Field>
        <div className="facial-editor">
          <FaceMap marked={findings.map((f) => f.zone)} selected={zone} onSelect={setZone} />
          <div>
            <Field label="Región facial">
              <select value={zone} onChange={(e) => setZone(e.target.value as FacialZone)}>
                {zones.map((z) => (
                  <option key={z} value={z}>
                    {zoneNumber(z)} · {FACIAL_ZONES[z]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Observación de la región">
              <textarea
                rows={4}
                placeholder="Registra lo observado durante la valoración"
                value={notes[zone] ?? ''}
                maxLength={500}
                onChange={(e) => setNotes({ ...notes, [zone]: e.target.value })}
              />
            </Field>
            <p className="muted small">
              {findings.length} de {zones.length} regiones con observaciones
            </p>
            <ul className="facial-zone-list">
              {findings.map((f) => (
                <li key={f.zone}>
                  <button type="button" className="text-button" onClick={() => setZone(f.zone)}>
                    {FACIAL_ZONES[f.zone]}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <Field label="Objetivo y plan propuesto">
          <textarea name="plan" rows={3} maxLength={1500} />
        </Field>
        <Feedback error={save.error} />
        <div className="form-footer">
          <Button
            disabled={save.isPending || !findings.length || findings.some((f) => f.note.length < 2)}
          >
            Guardar valoración
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function FileUpload({ patientId, onClose }: { patientId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [kind, setKind] = useState('PHOTO');
  const [error, setError] = useState<Error>();
  const upload = useMutation({
    mutationFn: (body: FormData) =>
      api(`/patients/${patientId}/artifacts/files`, { method: 'POST', body }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['clinical-archive', patientId] });
      onClose();
    },
  });
  return (
    <Modal title="Incorporar archivo a la historia" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const file = form.get('file');
          if (!(file instanceof File) || !file.size || file.size > MAX_CLINICAL_FILE) {
            setError(new Error('Seleccione un archivo de hasta 8 MB.'));
            return;
          }
          setError(undefined);
          upload.mutate(form);
        }}
      >
        <Field label="Tipo de archivo">
          <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="PHOTO">Imagen clínica</option>
            <option value="SIGNED_PDF">PDF firmado por el paciente</option>
          </select>
        </Field>
        <Field label="Título del archivo">
          <input name="title" required minLength={2} maxLength={100} />
        </Field>
        {kind === 'PHOTO' ? (
          <>
            <Field label="Etapa o tipo de imagen">
              <select name="stage">
                {Object.entries(MEDIA_STAGES).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Descripción inicial">
              <textarea name="note" maxLength={1500} />
            </Field>
          </>
        ) : (
          <>
            <Field label="Nombre del firmante">
              <input name="signer" required minLength={2} maxLength={150} />
            </Field>
            <Field label="Fecha de firma">
              <input
                name="signedOn"
                type="date"
                defaultValue={localDay()}
                max={localDay()}
                required
              />
            </Field>
            <p className="muted small">
              Se conserva el PDF original y su huella SHA-256. La firma declarada requiere
              validación independiente.
            </p>
          </>
        )}
        <Field
          label={
            kind === 'PHOTO'
              ? 'Fotografía o radiografía JPEG/PNG · máximo 8 MB'
              : 'Documento PDF · máximo 8 MB'
          }
        >
          <input
            key={kind}
            name="file"
            type="file"
            required
            accept={kind === 'PHOTO' ? 'image/jpeg,image/png' : 'application/pdf'}
          />
        </Field>
        <Feedback error={error ?? upload.error} />
        <div className="form-footer">
          <Button disabled={upload.isPending}>Guardar archivo</Button>
        </div>
      </form>
    </Modal>
  );
}

function ProtectedPhoto({ patientId, item }: { patientId: string; item: ClinicalArtifact }) {
  const [url, setUrl] = useState('');
  const [metrics, setMetrics] = useState('');
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    let active = true;
    let objectUrl: string | undefined;
    setUrl('');
    setMetrics('');
    setError(undefined);
    void api<Blob>(`/patients/${patientId}/artifacts/${item.id}/content`, {}, true)
      .then((blob) => {
        if (active) {
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        }
      })
      .catch((e) => {
        if (active) setError(e);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [patientId, item.id]);
  return (
    <figure className="clinical-photo">
      <figcaption>{item.title}</figcaption>
      <Feedback error={error} />
      {url && (
        <img
          src={url}
          alt={item.title}
          onError={() => setError(new Error('El navegador no pudo interpretar esta imagen.'))}
          onLoad={(e) => {
            const img = e.currentTarget;
            const canvas = document.createElement('canvas');
            canvas.width = 32;
            canvas.height = 32;
            const context = canvas.getContext('2d');
            if (!context) return;
            context.drawImage(img, 0, 0, 32, 32);
            const { data } = context.getImageData(0, 0, 32, 32);
            let luminance = 0;
            for (let i = 0; i < data.length; i += 4)
              luminance += 0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!;
            setMetrics(
              `${img.naturalWidth} × ${img.naturalHeight} px · luminosidad media ${Math.round((luminance / (32 * 32 * 255)) * 100)} %`,
            );
          }}
        />
      )}
      <small>{metrics || (error ? '' : 'Cargando imagen…')}</small>
    </figure>
  );
}

function PhotoReview({
  patientId,
  item,
  archive,
  writable,
  onClose,
}: {
  patientId: string;
  item: ClinicalArtifact;
  archive: Archive;
  writable: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [compareId, setCompareId] = useState(item.details.sourceId ?? '');
  const [simulate, setSimulate] = useState(false);
  const [localPreview, setLocalPreview] = useState(false);
  const otherPhotos = archive.items.filter(
    (a) => a.id !== item.id && ['PHOTO', 'SIMULATION'].includes(a.kind),
  );
  const compare = otherPhotos.find((a) => a.id === compareId);
  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: ['clinical-archive', patientId] });
    onClose();
  };
  const review = useMutation({
    mutationFn: (note: string) =>
      api(`/patients/${patientId}/artifacts/${item.id}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ note, version: item.version }),
      }),
    onSuccess: invalidate,
  });
  const generate = useMutation({
    mutationFn: (data: object) =>
      api(`/patients/${patientId}/artifacts/${item.id}/smile`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    onSuccess: invalidate,
  });
  return (
    <Modal
      title={
        item.kind === 'SIMULATION'
          ? 'Proyección estética ilustrativa'
          : 'Revisión de imagen clínica'
      }
      wide
      onClose={onClose}
    >
      <div className={compare ? 'clinical-photo-pair' : ''}>
        <ProtectedPhoto patientId={patientId} item={item} />
        {compare && <ProtectedPhoto patientId={patientId} item={compare} />}
      </div>
      {!!otherPhotos.length && (
        <Field label="Comparar con otra imagen">
          <select value={compareId} onChange={(e) => setCompareId(e.target.value)}>
            <option value="">Solo esta imagen</option>
            {otherPhotos.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title} · {fmtDate(a.createdAt)}
              </option>
            ))}
          </select>
        </Field>
      )}
      {item.details.reviewedAt && (
        <p className="muted small">Última revisión {fmtDate(item.details.reviewedAt)}</p>
      )}
      {writable ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            review.mutate(String(form.get('note')));
          }}
        >
          <Field label="Análisis del profesional">
            <textarea
              name="note"
              rows={3}
              required
              minLength={2}
              maxLength={1500}
              defaultValue={item.details.note}
            />
          </Field>
          <Feedback error={review.error} />
          <Button disabled={review.isPending}>Guardar revisión</Button>
        </form>
      ) : (
        <p>{item.details.note}</p>
      )}
      {item.kind === 'PHOTO' && item.details.stage !== 'XRAY' && writable && (
        <section className="smile-option">
          <h3>Simulador de sonrisa</h3>
          <button
            type="button"
            className="text-button"
            onClick={() => setLocalPreview(!localPreview)}
          >
            {localPreview ? 'Cerrar vista local' : 'Probar ajuste local sin coste'}
          </button>
          {localPreview && <SmilePreview patientId={patientId} imageId={item.id} />}
          <h4>Generación con IA</h4>
          {archive.smileEnabled ? (
            !simulate ? (
              <Button variant="secondary" onClick={() => setSimulate(true)}>
                Preparar simulación
              </Button>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  generate.mutate({
                    consentId: f.get('consentId'),
                    authorized: f.has('authorized'),
                    appearance: f.get('appearance'),
                  });
                }}
              >
                <Field label="Cambio ilustrativo">
                  <select name="appearance">
                    <option value="TONE">Aclarar un tono</option>
                    <option value="ALIGNMENT">Explorar alineación estética</option>
                  </select>
                </Field>
                <Field label="Autorización del paciente">
                  <select name="consentId" required defaultValue="">
                    <option value="">Seleccionar PDF firmado</option>
                    {archive.items
                      .filter((a) => a.kind === 'SIGNED_PDF')
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.title}
                        </option>
                      ))}
                  </select>
                </Field>
                <label className="consent-check">
                  <input name="authorized" type="checkbox" required /> Verifiqué que el documento
                  autoriza enviar esta fotografía a Google Gemini para generar una ilustración.
                </label>
                <p className="muted small">
                  El resultado es una ilustración para conversar con el paciente. Cada generación
                  consume crédito del proveedor.
                </p>
                <Feedback error={generate.error} />
                <Button disabled={generate.isPending}>
                  {generate.isPending ? 'Generando imagen…' : 'Generar simulación'}
                </Button>
              </form>
            )
          ) : (
            <p className="muted">
              Disponible al configurar la clave de Google Gemini en el servidor.
            </p>
          )}
        </section>
      )}
    </Modal>
  );
}

export function ClinicalStudio({ patientId, writable }: { patientId: string; writable: boolean }) {
  const archive = useArchive(patientId);
  const [edit, setEdit] = useState<'facial' | 'file'>();
  const [openId, setOpenId] = useState('');
  const [error, setError] = useState<unknown>();
  const items = archive.data?.items ?? [];
  const assessments = items.filter((a) => a.kind === 'FACIAL');
  const files = items.filter((a) => a.kind !== 'FACIAL');
  const active = items.find((a) => a.id === openId);
  async function getOriginal(item: ClinicalArtifact) {
    setError(undefined);
    try {
      const blob = await api<Blob>(`/patients/${patientId}/artifacts/${item.id}/content`, {}, true);
      const ext =
        item.mediaType === 'application/pdf'
          ? 'pdf'
          : item.mediaType === 'image/png'
            ? 'png'
            : 'jpg';
      downloadFile(
        `${item.title.replace(/[^\p{L}\d -]/gu, '').slice(0, 80)}.${ext}`,
        blob,
        blob.type,
      );
    } catch (e) {
      setError(e);
    }
  }
  return (
    <div className="stack">
      <section className="card">
        <div className="card-header">
          <div>
            <h2>Valoración estética facial</h2>
            <p className="muted">
              Registra los hallazgos por zona y adjunta la valoración a un presupuesto.
            </p>
          </div>
          {writable && <Button onClick={() => setEdit('facial')}>Nueva valoración</Button>}
        </div>
        <Feedback error={archive.error} />
        {!archive.isLoading && !assessments.length && (
          <div className="face-intro">
            <FaceMap marked={[]} />
            <p className="muted">Sin valoraciones registradas.</p>
          </div>
        )}
        {assessments.map((a) => (
          <div className="clinical-archive-row" key={a.id}>
            <div>
              <strong>{a.title}</strong>
              <small>
                {fmtDate(a.createdAt)} · {a.details.findings?.length} zonas registradas
              </small>
            </div>
            <button type="button" className="text-button" onClick={() => setOpenId(a.id)}>
              Ver valoración
            </button>
          </div>
        ))}
      </section>
      <section className="card">
        <div className="card-header">
          <div>
            <h2>Imágenes y documentos</h2>
            <p className="muted">
              Fotos de evolución, radiografías, simulaciones y originales firmados.
            </p>
          </div>
          {writable && (
            <Button variant="secondary" onClick={() => setEdit('file')}>
              Cargar archivo
            </Button>
          )}
        </div>
        <Feedback error={error} />
        {archive.isLoading && <p>Cargando archivo clínico…</p>}
        {!archive.isLoading && !files.length && <p className="muted">Sin archivos incorporados.</p>}
        {files.map((a) => (
          <div key={a.id} className="clinical-archive-row">
            <div>
              <strong>{a.title}</strong>
              <small>
                {a.kind === 'SIGNED_PDF'
                  ? `PDF · Firma declarada por ${a.details.signer} · ${a.details.signedOn}`
                  : a.kind === 'SIMULATION'
                    ? 'Simulación ilustrativa'
                    : MEDIA_STAGES[a.details.stage!] || 'Imagen clínica'}{' '}
                · {fmtDate(a.createdAt)}
              </small>
              {a.kind === 'SIGNED_PDF' && (
                <details>
                  <summary>Huella del original</summary>
                  <code>{a.sha256}</code>
                </details>
              )}
            </div>
            <div className="row">
              {a.kind !== 'SIGNED_PDF' && (
                <button type="button" className="text-button" onClick={() => setOpenId(a.id)}>
                  Revisar imagen
                </button>
              )}
              <button type="button" className="text-button" onClick={() => void getOriginal(a)}>
                Descargar
              </button>
            </div>
          </div>
        ))}
      </section>
      {edit === 'facial' && (
        <AssessmentEditor patientId={patientId} onClose={() => setEdit(undefined)} />
      )}
      {edit === 'file' && <FileUpload patientId={patientId} onClose={() => setEdit(undefined)} />}
      {active?.kind === 'FACIAL' && (
        <Modal title={active.title} wide onClose={() => setOpenId('')}>
          <div className="facial-editor">
            <FaceMap marked={(active.details.findings ?? []).map((f) => f.zone)} />
            <div>
              {active.details.findings?.map((f) => (
                <div className="facial-finding" key={f.zone}>
                  <b>
                    {zoneNumber(f.zone)} · {FACIAL_ZONES[f.zone]}
                  </b>
                  <p>{f.note}</p>
                </div>
              ))}
              {active.details.plan && (
                <>
                  <h3>Objetivo y plan</h3>
                  <p>{active.details.plan}</p>
                </>
              )}
            </div>
          </div>
        </Modal>
      )}
      {active && ['PHOTO', 'SIMULATION'].includes(active.kind) && archive.data && (
        <PhotoReview
          patientId={patientId}
          item={active}
          archive={archive.data}
          writable={writable}
          onClose={() => setOpenId('')}
        />
      )}
    </div>
  );
}
