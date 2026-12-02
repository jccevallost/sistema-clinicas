import { useEffect, useRef, useState } from 'react';
import { Button, Field } from '@dental/ui';
import { Icon } from '../components/Icon';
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
  onaudiostart: (() => void) | null;
  onsoundstart: (() => void) | null;
  onspeechstart: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type Options = { langs: string[]; processLocally: true };
type RecognitionClass = (new () => Recognition) & {
  available?: (o: Options) => Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>;
  install?: (o: Options) => Promise<boolean>;
};
type SpeechWindow = Window & {
  SpeechRecognition?: RecognitionClass;
  webkitSpeechRecognition?: RecognitionClass;
};
// Con internet se usa la voz de Google (escribe en tiempo real); sin internet, el modelo del equipo.
const CLOUD_LANG = 'es-EC',
  LOCAL_LANG = 'es-419',
  CONSENT = 'dictado-google-aceptado';
const SECTIONS = [
  'Motivo de consulta',
  'Hallazgos',
  'Valoración profesional',
  'Tratamiento realizado',
  'Seguimiento',
];
function accepted() {
  try {
    return localStorage.getItem(CONSENT) === 'si';
  } catch {
    return false;
  }
}
export function ClinicalNote({
  initial,
  onTextChange,
}: {
  initial?: string;
  /** Avisa el texto ya fijado (no lo que se está oyendo) para armar el presupuesto. */
  onTextChange?: (text: string) => void;
}) {
  const [text, setText] = useState(initial ?? ''),
    [active, setActive] = useState(false),
    [message, setMessage] = useState(''),
    [partial, setPartial] = useState(''),
    [asking, setAsking] = useState(false);
  const join = (t: string, line: string) =>
    (t + (t && !t.endsWith('\n') && !t.endsWith(' ') ? ' ' : '') + line.trim()).slice(0, 8000);
  const notify = useRef(onTextChange);
  notify.current = onTextChange;
  useEffect(() => notify.current?.(text), [text]);
  const rec = useRef<Recognition | null>(null);
  const wanted = useRef(false);
  const starting = useRef(false);
  const partialRef = useRef('');
  const heardSound = useRef(false);
  const stopped = 'Dictado detenido. Revisa el texto antes de guardar.';
  const commit = () => {
    const heard = partialRef.current;
    if (heard) setText((t) => join(t, heard));
    partialRef.current = '';
    setPartial('');
  };
  function stop() {
    const r = rec.current;
    wanted.current = false;
    setActive(false);
    setMessage(
      heardSound.current
        ? stopped
        : 'Dictado detenido: no llegó sonido del micrófono. En Mac: Ajustes del Sistema → Privacidad → Micrófono → activa Google Chrome. Revisa también qué micrófono usa Chrome en el candado de la barra de direcciones.',
    );
    if (!r) return;
    // Lo que se estaba oyendo queda escrito y se ignoran respuestas tardías (evita duplicados).
    r.onresult = null;
    commit();
    r.stop();
    setTimeout(() => {
      if (rec.current === r) {
        r.abort();
        rec.current = null;
      }
    }, 2000);
  }
  useEffect(
    () => () => {
      wanted.current = false;
      if (rec.current) {
        rec.current.onresult = null;
        rec.current.onend = null;
        rec.current.onerror = null;
        rec.current.abort();
      }
    },
    [],
  );
  async function dictate() {
    if (active) return stop();
    if (starting.current) return;
    starting.current = true;
    try {
      await listen(false);
    } finally {
      starting.current = false;
    }
  }
  async function listen(consented: boolean) {
    const w = window as SpeechWindow,
      Constructor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Constructor) {
      setMessage('Este navegador no permite dictar. Usa Chrome o escribe la nota.');
      return;
    }
    if (navigator.onLine) {
      if (!consented && !accepted()) {
        setAsking(true);
        return;
      }
      heardSound.current = false;
      return begin(Constructor, false);
    }
    const options: Options = { langs: [LOCAL_LANG], processLocally: true };
    const state =
      'processLocally' in Constructor.prototype && Constructor.available
        ? await Constructor.available(options)
        : 'unavailable';
    if (state !== 'available') {
      setMessage(
        'Sin internet el dictado necesita el español instalado en este equipo. Escribe la nota o vuelve a intentar con conexión.',
      );
      return;
    }
    heardSound.current = false;
    begin(Constructor, true);
  }
  function begin(Constructor: RecognitionClass, local: boolean) {
    const r = new Constructor();
    if (local) r.processLocally = true;
    r.lang = local ? LOCAL_LANG : CLOUD_LANG;
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      let line = '',
        heard = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const result = e.results[i];
        if (result?.isFinal) line += result[0].transcript + ' ';
        else heard += result?.[0].transcript ?? '';
      }
      if (line) setText((t) => join(t, line));
      // Las palabras aparecen en el cuadro mientras se habla; se fijan al terminar la frase.
      partialRef.current = heard.trim();
      setPartial(heard.trim());
    };
    r.onend = () => {
      if (rec.current !== r) return;
      commit();
      // Chrome corta tras un silencio: se reanuda solo hasta que el profesional toque Detener.
      if (wanted.current) return begin(Constructor, local);
      rec.current = null;
      setActive(false);
      setMessage((m) => (m.startsWith('Escuchando') ? stopped : m));
    };
    // Cada paso se muestra: así se sabe si falla el micrófono, el sonido o el reconocimiento.
    r.onaudiostart = () => setMessage('Micrófono abierto… habla ahora.');
    r.onsoundstart = () => {
      heardSound.current = true;
      setMessage('Se oye sonido…');
    };
    r.onspeechstart = () => setMessage('Escuchando… las palabras aparecen en la nota.');
    r.onerror = (e) => {
      if (e.error === 'aborted') return;
      if (e.error === 'no-speech') {
        if (!heardSound.current)
          setMessage(
            'No llega sonido del micrófono. En Mac: Ajustes del Sistema → Privacidad → Micrófono → activa Google Chrome. Revisa también qué micrófono usa Chrome en el candado de la barra de direcciones.',
          );
        return;
      }
      wanted.current = false;
      setActive(false);
      setMessage(
        e.error === 'not-allowed'
          ? 'Permite el micrófono en el candado de la barra de direcciones.'
          : e.error === 'network'
            ? 'Se perdió la conexión con el servicio de voz. Toca Dictar para seguir.'
            : 'El dictado se detuvo (' + e.error + '). Toca Dictar para seguir.',
      );
    };
    rec.current = r;
    wanted.current = true;
    try {
      r.start();
      setActive(true);
      setMessage('Abriendo el micrófono…');
    } catch {
      wanted.current = false;
      setMessage('No se pudo iniciar el micrófono.');
    }
  }
  return (
    <div>
      <Field label="Evolución clínica">
        <textarea
          name="note"
          rows={5}
          maxLength={8000}
          value={partial ? join(text, partial) : text}
          onChange={(e) => {
            setText(e.target.value);
            partialRef.current = '';
            setPartial('');
          }}
          placeholder="Motivo, hallazgos y tratamiento realizado"
        />
      </Field>
      <div className="chip-row">
        <Button
          type="button"
          variant={active ? 'primary' : 'secondary'}
          onClick={() => void dictate()}
        >
          <Icon name="mic" size={16} /> {active ? 'Detener' : 'Dictar'}
        </Button>
        {SECTIONS.map((v) => (
          <button
            type="button"
            key={v}
            className="chip"
            onClick={() => setText((t) => (t + (t ? '\n' : '') + v + ': ').slice(0, 8000))}
          >
            + {v.split(' ')[0]}
          </button>
        ))}
      </div>
      {asking && (
        <div className="note" role="dialog" aria-label="Aviso de dictado">
          <p>
            Para escribir en tiempo real, el audio se procesa en el servicio de voz de Google. No se
            guarda en la clínica. Evita dictar datos que no sean necesarios para la nota.
          </p>
          <div className="chip-row">
            <Button
              type="button"
              onClick={() => {
                try {
                  localStorage.setItem(CONSENT, 'si');
                } catch {
                  // Sin almacenamiento se vuelve a preguntar la próxima vez.
                }
                setAsking(false);
                void listen(true);
              }}
            >
              Aceptar y dictar
            </Button>
            <Button type="button" variant="ghost" onClick={() => setAsking(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
      {message && !asking && <p className="note">{message}</p>}
    </div>
  );
}
