import { useEffect, useRef, useState } from 'react';
import { Field } from '@dental/ui';
import { api } from '../api';
import { downloadFile } from '../documents';
import { Feedback } from './PracticeUI';

export function SmilePreview({ patientId, imageId }: { patientId: string; imageId: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [original, setOriginal] = useState<ImageBitmap>();
  const [error, setError] = useState<unknown>();
  const [center, setCenter] = useState({ x: 50, y: 60 });
  const [size, setSize] = useState(24);
  const [tone, setTone] = useState(32);
  useEffect(() => {
    let active = true;
    let image: ImageBitmap | undefined;
    void api<Blob>(`/patients/${patientId}/artifacts/${imageId}/content`, {}, true)
      .then((blob) => createImageBitmap(blob))
      .then((bitmap) => {
        if (active) {
          image = bitmap;
          setOriginal(bitmap);
        } else bitmap.close();
      })
      .catch((e) => {
        if (active) setError(e);
      });
    return () => {
      active = false;
      image?.close();
    };
  }, [patientId, imageId]);
  useEffect(() => {
    const surface = canvas.current;
    if (!original || !surface) return;
    const factor = Math.min(1, 1024 / Math.max(original.width, original.height));
    const width = Math.max(1, Math.round(original.width * factor)),
      height = Math.max(1, Math.round(original.height * factor));
    surface.width = width;
    surface.height = height;
    const context = surface.getContext('2d', { willReadFrequently: true });
    if (!context) return;
    context.drawImage(original, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height);
    const radiusX = Math.max(1, (width * size) / 200),
      radiusY = Math.max(1, radiusX * 0.38);
    const cx = (width * center.x) / 100,
      cy = (height * center.y) / 100;
    for (let y = Math.max(0, Math.floor(cy - radiusY)); y < Math.min(height, cy + radiusY); y++) {
      for (let x = Math.max(0, Math.floor(cx - radiusX)); x < Math.min(width, cx + radiusX); x++) {
        const distance = ((x - cx) / radiusX) ** 2 + ((y - cy) / radiusY) ** 2;
        if (distance >= 1) continue;
        const i = 4 * (y * width + x),
          r = pixels.data[i]!,
          g = pixels.data[i + 1]!,
          b = pixels.data[i + 2]!;
        const max = Math.max(r, g, b),
          min = Math.min(r, g, b);
        if (min < 65 || max - min > 75) continue;
        const strength = (tone / 100) * (1 - distance ** 2) * (1 - (max - min) / 75);
        for (let channel = 0; channel < 3; channel++)
          pixels.data[i + channel]! += (255 - pixels.data[i + channel]!) * strength;
      }
    }
    context.putImageData(pixels, 0, 0);
  }, [original, center, size, tone]);
  async function download() {
    const source = canvas.current;
    if (!source || !original) return;
    const output = document.createElement('canvas');
    output.width = Math.max(420, source.width);
    output.height = source.height + 52;
    const ctx = output.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(source, (output.width - source.width) / 2, 0);
    ctx.fillStyle = '#173a32';
    ctx.fillRect(0, output.height - 52, output.width, 52);
    ctx.fillStyle = 'white';
    ctx.font = '16px sans-serif';
    ctx.fillText('Simulación estética ilustrativa · Ajuste local de tono', 12, output.height - 20);
    output.toBlob((blob) => {
      if (blob) downloadFile('simulacion-ilustrativa-local.png', blob, 'image/png');
    }, 'image/png');
  }
  return (
    <section className="smile-preview">
      <h4>Previsualización local de tono</h4>
      <p>
        Coloca el óvalo sobre los dientes y ajusta la intensidad. La fotografía original se
        conserva.
      </p>
      <Feedback error={error} />
      {!original && !error && <p>Cargando fotografía…</p>}
      <div
        className="smile-surface"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          setCenter({
            x: Math.round((100 * (e.clientX - rect.left)) / rect.width),
            y: Math.round((100 * (e.clientY - rect.top)) / rect.height),
          });
        }}
      >
        <canvas
          ref={canvas}
          hidden={!original}
          aria-label="Vista ilustrativa de la fotografía con ajuste local de tono"
        />
        {original && (
          <span
            aria-hidden
            style={{
              left: center.x + '%',
              top: center.y + '%',
              width: size + '%',
              aspectRatio: '1 / .38',
            }}
          />
        )}
      </div>
      {original && (
        <>
          <div className="form-grid">
            <Field label={`Centro horizontal · ${center.x}%`}>
              <input
                type="range"
                min="0"
                max="100"
                value={center.x}
                onChange={(e) => setCenter({ ...center, x: Number(e.target.value) })}
              />
            </Field>
            <Field label={`Centro vertical · ${center.y}%`}>
              <input
                type="range"
                min="0"
                max="100"
                value={center.y}
                onChange={(e) => setCenter({ ...center, y: Number(e.target.value) })}
              />
            </Field>
            <Field label={`Ancho de la zona · ${size}%`}>
              <input
                type="range"
                min="5"
                max="95"
                value={size}
                onChange={(e) => setSize(Number(e.target.value))}
              />
            </Field>
            <Field label={`Intensidad · ${tone}%`}>
              <input
                type="range"
                min="0"
                max="100"
                value={tone}
                onChange={(e) => setTone(Number(e.target.value))}
              />
            </Field>
          </div>
          <button type="button" className="text-button" onClick={() => void download()}>
            Descargar ilustración
          </button>
        </>
      )}
    </section>
  );
}
