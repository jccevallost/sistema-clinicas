import { useState } from 'react';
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
      label: 'Analítica',
      show: can(me, 'reports:financial') && enabled('FINANCE'),
      view: ManagementReport,
    },
    {
      label: 'Reportes IA',
      show: can(me, 'reports:financial') && enabled('FINANCE'),
      view: ReportChat,
    },
    {
      label: 'Comprobantes',
      show: can(me, 'billing:collect') && enabled('FINANCE'),
      view: ExternalInvoices,
    },
    {
      label: 'Caja y gastos',
      show: can(me, 'billing:collect') && enabled('FINANCE'),
      view: CashBook,
    },
    {
      label: 'Inventario',
      show: can(me, 'traceability:write') && enabled('FINANCE'),
      view: Inventory,
    },
    {
      label: 'Laboratorio',
      show: can(me, 'traceability:write') && enabled('TRACE'),
      view: Laboratory,
    },
    { label: 'Chat interno', show: can(me, 'patient:read_demographics'), view: TeamChat },
    {
      label: 'Importar pacientes',
      show: can(me, 'patient:write') && me?.role !== 'SPECIALIST',
      view: PatientImport,
    },
  ].filter((x) => x.show);
  const [selected, setSelected] = useState('');
  const active = tabs.find((t) => t.label === selected) ?? tabs[0];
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
                onClick={() => setSelected(t.label)}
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
