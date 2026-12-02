import { Integrations } from './pages/Integrations';
import { StrictMode, Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@dental/ui/tokens.css';
import './app.css';
import {
  allowNewSession,
  finishLogout,
  refresh,
  refreshUnavailable,
  setAccessToken,
  type Session,
} from './api';
import { Layout } from './components/Layout';
import { SessionActions } from './session';
import { About } from './pages/About';
import { Audit } from './pages/Audit';
import { ClinicPage } from './pages/Clinic';
import { Login } from './pages/Login';
import { MyDay } from './pages/MyDay';
import { Patients } from './pages/Patients';
import { SmileSimulator } from './pages/SmileSimulator';
import { Payments } from './pages/Payments';
import { Security } from './pages/Security';
import { Team } from './pages/Team';
import { Tools } from './pages/Tools';

const Marketing = lazy(() => import('./pages/Marketing').then((m) => ({ default: m.Marketing })));
const Intelligence = lazy(() =>
  import('./pages/Intelligence').then((m) => ({ default: m.Intelligence })),
);
const Operations = lazy(() =>
  import('./pages/Operations').then((m) => ({ default: m.Operations })),
);
const ContactCenter = lazy(() =>
  import('./pages/ContactCenter').then((m) => ({ default: m.ContactCenter })),
);
const OnlineBooking = lazy(() =>
  import('./pages/OnlineBooking').then((m) => ({ default: m.OnlineBooking })),
);
const QuickConsult = lazy(() =>
  import('./pages/QuickConsult').then((m) => ({ default: m.QuickConsult })),
);
const Agenda = lazy(() => import('./pages/Agenda').then((m) => ({ default: m.Agenda })));
const Assistant = lazy(() => import('./pages/Assistant').then((m) => ({ default: m.Assistant })));
const Quotes = lazy(() => import('./pages/Quotes').then((m) => ({ default: m.Quotes })));
const Referrals = lazy(() =>
  import('./pages/ClinicalOperations').then((m) => ({ default: m.Referrals })),
);
const Traceability = lazy(() =>
  import('./pages/ClinicalOperations').then((m) => ({ default: m.Traceability })),
);
const Personnel = lazy(() => import('./pages/Personnel').then((m) => ({ default: m.Personnel })));
const Payroll = lazy(() => import('./pages/Personnel').then((m) => ({ default: m.Payroll })));
const PatientDetail = lazy(() =>
  import('./pages/PatientDetail').then((m) => ({ default: m.PatientDetail })),
);

try {
  document.documentElement.dataset.theme =
    localStorage.getItem('dental.theme') ??
    (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
} catch {
  /* Uses the default palette. */
}
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    if (!navigator.onLine && location.pathname === '/consulta-rapida') setSession(null);
    else void refresh().then(setSession);
  }, []);
  const actions = useMemo(
    () => ({
      logout: () => {
        void finishLogout().catch(() => undefined);
        setAccessToken(null);
        setSession(null);
        queryClient.clear();
      },
      onNewToken: async () => {
        await queryClient.invalidateQueries();
      },
    }),
    [],
  );
  if (session === undefined) return <p style={{ padding: 16 }}>Cargando…</p>;
  if (!session) {
    return (
      <Routes>
        {(!navigator.onLine || refreshUnavailable) && (
          <Route
            path="/consulta-rapida"
            element={
              <main className="content">
                <Suspense fallback={<p>Abriendo consulta local…</p>}>
                  <QuickConsult offlineOnly />
                </Suspense>
              </main>
            }
          />
        )}
        <Route
          path="/acerca"
          element={
            <main style={{ padding: 16 }}>
              <About />
            </main>
          }
        />
        <Route
          path="*"
          element={
            <>
              {(!navigator.onLine || refreshUnavailable) && (
                <div className="offline-login">
                  <Link to="/consulta-rapida">Abrir consulta rápida sin conexión</Link>
                </div>
              )}
              <Login
                onSession={(value) => {
                  allowNewSession();
                  setSession(value);
                }}
              />
            </>
          }
        />
      </Routes>
    );
  }
  return (
    <SessionActions.Provider value={actions}>
      <Routes>
        <Route
          path="/login"
          element={<Navigate to={session.mfaPending ? '/seguridad' : '/'} replace />}
        />
        <Route element={<Layout />}>
          <Route index element={<MyDay />} />
          <Route path="consulta-rapida" element={null} />
          <Route path="marketing" element={<Marketing />} />
          <Route path="operaciones" element={<Operations />} />
          <Route path="reportes-ia" element={<Intelligence />} />
          <Route path="contacto" element={<ContactCenter />} />
          <Route path="agenda" element={<Agenda />} />
          <Route path="asistente" element={<Assistant />} />
          <Route path="presupuestos" element={<Quotes />} />
          <Route path="interconsultas" element={<Referrals />} />
          <Route path="trazabilidad" element={<Traceability />} />
          <Route path="personal" element={<Personnel />} />
          <Route path="nomina" element={<Payroll />} />
          <Route path="pacientes" element={<Patients />} />
          <Route path="simulador-sonrisa" element={<SmileSimulator />} />
          <Route path="pacientes/:id" element={<PatientDetail />} />
          <Route path="equipo" element={<Team />} />
          <Route path="configuracion/integraciones" element={<Integrations />} />
          <Route path="clinica" element={<ClinicPage />} />
          <Route path="cobros" element={<Payments />} />
          <Route path="auditoria" element={<Audit />} />
          <Route path="herramientas" element={<Tools />} />
          <Route path="seguridad" element={<Security />} />
          <Route path="acerca" element={<About />} />
          <Route
            path="*"
            element={
              <section className="card">
                <h1>Página no encontrada</h1>
                <a href="/">Volver al inicio</a>
              </section>
            }
          />
        </Route>
      </Routes>
    </SessionActions.Provider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route
            path="/reservar/:clinicId"
            element={
              <Suspense fallback={<p>Cargando agenda…</p>}>
                <OnlineBooking />
              </Suspense>
            }
          />
          <Route path="*" element={<App />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
