import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Ancho real del contenedor, para dibujar el SVG sin deformar el texto. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e!.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Escala "redonda" para el eje: 0 o el mínimo negativo hasta un máximo legible. */
function niceTicks(min: number, max: number, count = 4) {
  const span = Math.max(1, max - Math.min(0, min));
  const raw = span / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  const lo = Math.floor(Math.min(0, min) / step) * step;
  const ticks: number[] = [];
  for (let v = lo; ticks.length < 2 || ticks.at(-1)! < max; v += step) ticks.push(v);
  return ticks;
}

/** Eje en miles de dólares: "$80 mil". */
export const compact = (cents: number) => {
  const usd = cents / 100;
  return Math.abs(usd) >= 1000
    ? '$' + String(Math.round(usd / 100) / 10).replace('.', ',') + ' mil'
    : '$' + Math.round(usd);
};

export type Series = { name: string; tone: 'income' | 'expense' | 'accent'; values: number[] };

/** Líneas por mes con cursor, tooltip y selección de punto (clic o teclado). */
export function LineChart({
  labels,
  series,
  format,
  axisFormat = format,
  selected,
  onSelect,
  height = 260,
  label,
}: {
  labels: string[];
  series: Series[];
  format: (n: number) => string;
  axisFormat?: (n: number) => string;
  selected?: number;
  onSelect?: (i: number) => void;
  height?: number;
  label: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { top: 16, right: 28, bottom: 28, left: 60 };
  const all = series.flatMap((s) => s.values);
  const ticks = niceTicks(Math.min(...all), Math.max(...all));
  const lo = ticks[0]!,
    hi = ticks.at(-1)!;
  const w = Math.max(0, width - pad.left - pad.right),
    h = height - pad.top - pad.bottom;
  const x = (i: number) => pad.left + (labels.length < 2 ? w / 2 : (i * w) / (labels.length - 1));
  const y = (v: number) => pad.top + h - ((v - lo) / (hi - lo || 1)) * h;
  const focus = hover ?? selected ?? null;
  const pick = (clientX: number) => {
    const box = ref.current!.getBoundingClientRect();
    const rel = clientX - box.left - pad.left;
    return Math.max(
      0,
      Math.min(labels.length - 1, Math.round((rel / (w || 1)) * (labels.length - 1))),
    );
  };
  return (
    <div className="viz-line" ref={ref}>
      {series.length > 1 && (
        <div className="viz-legend" aria-hidden="true">
          {series.map((s) => (
            <span key={s.name} data-tone={s.tone}>
              {s.name}
            </span>
          ))}
        </div>
      )}
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={label}
          tabIndex={onSelect ? 0 : undefined}
          onPointerMove={(e) => setHover(pick(e.clientX))}
          onPointerLeave={() => setHover(null)}
          onClick={(e) => onSelect?.(pick(e.clientX))}
          onKeyDown={(e) => {
            if (!onSelect) return;
            const cur = selected ?? labels.length - 1;
            if (e.key === 'ArrowLeft') onSelect(Math.max(0, cur - 1));
            if (e.key === 'ArrowRight') onSelect(Math.min(labels.length - 1, cur + 1));
          }}
        >
          {ticks.map((t) => (
            <g key={t} className={t === 0 ? 'viz-zero' : 'viz-grid'}>
              <line x1={pad.left} x2={pad.left + w} y1={y(t)} y2={y(t)} />
              <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end">
                {axisFormat(t)}
              </text>
            </g>
          ))}
          {labels.map((l, i) => (
            <text
              key={l}
              className="viz-tick"
              x={x(i)}
              y={height - 8}
              textAnchor="middle"
              data-on={i === selected || undefined}
            >
              {l}
            </text>
          ))}
          {focus !== null && (
            <line
              className="viz-cursor"
              x1={x(focus)}
              x2={x(focus)}
              y1={pad.top}
              y2={pad.top + h}
            />
          )}
          {series.map((s) => (
            <g key={s.name} data-tone={s.tone}>
              <polyline
                className="viz-path"
                points={s.values.map((v, i) => x(i) + ',' + y(v)).join(' ')}
              />
              {focus !== null && (
                <circle className="viz-dot" cx={x(focus)} cy={y(s.values[focus]!)} r={4.5} />
              )}
            </g>
          ))}
        </svg>
      )}
      {focus !== null && width > 0 && (
        <div
          className="viz-tip"
          role="status"
          // A la derecha del cursor en la mitad izquierda y al revés, para no tapar el punto.
          style={{
            left: x(focus) + (x(focus) > width / 2 ? -12 : 12),
            top: 34,
            translate: x(focus) > width / 2 ? '-100% 0' : '0 0',
          }}
        >
          <strong>{labels[focus]}</strong>
          {series.map((s) => (
            <span key={s.name} data-tone={s.tone}>
              {s.name} <b>{format(s.values[focus]!)}</b>
            </span>
          ))}
        </div>
      )}
      <details className="viz-table">
        <summary>Ver datos</summary>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Mes</th>
                {series.map((s) => (
                  <th key={s.name}>{s.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {labels.map((l, i) => (
                <tr key={l}>
                  <td>{l}</td>
                  {series.map((s) => (
                    <td key={s.name}>{format(s.values[i]!)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

export type BarRow = { id: string; label: string; value: number; note?: ReactNode };

/** Barras horizontales: una medida por elemento, ordenadas; el clic filtra o selecciona. */
export function BarList({
  rows,
  format,
  selected,
  onSelect,
  label,
}: {
  rows: BarRow[];
  format: (n: number) => string;
  selected?: string;
  onSelect?: (id: string) => void;
  label: string;
}) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  if (!rows.length) return <p className="muted">Sin registros en este período.</p>;
  return (
    <ul className="viz-bars" aria-label={label}>
      {rows.map((r) => {
        const body = (
          <>
            <span className="viz-bar-label">{r.label}</span>
            <span className="viz-bar-track" aria-hidden="true">
              <i
                data-negative={r.value < 0 || undefined}
                style={{ width: Math.max(1.5, (100 * Math.abs(r.value)) / max) + '%' }}
              />
            </span>
            <strong>{format(r.value)}</strong>
            {r.note && <small>{r.note}</small>}
          </>
        );
        return (
          <li key={r.id} data-on={selected === r.id || undefined}>
            {onSelect ? (
              <button type="button" aria-pressed={selected === r.id} onClick={() => onSelect(r.id)}>
                {body}
              </button>
            ) : (
              <div>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
