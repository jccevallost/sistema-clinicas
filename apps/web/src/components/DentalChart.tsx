import { lazy, Suspense, useMemo, useState } from 'react';
import { Button, Field, Skeleton } from '@dental/ui';
import { DENTAL_CONDITIONS, type PracticeData, type PracticeRecord } from '@dental/shared';
import { can, useMe, fmtDate } from '../session';
import { Icon } from './Icon';
import { Empty, Feedback, useRecords, useSave } from './PracticeUI';
import { CONDITION_COLORS } from '../odontogram3d/marks';
import { marksAt, type Visit } from '../odontogram3d/history';
import { ChartHistory, useChartHistory } from './ChartHistory';
const permanent = [
  [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28],
  [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38],
];
const primary = [
  [55, 54, 53, 52, 51, 61, 62, 63, 64, 65],
  [85, 84, 83, 82, 81, 71, 72, 73, 74, 75],
];
// Mismos colores que el modelo 3D; la endodoncia solo existe en 3D (conductos).
const { ENDO: _endo, ...colors } = CONDITION_COLORS;
// El visor 3D (three.js) se descarga solo cuando alguien lo abre.
const Odontogram3D = lazy(() => import('../odontogram3d/Odontogram3D'));
function ToothDrawing({
  tooth,
  marks,
  lower,
}: {
  tooth: number;
  marks: PracticeRecord<'DENTAL'>[];
  lower: boolean;
}) {
  const molar = tooth % 10 >= 6 || (Math.floor(tooth / 10) >= 5 && tooth % 10 >= 4);
  const missing = marks.some((m) => m.data.condition === 'MISSING');
  const extraction = marks.some((m) => m.data.condition === 'EXTRACTION');
  const implant = marks.some((m) => m.data.condition === 'IMPLANT');
  const crown = marks.find((m) => m.data.condition === 'CROWN');
  const surface = (s: string) => {
    const mark = marks.find((m) => m.data.surface === s || m.data.surface === 'TOTAL');
    return mark ? colors[mark.data.condition] : '#f5f7fa';
  };
  return (
    <svg viewBox="0 0 48 76" aria-hidden="true">
      <g transform={lower ? 'translate(0 76) scale(1 -1)' : ''} opacity={missing ? 0.3 : 1}>
        <path
          d={
            molar
              ? 'M9 36C7 47 8 65 13 70c4 2 5-20 10-20s8 22 12 20c5-8 6-26 4-34'
              : 'M13 35c0 12 5 33 11 36 6-3 11-24 11-36'
          }
          fill="#f5f7fa"
          stroke="#b8c5d1"
          strokeWidth="1.2"
        />
        <path
          d="M10 8Q24 2 38 8L41 31Q38 40 24 40T7 31Z"
          fill={crown ? colors.CROWN : '#f9fafc'}
          stroke="#9eaebd"
          strokeWidth="1.2"
        />
        {!crown && (
          <>
            <path
              d="M10 10 18 18h12l8-8Q24 4 10 10Z"
              fill={surface('V')}
              stroke="#bdc9d3"
              strokeWidth=".7"
            />
            <path
              d="m10 10 8 8v10l-9 5Q6 20 10 10Z"
              fill={surface('M')}
              stroke="#bdc9d3"
              strokeWidth=".7"
            />
            <path
              d="m38 10-8 8v10l9 5q3-13-1-23Z"
              fill={surface('D')}
              stroke="#bdc9d3"
              strokeWidth=".7"
            />
            <path
              d="m9 33 9-5h12l9 5q-15 11-30 0Z"
              fill={surface('L')}
              stroke="#bdc9d3"
              strokeWidth=".7"
            />
            <rect
              x="18"
              y="18"
              width="12"
              height="10"
              rx="2"
              fill={surface('O')}
              stroke="#b8c5d1"
              strokeWidth=".7"
            />
          </>
        )}
        {implant && (
          <path
            d="M24 43v26m-7-22h14m-13 5h12m-11 5h10m-9 5h8"
            stroke={colors.IMPLANT}
            strokeWidth="2.5"
          />
        )}
      </g>
      {(missing || extraction) && (
        <path
          d="m7 8 34 62M41 8 7 70"
          stroke={missing ? '#8998a8' : colors.EXTRACTION}
          strokeWidth="2.5"
        />
      )}
    </svg>
  );
}
export function DentalChart({ patientId }: { patientId: string }) {
  const { data: me } = useMe();
  const [child, setChild] = useState(false);
  const [selected, setSelected] = useState(16);
  const [surface, setSurface] = useState<PracticeData['DENTAL']['surface']>('O');
  const [condition, setCondition] = useState<PracticeData['DENTAL']['condition']>('CARIES');
  const [state, setState] = useState<PracticeData['DENTAL']['state']>('PLANNED');
  const current = useRecords('DENTAL', patientId);
  const endo = useRecords('ENDO', patientId);
  const history = useChartHistory(patientId);
  const [picked, setPicked] = useState<Visit | null>(null);
  // Al elegir una consulta pasada, el esquema y el 3D muestran cómo quedó la boca ese día.
  const marks = useMemo(
    () =>
      picked
        ? {
            ...current,
            data: [...picked.dental.entries()].map(
              ([id, data]) => ({ id, data }) as unknown as PracticeRecord<'DENTAL'>,
            ),
          }
        : current,
    [picked, current],
  );
  const save = useSave('DENTAL');
  const write = can(me, 'clinical:write');
  const rows = child ? primary : permanent;
  const toothMarks = marks.data?.filter((m) => m.data.tooth === selected) ?? [];
  const [mode, setMode] = useState<'2d' | '3d'>('2d');
  const marks3d = useMemo(
    () =>
      picked
        ? marksAt(picked)
        : [
            ...(current.data ?? []).map((m) => ({
              tooth: m.data.tooth,
              condition: m.data.condition,
              state: m.data.state,
              surface: m.data.surface,
            })),
            ...(endo.data ?? []).map((e) => ({
              tooth: e.data.tooth,
              condition: 'ENDO' as const,
              state: (e.data.stage === 'CONTROL' ? 'COMPLETED' : 'PLANNED') as
                'COMPLETED' | 'PLANNED',
            })),
          ],
    [picked, current.data, endo.data],
  );
  return (
    <div className="stack">
      <section className="card">
        <div className="card-header">
          <div>
            <h2>Odontograma</h2>
            <p>Registro por pieza y superficie · nomenclatura FDI</p>
          </div>
          <div className="chart-toolbar">
            <button
              className={!child ? 'active' : ''}
              onClick={() => {
                setChild(false);
                setSelected(16);
              }}
            >
              Permanente · 32
            </button>
            <button
              className={child ? 'active' : ''}
              onClick={() => {
                setChild(true);
                setSelected(55);
              }}
            >
              Temporal · 20
            </button>
            <button className={mode === '2d' ? 'active' : ''} onClick={() => setMode('2d')}>
              Esquema
            </button>
            <button className={mode === '3d' ? 'active' : ''} onClick={() => setMode('3d')}>
              Vista 3D
            </button>
          </div>
        </div>
        <ChartHistory visits={history.visits} picked={picked} onPick={setPicked} />
        <div className="chart-layout">
          {mode === '3d' ? (
            <Suspense fallback={<Skeleton label="Cargando vista 3D" rows={4} />}>
              <Odontogram3D
                marks={marks3d}
                dentition={child ? 'primary' : 'permanent'}
                selected={selected}
                onSelect={setSelected}
              />
            </Suspense>
          ) : (
            <div>
              <div className="odontogram">
                <div className="tooth-map-title">
                  DERECHA DEL PACIENTE · MAXILAR SUPERIOR · IZQUIERDA
                </div>
                {rows.map((row, i) => (
                  <div key={i}>
                    <div className={`tooth-row ${child ? 'pediatric' : ''}`}>
                      {row.map((t) => (
                        <button
                          className={`tooth-button ${t === selected ? 'selected' : ''}`}
                          aria-label={`Pieza ${t}`}
                          aria-pressed={t === selected}
                          onClick={() => setSelected(t)}
                          key={t}
                        >
                          {i === 0 && <span>{t}</span>}
                          <ToothDrawing
                            tooth={t}
                            lower={i === 1}
                            marks={marks.data?.filter((m) => m.data.tooth === t) ?? []}
                          />
                          {i === 1 && <span>{t}</span>}
                        </button>
                      ))}
                    </div>
                    {i === 0 && (
                      <div style={{ borderTop: '1px dashed #dfe6eb', margin: '14px 0' }} />
                    )}
                  </div>
                ))}
                <div className="tooth-map-title">MAXILAR INFERIOR</div>
              </div>
              <div className="chart-legend">
                {Object.entries(colors).map(([key, color]) => (
                  <span key={key}>
                    <i className="legend-swatch" style={{ background: color }} />
                    {DENTAL_CONDITIONS[key as keyof typeof colors]}
                  </span>
                ))}
              </div>
            </div>
          )}
          {picked ? (
            <aside className="chart-side">
              <p className="muted small">
                Vista de una consulta pasada. Vuelve a <strong>Hoy</strong> para registrar o editar
                hallazgos.
              </p>
            </aside>
          ) : (
            <aside className="chart-side">
              <h2 style={{ fontSize: 30 }}>Pieza {selected}</h2>
              <p className="muted tiny">1. Superficie · 2. Hallazgo · 3. Estado</p>
              <div className="surface-selector">
                {['', 'V', '', 'M', 'O', 'D', '', 'L', ''].map((s, i) =>
                  s ? (
                    <button
                      aria-pressed={surface === s}
                      className={surface === s ? 'active' : ''}
                      key={i}
                      onClick={() => setSurface(s as typeof surface)}
                    >
                      {s}
                    </button>
                  ) : (
                    <span key={i} />
                  ),
                )}
                <button
                  className={surface === 'TOTAL' ? 'active' : ''}
                  style={{ gridColumn: '1/-1', width: '100%' }}
                  onClick={() => setSurface('TOTAL')}
                >
                  Pieza completa
                </button>
              </div>
              {write && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    save.mutate(
                      {
                        patientId,
                        data: {
                          tooth: selected,
                          surface,
                          condition,
                          state,
                          notes: String(new FormData(form).get('notes')),
                        },
                      },
                      { onSuccess: () => form.reset() },
                    );
                  }}
                >
                  <div className="field">
                    <span>Hallazgo</span>
                    <div className="condition-palette" role="group" aria-label="Hallazgo">
                      {Object.entries(DENTAL_CONDITIONS).map(([key, label]) => (
                        <button
                          type="button"
                          key={key}
                          aria-pressed={condition === key}
                          onClick={() => setCondition(key as typeof condition)}
                        >
                          <i
                            className="legend-swatch"
                            style={{ background: colors[key as keyof typeof colors] }}
                          />
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="field">
                    <span>Estado</span>
                    <div className="chip-row" role="group" aria-label="Estado clínico">
                      {(
                        [
                          ['PLANNED', 'Por tratar'],
                          ['COMPLETED', 'Realizado'],
                          ['EXISTING', 'Existente'],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          type="button"
                          key={key}
                          className="chip"
                          aria-pressed={state === key}
                          onClick={() => setState(key)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <Field label="Observación">
                    <textarea name="notes" placeholder="Detalle del hallazgo" maxLength={1000} />
                  </Field>
                  <Button busy={save.isPending} style={{ width: '100%' }}>
                    <Icon name="plus" size={16} />
                    Registrar {DENTAL_CONDITIONS[condition].toLowerCase()} ·{' '}
                    {surface === 'TOTAL' ? 'pieza completa' : surface}
                  </Button>
                </form>
              )}
              <Feedback
                error={save.error ?? marks.error}
                success={save.isSuccess ? 'Marca guardada y auditada.' : undefined}
              />
            </aside>
          )}
        </div>
      </section>
      <section className="card">
        <div className="card-header">
          <h2>Registro de la pieza {selected}</h2>
          <span className="badge">
            {toothMarks.length} {toothMarks.length === 1 ? 'hallazgo' : 'hallazgos'}
          </span>
        </div>
        {toothMarks.map((m) => (
          <div className="appointment-row" key={m.id}>
            <span className="legend-swatch" style={{ background: colors[m.data.condition] }} />
            <div className="details">
              <strong>
                {DENTAL_CONDITIONS[m.data.condition]} ·{' '}
                {m.data.surface === 'TOTAL' ? 'Pieza completa' : m.data.surface}
              </strong>
              <small>
                {m.data.notes || 'Sin observaciones'} · {fmtDate(m.createdAt)}
              </small>
            </div>
            <span className="badge">
              {m.data.state === 'COMPLETED'
                ? 'Realizado'
                : m.data.state === 'PLANNED'
                  ? 'Por tratar'
                  : 'Existente'}
            </span>
            {write && !picked && m.data.state === 'PLANNED' && (
              <Button
                variant="secondary"
                disabled={save.isPending}
                onClick={() => save.mutate({ ...m, data: { ...m.data, state: 'COMPLETED' } })}
              >
                Marcar realizado
              </Button>
            )}
          </div>
        ))}
        {!toothMarks.length && (
          <Empty
            title="Sin hallazgos registrados"
            text="Las marcas que guardes para esta pieza aparecerán aquí con fecha y estado."
          />
        )}
      </section>
    </div>
  );
}
const defaultCanals = [
  { name: 'MV', length: 20, instrument: '', filled: false },
  { name: 'ML', length: 20, instrument: '', filled: false },
  { name: 'D', length: 21, instrument: '', filled: false },
];
export function EndoChart({ patientId }: { patientId: string }) {
  const { data: me } = useMe();
  const [record, setRecord] = useState<PracticeRecord<'ENDO'> | null>(null);
  const [tooth, setTooth] = useState(16);
  const [canals, setCanals] = useState<PracticeData['ENDO']['canals']>(defaultCanals);
  const records = useRecords('ENDO', patientId);
  const save = useSave('ENDO');
  const write = can(me, 'clinical:write');
  const [stage, setStage] = useState<PracticeData['ENDO']['stage']>('DIAGNOSIS');
  const load = (r: PracticeRecord<'ENDO'>) => {
    setRecord(r);
    setTooth(r.data.tooth);
    setCanals(r.data.canals);
    setStage(r.data.stage);
    save.reset();
  };
  return (
    <div className="stack">
      <section className="card">
        <div className="card-header">
          <div>
            <h2>Endodograma</h2>
            <p>Diagnóstico, conductometría e instrumentación por pieza.</p>
          </div>
          <span className="badge accent">Registro profesional</span>
        </div>
        <div className="equal-col">
          <div>
            <svg
              viewBox="0 0 380 340"
              className="endo-diagram"
              role="img"
              aria-label={`Conductos de la pieza ${tooth}, ${canals.filter((c) => c.filled).length} obturados`}
            >
              <defs>
                <linearGradient id="endo-root" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#f9fafb" />
                  <stop offset="1" stopColor="#dce6ec" />
                </linearGradient>
              </defs>
              <ellipse cx="190" cy="317" rx="112" ry="10" fill="#eef3f4" />
              <path
                d="M97 30Q135 12 190 26q64-13 94 5l13 74q6 47-14 106l-32 80q-8 16-15 0l-18-120q-5-21-20 1l-31 130q-8 21-18-1L107 186q-17-42-10-156Z"
                fill="url(#endo-root)"
                stroke="#a8bcc8"
                strokeWidth="2"
              />
              <path d="M98 92q95 32 197 0" fill="none" stroke="#a8bcc8" strokeWidth="2" />
              <path d="M135 47q50 24 112 1l-8 61q-43 20-98 0Z" fill="#f3dfce" stroke="#d5b99f" />
              {canals.map((c, i) => {
                const start = 140 + (i * 100) / Math.max(1, canals.length - 1);
                const end = 151 + (i * 94) / Math.max(1, canals.length - 1);
                const y = Math.min(280, 170 + c.length * 3);
                return (
                  <g key={i}>
                    <title>
                      {c.name}: {c.length} mm
                    </title>
                    <path
                      d={`M${start} 75Q${start - 5} 140 ${end} ${y}`}
                      fill="none"
                      stroke={c.filled ? '#628dbc' : '#cb6f7b'}
                      strokeWidth={c.filled ? 7 : 3.5}
                      strokeLinecap="round"
                    />
                    <text x={end} y={y + 25} fill="#6a7b8e" fontSize="12" textAnchor="middle">
                      {c.name.slice(0, 4)}
                    </text>
                  </g>
                );
              })}
              <text x="190" y="337" textAnchor="middle" fill="#8293a3" fontSize="11">
                ESQUEMA DE REGISTRO · NO ES UNA RADIOGRAFÍA
              </text>
            </svg>
            <div className="chart-legend">
              <span>
                <i className="legend-swatch" style={{ background: '#cb6f7b' }} />
                En tratamiento
              </span>
              <span>
                <i className="legend-swatch" style={{ background: '#628dbc' }} />
                Obturado
              </span>
            </div>
          </div>
          <form
            key={record?.id ?? 'new'}
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              save.mutate(
                {
                  id: record?.id,
                  version: record?.version,
                  patientId,
                  data: {
                    tooth,
                    diagnosis: String(f.get('diagnosis')),
                    stage,
                    canals,
                    notes: String(f.get('notes')),
                  },
                },
                { onSuccess: (r) => setRecord(r) },
              );
            }}
          >
            <div className="form-grid">
              <Field label="Pieza FDI">
                <select value={tooth} onChange={(e) => setTooth(Number(e.target.value))}>
                  {permanent.flat().map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </Field>
              <Field label="Fase del tratamiento">
                <select value={stage} onChange={(e) => setStage(e.target.value as typeof stage)}>
                  <option value="DIAGNOSIS">Diagnóstico</option>
                  <option value="ACCESS">Apertura</option>
                  <option value="INSTRUMENTATION">Instrumentación</option>
                  <option value="OBTURATION">Obturación</option>
                  <option value="CONTROL">Control</option>
                </select>
              </Field>
            </div>
            <Field label="Diagnóstico registrado por el profesional">
              <input
                name="diagnosis"
                required
                defaultValue={record?.data.diagnosis}
                placeholder="Registrar diagnóstico clínico"
              />
            </Field>
            <h3>Conductos y longitud de trabajo</h3>
            {canals.map((c, i) => (
              <div className="canal-row" key={i}>
                <Field label="Conducto">
                  <input
                    value={c.name}
                    onChange={(e) =>
                      setCanals(
                        canals.map((a, j) => (j === i ? { ...a, name: e.target.value } : a)),
                      )
                    }
                  />
                </Field>
                <Field label="Longitud (mm)">
                  <input
                    type="number"
                    min="0"
                    max="40"
                    step="0.1"
                    value={c.length}
                    onChange={(e) =>
                      setCanals(
                        canals.map((a, j) =>
                          j === i ? { ...a, length: Number(e.target.value) } : a,
                        ),
                      )
                    }
                  />
                </Field>
                <Field label="Instrumento">
                  <input
                    value={c.instrument}
                    placeholder="# / conicidad"
                    onChange={(e) =>
                      setCanals(
                        canals.map((a, j) => (j === i ? { ...a, instrument: e.target.value } : a)),
                      )
                    }
                  />
                </Field>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={c.filled}
                    onChange={(e) =>
                      setCanals(
                        canals.map((a, j) => (j === i ? { ...a, filled: e.target.checked } : a)),
                      )
                    }
                  />
                  Obturado
                </label>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Quitar conducto ${i + 1}`}
                  disabled={canals.length === 1}
                  onClick={() => setCanals(canals.filter((_, j) => i !== j))}
                >
                  <Icon name="close" size={16} />
                </button>
              </div>
            ))}
            {canals.length < 6 && (
              <button
                type="button"
                className="text-button"
                onClick={() =>
                  setCanals([
                    ...canals,
                    { name: `C${canals.length + 1}`, length: 20, instrument: '', filled: false },
                  ])
                }
              >
                <Icon name="plus" size={14} />
                Agregar conducto
              </button>
            )}
            <Field label="Evolución y observaciones">
              <textarea name="notes" defaultValue={record?.data.notes} />
            </Field>
            <Feedback
              error={save.error ?? records.error}
              success={save.isSuccess ? 'Endodograma guardado y auditado.' : undefined}
            />
            {write && (
              <div className="form-footer">
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() => {
                    setRecord(null);
                    setCanals(defaultCanals);
                    save.reset();
                  }}
                >
                  Nuevo registro
                </Button>
                <Button disabled={save.isPending}>Guardar endodograma</Button>
              </div>
            )}
          </form>
        </div>
      </section>
      <section className="card">
        <h2>Tratamientos registrados</h2>
        {records.data?.map((r) => (
          <div className="appointment-row" key={r.id}>
            <span className="stat-icon blue">
              <Icon name="tooth" />
            </span>
            <div className="details">
              <strong>
                Pieza {r.data.tooth} · {r.data.diagnosis}
              </strong>
              <small>
                {r.data.canals.length} conductos · {fmtDate(r.updatedAt)} · versión {r.version}
              </small>
            </div>
            <Button variant="secondary" onClick={() => load(r)}>
              Abrir registro
            </Button>
          </div>
        ))}
        {!records.data?.length && (
          <Empty
            title="Sin endodoncias registradas"
            text="Guarda el diagnóstico y la evolución de cada pieza para construir su historia."
          />
        )}
      </section>
    </div>
  );
}
