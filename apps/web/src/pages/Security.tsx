import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { Button, Field } from '@dental/ui';
import { api, HttpError, setAccessToken, type Session } from '../api';
import { useMe } from '../session';

export function Security() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const [setup, setSetup] = useState<{ otpauthUri: string; secret: string } | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (setup) void QRCode.toDataURL(setup.otpauthUri, { margin: 1, width: 220 }).then(setQr);
  }, [setup]);

  async function start() {
    try {
      setSetup(await api('/auth/2fa/setup', { method: 'POST' }));
      setMsg(null);
    } catch (e) {
      setMsg({ ok: false, text: e instanceof HttpError ? e.message : 'No se pudo iniciar.' });
    }
  }
  async function verify(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get('code'));
    try {
      const s = await api<Session>('/auth/2fa/verify', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      setAccessToken(s.accessToken);
      setSetup(null);
      setMsg({
        ok: true,
        text: 'Verificación en dos pasos activada. Desde ahora el ingreso pedirá su código.',
      });
      await qc.invalidateQueries();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof HttpError ? err.message : 'Código incorrecto.' });
    }
  }
  return (
    <div className="stack">
      <div>
        <h1>Seguridad</h1>
        <p className="lead">
          Verificación en dos pasos (TOTP). Opcional; recomendada para el Dueño.
        </p>
      </div>
      {msg && (
        <p className={msg.ok ? 'ok-box' : 'alert'} role="status">
          {msg.text}
        </p>
      )}
      <section className="card">
        <h2>Verificación en dos pasos</h2>
        {me?.user.totpEnabled ? (
          <p>
            <span className="badge ok">Activa</span> Su cuenta pide un código de 6 dígitos al
            ingresar.
          </p>
        ) : !setup ? (
          <>
            <p>Use Google Authenticator, Microsoft Authenticator u otra aplicación compatible.</p>
            <Button onClick={() => void start()}>Activar verificación en dos pasos</Button>
          </>
        ) : (
          <div className="row" style={{ alignItems: 'flex-start', gap: 24 }}>
            {qr && (
              <img className="qr" src={qr} alt="Código QR para su aplicación de autenticación" />
            )}
            <form
              className="stack"
              style={{ minWidth: 260, flex: 1 }}
              onSubmit={(e) => void verify(e)}
            >
              <ol className="small">
                <li>Escanee el QR con su aplicación.</li>
                <li>
                  O ingrese esta clave a mano:{' '}
                  <code data-testid="secreto-totp">{setup.secret}</code>
                </li>
                <li>Escriba el código de 6 dígitos que muestra.</li>
              </ol>
              <Field label="Código de 6 dígitos">
                <input
                  name="code"
                  inputMode="numeric"
                  pattern="\d{6}"
                  autoComplete="one-time-code"
                  required
                />
              </Field>
              <Button type="submit">Confirmar y activar</Button>
              <p className="muted small">
                En el equipo de desarrollo también puede obtener el código con{' '}
                <code>pnpm demo:codigo {me?.user.email}</code>.
              </p>
            </form>
          </div>
        )}
      </section>
      <section className="card">
        <h2>Cómo protegemos su sesión</h2>
        <ul className="small">
          <li>La sesión se cierra tras {30} minutos sin uso (configurable por clínica).</li>
          <li>5 intentos fallidos bloquean la cuenta 15 minutos.</li>
          <li>
            Si alguien reutiliza una sesión robada, se cierran todas las sesiones de esa familia.
          </li>
          <li>
            Si el Dueño desactiva su acceso, deja de funcionar en la siguiente acción, no a los 15
            minutos.
          </li>
        </ul>
      </section>
    </div>
  );
}
