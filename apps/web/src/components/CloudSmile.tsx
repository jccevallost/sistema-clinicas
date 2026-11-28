import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Field } from '@dental/ui';
import { api } from '../api';
import { Feedback } from './PracticeUI';

export type SmileState = {
  smileEnabled: boolean;
  smileConsent: { id: string } | null;
  canRevokeConsent: boolean;
  terms: {
    purpose: string;
    provider: string;
    region: string;
    country: string;
    regionNote: string;
    version: string;
  };
};
type Crop = { x: number; y: number; width: number; height: number };
const initial: Crop = { x: 0.28, y: 0.58, width: 0.44, height: 0.23 };
// Estimate a mouth region from bright neutral pixels surrounded by warmer lip pixels.
// The clinician confirms or corrects the crop before any transfer.
function suggestedCrop(image: HTMLImageElement): Crop {
  const canvas = document.createElement('canvas');
  canvas.width = 80;
  canvas.height = 80;
  const context = canvas.getContext('2d');
  if (!context) return initial;
  context.drawImage(image, 0, 0, 80, 80);
  const { data } = context.getImageData(0, 0, 80, 80);
  let best = 0,
    result = initial;
  for (let cy = 40; cy <= 65; cy += 2)
    for (let cx = 24; cx <= 56; cx += 2) {
      let light = 0,
        warm = 0;
      for (let y = cy - 7; y <= cy + 7; y += 2)
        for (let x = cx - 14; x <= cx + 14; x += 2) {
          const i = (y * 80 + x) * 4,
            r = data[i]!,
            g = data[i + 1]!,
            b = data[i + 2]!;
          if (
            Math.abs(y - cy) < 4 &&
            Math.min(r, g, b) > 125 &&
            Math.max(r, g, b) - Math.min(r, g, b) < 48
          )
            light++;
          if (Math.abs(y - cy) >= 4 && r > g * 1.22 && r > b * 1.12) warm++;
        }
      const score = light * warm;
      if (score > best) {
        best = score;
        result = { ...initial, x: cx / 80 - initial.width / 2, y: cy / 80 - initial.height / 2 };
      }
    }
  return result;
}
function CropEditor({
  patientId,
  id,
  onChange,
}: {
  patientId: string;
  id: string;
  onChange: (v: Crop) => void;
}) {
  const [url, setUrl] = useState(''),
    [crop, setCrop] = useState(initial),
    [error, setError] = useState<unknown>();
  useEffect(() => {
    let open = true,
      path = '';
    api<Blob>(`/patients/${patientId}/artifacts/${id}/content`, {}, true)
      .then((blob) => {
        if (open) {
          path = URL.createObjectURL(blob);
          setUrl(path);
        }
      })
      .catch((e) => {
        if (open) setError(e);
      });
    return () => {
      open = false;
      if (path) URL.revokeObjectURL(path);
    };
  }, [patientId, id]);
  function change(next: Crop) {
    const bounded = {
      ...next,
      x: Math.max(0, Math.min(next.x, 1 - next.width)),
      y: Math.max(0, Math.min(next.y, 1 - next.height)),
    };
    setCrop(bounded);
    onChange(bounded);
  }
  return (
    <section>
      <h4>Recorte que recibirá el proveedor</h4>
      <Feedback error={error} />
      {url && (
        <div className="mouth-frame">
          <img
            src={url}
            alt="Fotografía para ajustar la zona de la boca"
            onLoad={(e) => change(suggestedCrop(e.currentTarget))}
          />
          <span
            style={{
              left: crop.x * 100 + '%',
              top: crop.y * 100 + '%',
              width: crop.width * 100 + '%',
              height: crop.height * 100 + '%',
            }}
          />
        </div>
      )}
      <div className="form-grid">
        {(
          [
            ['x', 'Horizontal', 0, 1 - crop.width],
            ['y', 'Vertical', 0, 1 - crop.height],
            ['width', 'Ancho', 0.05, 0.7],
            ['height', 'Alto', 0.04, 0.4],
          ] as const
        ).map(([key, label, min, max]) => (
          <Field key={key} label={label}>
            <input
              type="range"
              min={min}
              max={max}
              step=".005"
              value={crop[key]}
              onChange={(e) => change({ ...crop, [key]: Number(e.target.value) })}
            />
          </Field>
        ))}
      </div>
    </section>
  );
}
export function CloudSmile({
  patientId,
  id,
  state,
  close,
}: {
  patientId: string;
  id: string;
  state: SmileState;
  close: () => void;
}) {
  const qc = useQueryClient(),
    [checked, setChecked] = useState(false),
    [ready, setReady] = useState(false),
    [crop, setCrop] = useState<Crop | null>(null),
    [confirmed, setConfirmed] = useState(false),
    [appearance, setAppearance] = useState('TONE');
  const base = '/patients/' + patientId + '/artifacts';
  const consent = useMutation({
    mutationFn: (granted: boolean) =>
      api(base + '/smile-consent', { method: 'POST', body: JSON.stringify({ granted }) }),
    onSuccess: async () => {
      setChecked(false);
      setReady(false);
      setConfirmed(false);
      await qc.invalidateQueries({ queryKey: ['clinical-archive', patientId] });
    },
  });
  const generate = useMutation({
    mutationFn: () =>
      api(base + '/' + id + '/smile', {
        method: 'POST',
        body: JSON.stringify({
          authorized: confirmed,
          consentId: state.smileConsent?.id,
          crop,
          appearance,
        }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['clinical-archive', patientId] });
      close();
    },
  });
  return (
    <section>
      <h4>Simulación con Gemini</h4>
      {state.smileEnabled ? (
        <>
          <p>
            {state.terms.purpose} Proveedor: {state.terms.provider}. Destino declarado:{' '}
            {state.terms.country}. Procesamiento en{' '}
            {state.terms.region === 'us' ? 'Estados Unidos' : 'la Unión Europea'}.{' '}
            {state.terms.regionNote}
          </p>
          {!state.smileConsent && (
            <>
              <label className="check">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => setChecked(e.target.checked)}
                />{' '}
                El paciente autorizó esta finalidad y este destino. Versión {state.terms.version}.
              </label>
              <Button
                variant="secondary"
                disabled={!checked || consent.isPending}
                onClick={() => consent.mutate(true)}
              >
                Registrar consentimiento específico
              </Button>
            </>
          )}
        </>
      ) : (
        <p>
          El envío externo está desactivado. La clínica debe configurar el proveedor, el destino y
          un acuerdo que autorice este uso. Puede probar el ajuste de tono local.
        </p>
      )}
      {state.canRevokeConsent && (
        <p>
          {state.smileConsent ? 'Autorización vigente' : 'Autorización anterior'} ·{' '}
          <button
            type="button"
            className="text-button"
            disabled={consent.isPending}
            onClick={() => consent.mutate(false)}
          >
            Revocar autorización
          </button>
        </p>
      )}
      {!state.smileConsent && (
        <p>Se requiere consentimiento específico vigente para enviar el recorte.</p>
      )}
      {!ready ? (
        <Button
          disabled={!state.smileEnabled || !state.smileConsent}
          onClick={() => setReady(true)}
        >
          Preparar simulación
        </Button>
      ) : (
        state.smileConsent && (
          <>
            <CropEditor
              patientId={patientId}
              id={id}
              onChange={(v) => {
                setCrop(v);
                setConfirmed(false);
              }}
            />
            <Field label="Cambio ilustrativo">
              <select value={appearance} onChange={(e) => setAppearance(e.target.value)}>
                <option value="TONE">Blanqueamiento</option>
                <option value="ALIGNMENT">Alineación</option>
                <option value="VENEERS">Carillas</option>
                <option value="DESIGN">Diseño de sonrisa</option>
              </select>
            </Field>
            <label className="check">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />{' '}
              Revisé que el recorte incluye solo la boca.
            </label>
            <Button
              disabled={!confirmed || !crop || generate.isPending}
              onClick={() => generate.mutate()}
            >
              Generar ilustración
            </Button>
          </>
        )
      )}
      <Feedback error={consent.error ?? generate.error} />
    </section>
  );
}
