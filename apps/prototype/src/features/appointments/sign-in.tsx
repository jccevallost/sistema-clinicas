'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAppointments } from './store';
import { clinicName } from './catalog';
import { Icon } from '@/components/ui';
export function SignIn({ admin = false, inline = false }: { admin?: boolean; inline?: boolean }) {
  const { signIn } = useAppointments();
  const router = useRouter();
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const form = new FormData(event.currentTarget);
    try {
      const message = await signIn(String(form.get('email')), String(form.get('password')), admin);
      if (message) setError(message);
      else if (!inline) {
        router.replace(admin ? '/admin' : '/mis-citas');
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={inline ? 'inline-sign-in' : 'sign-in-page page-width'}>
      <div className="panel sign-in-panel">
        <span className="section-icon">
          <Icon name={admin ? 'shield' : 'user'} />
        </span>
        {inline ? (
          <h3>Ingresa para enviar tu solicitud</h3>
        ) : (
          <h1>{admin ? 'Acceso del personal' : `Bienvenido a ${clinicName}`}</h1>
        )}
        <p>
          {admin
            ? 'Ingresa con tu cuenta de recepción para gestionar la agenda.'
            : 'Consulta tus citas y organiza tu próxima visita.'}
        </p>
        <form onSubmit={submit}>
          {error && (
            <p className="error-note" role="alert">
              {error}
            </p>
          )}
          <label>
            Correo electrónico
            <input name="email" type="email" autoComplete="username" required maxLength={254} />
          </label>
          <label>
            Contraseña
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
              maxLength={128}
            />
          </label>
          <button className="button primary" disabled={busy}>
            {busy ? 'Ingresando…' : 'Iniciar sesión'}
          </button>
        </form>
        {!inline && (
          <Link className="back-link" href="/">
            ← Volver al inicio
          </Link>
        )}
      </div>
    </section>
  );
}
