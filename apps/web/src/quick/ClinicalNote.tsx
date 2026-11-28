import { useEffect, useRef, useState } from 'react';
import { Button, Field } from '@dental/ui';
type Recognition = {
  processLocally: boolean;
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult:
    | ((e: {
        resultIndex: number;
        results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
      }) => void)
    | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};
export function ClinicalNote({ initial }: { initial?: string }) {
  const [text, setText] = useState(initial ?? ''),
    [active, setActive] = useState(false),
    [message, setMessage] = useState('');
  const rec = useRef<Recognition | null>(null);
  useEffect(
    () => () => {
      if (rec.current) {
        rec.current.onresult = null;
        rec.current.onend = null;
        rec.current.onerror = null;
        rec.current.abort();
      }
    },
    [],
  );
  function dictate() {
    if (active) {
      rec.current?.stop();
      return;
    }
    const w = window as SpeechWindow,
      Constructor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    const r = Constructor ? new Constructor() : null;
    if (!r || !('processLocally' in r)) {
      setMessage('Este navegador no admite dictado local. Puedes escribir la evolución.');
      return;
    }
    r.processLocally = true;
    r.lang = 'es-ES';
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e) => {
      let line = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const result = e.results[i];
        if (result?.isFinal) line += result[0].transcript + ' ';
      }
      if (line)
        setText((t) => (t + (t && !t.endsWith('\n') ? ' ' : '') + line.trim()).slice(0, 8000));
    };
    r.onend = () => setActive(false);
    r.onerror = () =>
      setMessage(
        'Revise el permiso de micrófono y la disponibilidad del paquete de español en este navegador.',
      );
    rec.current = r;
    try {
      r.start();
      setActive(true);
      setMessage('Dictado en el dispositivo. Revisa el texto antes de guardar.');
    } catch {
      setMessage('No se pudo iniciar el micrófono local.');
    }
  }
  return (
    <div>
      <Field label="Evolución clínica">
        <textarea
          name="note"
          rows={5}
          maxLength={8000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Motivo, hallazgos y tratamiento realizado"
        />
      </Field>
      <div className="contact-actions">
        <Button type="button" variant="secondary" onClick={dictate}>
          {active ? 'Terminar dictado' : 'Dictar en este dispositivo'}
        </Button>
        <label>
          Agregar sección{' '}
          <select
            value=""
            onChange={(e) => {
              if (e.target.value)
                setText((v) => (v + (v ? '\n' : '') + e.target.value + '\n').slice(0, 8000));
            }}
          >
            <option value="">Seleccionar</option>
            {[
              'Motivo de consulta',
              'Hallazgos',
              'Valoración profesional',
              'Tratamiento realizado',
              'Seguimiento',
            ].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      </div>
      {message && <p className="note">{message}</p>}
    </div>
  );
}
