import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { can, useMe } from '../session';
import { api } from '../api';
import { Feedback } from '../components/PracticeUI';
import { ExternalInvoices, ReportChat } from '../operations/Insights';
import { ManagementReport } from '../operations/Report';
import { CashBook, Inventory, Laboratory, TeamChat } from '../operations/Records';
import { PatientImport } from '../operations/PatientImport';
import '../operations/operations.css';

export function Operations() {
  const { data: me } = useMe();
  const clinic = useQuery({
    queryKey: ['active-modules', me?.activeClinic.id],
    queryFn: () => api<{ modules: { moduleCode: string; enabled: boolean }[] }>('/clinics/current'),
    enabled: !!me,
  });
  const enabled = (m: string) =>
    clinic.data?.modules.some((item) => item.moduleCode === m && item.enabled);
  const tabs = [
    {
      id: 'report',
      label: 'Analítica',
      show: can(me, 'reports:financial') && enabled('FINANCE'),
      view: ManagementReport,
    },
    {
      id: 'ai',
      label: 'Reportes IA',
      show: can(me, 'reports:financial') && enabled('FINANCE'),
      view: ReportChat,
    },
    {
      id: 'invoice',
      label: 'Comprobantes',
      show: can(me, 'billing:collect') && enabled('FINANCE'),
      view: ExternalInvoices,
    },
    {
      id: 'cash',
      label: 'Caja y gastos',
      show: can(me, 'billing:collect') && enabled('FINANCE'),
      view: CashBook,
    },
    {
      id: 'inventory',
      label: 'Inventario',
      show: can(me, 'traceability:write') && enabled('FINANCE'),
      view: Inventory,
    },
    {
      id: 'lab',
      label: 'Laboratorio',
      show: can(me, 'traceability:write') && enabled('TRACE'),
      view: Laboratory,
    },
    {
      id: 'chat',
      label: 'Chat interno',
      show: can(me, 'patient:read_demographics'),
      view: TeamChat,
    },
    {
      id: 'import',
      label: 'Importar pacientes',
      show: can(me, 'patient:write') && me?.role !== 'SPECIALIST',
      view: PatientImport,
    },
  ].filter((x) => x.show);
  const [query, setQuery] = useSearchParams();
  const active = tabs.find((t) => t.id === query.get('view')) ?? tabs[0];
  const Panel = active?.view;
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Gestión y analítica</h1>
          <p className="lead">Seguimiento de caja, actividad clínica y operación del equipo.</p>
        </div>
      </div>
      <Feedback error={clinic.error} />
      {!clinic.data ? (
        <p>Cargando módulos…</p>
      ) : (
        <>
          <nav className="tabs ops-tabs" aria-label="Módulos operativos">
            {tabs.map((t) => (
              <button
                type="button"
                key={t.label}
                aria-current={t === active ? 'page' : undefined}
                className={t === active ? 'active' : ''}
                onClick={() => setQuery({ view: t.id })}
              >
                {t.label}
              </button>
            ))}
          </nav>
          {Panel ? (
            <Panel key={me?.activeClinic.id} />
          ) : (
            <p className="note">Esta membresía no tiene permisos operativos.</p>
          )}
        </>
      )}
    </div>
  );
}
