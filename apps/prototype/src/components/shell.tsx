'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Icon } from './ui';
import { clinicAddress, clinicName, useAppointments } from '@/features/appointments/store';
export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname(),
    router = useRouter();
  const admin = path.startsWith('/admin');
  const { patient, staff, signOut } = useAppointments();
  const user = admin ? staff : patient;
  return (
    <>
      <a className="skip-link" href="#contenido">
        Saltar al contenido
      </a>
      <header className="site-header">
        <div className="header-inner">
          <Link
            href={admin ? '/admin' : '/'}
            aria-label={`${clinicName}, inicio`}
            className="brand"
          >
            <span className="brand-mark">
              <Icon name="tooth" size={27} />
            </span>
            <span>
              {clinicName}
              <small>GESTIÓN ODONTOLÓGICA</small>
            </span>
          </Link>
          {admin ? (
            <nav aria-label="Navegación administrativa">
              <Link href="/admin" aria-current={path === '/admin' ? 'page' : undefined}>
                Agenda y tareas
              </Link>
            </nav>
          ) : (
            <nav aria-label="Navegación principal">
              {[
                ['/', 'Inicio'],
                ['/agendar', 'Agendar cita'],
                ['/mis-citas', 'Mis citas'],
              ].map(([href, label]) => (
                <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}>
                  {label}
                </Link>
              ))}
            </nav>
          )}
          <div className="account-area">
            {user ? (
              <>
                <span className="account-name">
                  {user.name}
                  <small>{admin ? 'Recepción' : 'Mi cuenta'}</small>
                </span>
                <button
                  className="button secondary compact"
                  onClick={async () => {
                    await signOut(admin);
                    router.replace(admin ? '/admin/ingresar' : '/');
                    router.refresh();
                  }}
                >
                  Salir
                </button>
              </>
            ) : !admin ? (
              <Link className="button secondary compact" href="/ingresar">
                Ingresar
              </Link>
            ) : (
              <span className="muted small-text">Acceso del personal</span>
            )}
          </div>
        </div>
      </header>
      <main id="contenido" tabIndex={-1}>
        {children}
      </main>
      <footer className="site-footer">
        <span>
          © {new Date().getFullYear()} {clinicName}
        </span>
        <span>
          <Icon name="pin" size={15} />
          {clinicAddress}
        </span>
      </footer>
    </>
  );
}
