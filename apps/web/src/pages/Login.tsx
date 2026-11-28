import { Icon } from '../components/Icon';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button, Field, VendorMark } from '@dental/ui';
import { api, HttpError, setAccessToken, type Session } from '../api';

export function Login({ onSession }: { onSession: (s: Session) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [needTotp, setNeedTotp] = useState(false);
  const navigate = useNavigate();
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(null);
    try {
      const s = await api<Session>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: f.get('email'),
          password: f.get('password'),
          ...(f.get('totp') ? { totp: f.get('totp') } : {}),
        }),
      });
      setAccessToken(s.accessToken);
      onSession(s);
      navigate(s.mfaPending ? '/seguridad' : '/');
    } catch (err) {
      if (err instanceof HttpError && err.body.code === 'TOTP_REQUIRED') {
        setNeedTotp(true);
        setError('Ingrese el código de 6 dígitos de su aplicación de autenticación.');
        return;
      }
      setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión.');
    }
  }
  return (
    <main className="login-shell">
      <aside className="login-story">
        <div className="row center">
          <span className="brand-symbol">
            <Icon name="tooth" size={30} />
          </span>
          <strong>Tu espacio clínico</strong>
        </div>
        <h2>
          Más tiempo para cuidar.
          <br />
          Todo lo demás, en su lugar.
        </h2>
        <p>La atención, el seguimiento y tu equipo conectados en una sola experiencia.</p>
        <span className="eyebrow" style={{ marginTop: 55 }}>
          GESTIÓN ODONTOLÓGICA CON PROPÓSITO
        </span>
      </aside>
      <div className="login-form">
        <form onSubmit={submit} aria-labelledby="t">
          <h1 id="t">Iniciar sesión</h1>
          <p className="lead">Bienvenido. Ingresa para continuar con tu clínica.</p>
          <Field label="Correo electrónico">
            <input name="email" type="email" autoComplete="username" required />
          </Field>
          <Field label="Contraseña">
            <input name="password" type="password" autoComplete="current-password" required />
          </Field>
          {needTotp && (
            <Field label="Código de verificación (6 dígitos)">
              <input
                name="totp"
                inputMode="numeric"
                pattern="\d{6}"
                autoComplete="one-time-code"
                autoFocus
                required
              />
            </Field>
          )}
          {error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )}
          <Button type="submit">Ingresar</Button>
        </form>
        {/* Marca del proveedor: solo aquí y en "Acerca de" (D-041). */}
        <footer style={{ marginTop: 16, textAlign: 'center' }}>
          <VendorMark /> <Link to="/acerca">Acerca de</Link>
        </footer>
      </div>
    </main>
  );
}
