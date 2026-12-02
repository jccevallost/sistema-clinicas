import { useEffect, useRef, useState } from 'react';
import { QUADRANTS } from './anatomy';
import { CONDITION_COLORS, CONDITION_LABELS, toothName } from './marks';
import { createOdontogramScene, type Mark3D, type OdontogramScene, type View } from './scene';
import './odontogram3d.css';

const VIEWS: [View, string][] = [
  ['front', 'Frente'],
  ['upper', 'Maxilar'],
  ['lower', 'Mandíbula'],
  ['right', 'Derecha'],
  ['left', 'Izquierda'],
];
const STATES = { EXISTING: 'existente', PLANNED: 'planificado', COMPLETED: 'realizado' } as const;

/**
 * Odontograma 3D navegable: arrastrar para girar, rueda o pellizco para acercar, clic para elegir
 * una pieza. Es una vista de apoyo: el registro clínico sigue en el esquema 2D por caras.
 */
export default function Odontogram3D({
  marks,
  dentition = 'permanent',
  selected,
  onSelect,
  height = 420,
}: {
  marks: Mark3D[];
  dentition?: 'permanent' | 'primary';
  selected?: number | null;
  onSelect?: (tooth: number) => void;
  height?: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<OdontogramScene | null>(null);
  const [view, setView] = useState<View>('front');
  const [roots, setRoots] = useState(false);
  const [numbers, setNumbers] = useState(true);
  const [hover, setHover] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<number | null>(selected ?? null);
  const select = useRef(onSelect);
  select.current = onSelect;

  useEffect(() => {
    if (!host.current) return;
    try {
      scene.current = createOdontogramScene(host.current, {
        dentition,
        roots,
        numbers,
        reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
        onHover: setHover,
        onSelect: (tooth) => {
          setPicked(tooth);
          select.current?.(tooth);
        },
      });
    } catch {
      setFailed(true);
    }
    return () => {
      scene.current?.dispose();
      scene.current = null;
    };
    // La escena se crea una vez; los cambios llegan por los efectos de abajo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => scene.current?.setMarks(marks), [marks]);
  useEffect(
    () => scene.current?.setOptions({ dentition, roots, numbers }),
    [dentition, roots, numbers],
  );
  useEffect(() => {
    if (selected !== undefined) setPicked(selected);
  }, [selected]);
  useEffect(() => scene.current?.setSelected(picked), [picked]);

  const focusTooth = picked ?? hover;
  const info = focusTooth ? marks.filter((m) => m.tooth === focusTooth) : [];
  const teeth = QUADRANTS[dentition].flat();
  const present = [...new Set(marks.map((m) => m.condition))];

  if (failed)
    return (
      <p className="note">
        Este equipo no permite la vista 3D. Usa el esquema por piezas para revisar y registrar.
      </p>
    );
  return (
    <div className="o3d" role="group" aria-label="Odontograma 3D">
      <div className="o3d-toolbar">
        <div className="o3d-views" role="group" aria-label="Vista">
          {VIEWS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              className="chip"
              aria-pressed={view === key}
              onClick={() => {
                setView(key);
                scene.current?.view(key);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="o3d-options">
          <label className="toggle-inline">
            <input type="checkbox" checked={roots} onChange={(e) => setRoots(e.target.checked)} />
            Raíces
          </label>
          <label className="toggle-inline">
            <input
              type="checkbox"
              checked={numbers}
              onChange={(e) => setNumbers(e.target.checked)}
            />
            Números
          </label>
          <select
            aria-label="Ir a la pieza"
            value=""
            onChange={(e) => {
              const tooth = Number(e.target.value);
              if (!tooth) return;
              setPicked(tooth);
              onSelect?.(tooth);
              scene.current?.focus(tooth);
            }}
          >
            <option value="">Ir a pieza…</option>
            {teeth.map((t) => (
              <option key={t} value={t}>
                {t} · {toothName(t)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="o3d-stage" ref={host} style={{ ['--o3d-h' as string]: height + 'px' }}>
        {focusTooth && (
          <div className="o3d-info" aria-live="polite">
            <strong>
              {focusTooth} · {toothName(focusTooth)}
            </strong>
            {info.length ? (
              info.map((m, i) => (
                <span key={i} style={{ ['--tag' as string]: CONDITION_COLORS[m.condition] }}>
                  <i aria-hidden="true" data-state={m.state} />
                  {CONDITION_LABELS[m.condition]}
                  {m.surface && m.surface !== 'TOTAL' ? ` (${m.surface})` : ''} · {STATES[m.state]}
                </span>
              ))
            ) : (
              <span className="muted">Sin hallazgos</span>
            )}
          </div>
        )}
        <p className="o3d-hint" aria-hidden="true">
          Arrastra para girar · rueda para acercar · clic en una pieza
        </p>
      </div>
      {present.length > 0 && (
        <div className="o3d-legend">
          {present.map((c) => (
            <span key={c} style={{ ['--tag' as string]: CONDITION_COLORS[c] }}>
              <i aria-hidden="true" />
              {CONDITION_LABELS[c]}
            </span>
          ))}
          <span className="o3d-legend-states">
            <i aria-hidden="true" data-state="EXISTING" /> existente
            <i aria-hidden="true" data-state="PLANNED" /> planificado
          </span>
        </div>
      )}
      <ul className="sr-only">
        {marks.map((m, i) => (
          <li key={i}>
            Pieza {m.tooth}: {CONDITION_LABELS[m.condition]}, {STATES[m.state]}
          </li>
        ))}
      </ul>
    </div>
  );
}
