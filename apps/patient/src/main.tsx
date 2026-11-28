import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@dental/ui/tokens.css';

/** Portal del paciente (PWA). Se construye en la Fase 1: citas, presupuestos, pagos, garantías, documentos (§13). */
function App() {
  return (
    <main style={{ maxWidth: 560, margin: '8vh auto', padding: 16 }} className="card">
      <h1>Portal del paciente</h1>
      <p>
        Aquí podrá confirmar sus citas, revisar sus presupuestos y pagar en línea. Disponible
        próximamente.
      </p>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
