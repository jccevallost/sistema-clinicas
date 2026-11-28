import { Suspense, useEffect, useState } from 'react';
import { NavLink, Outlet, Link, useLocation, useNavigate } from 'react-router';

import { ROLE_LABELS, type Permission } from '@dental/domain';
import { chooseSite } from '../api';
import { can, useMe, useSessionActions } from '../session';
import { Icon, type IconName } from './Icon';

type Item = {
  to: string;
  label: string;
  icon: IconName;
  permission?: Permission;
  anyPermission?: Permission[];
  allowPending?: boolean;
  group: string;
};
const NAV: Item[] = [
  { to: '/', label: 'Mi día', icon: 'grid', group: 'CLÍNICA' },
  {
    to: '/consulta-rapida',
    label: 'Consulta rápida',
    icon: 'tooth',
    anyPermission: ['clinical:write', 'patient:write', 'quote:write'],
    group: 'CLÍNICA',
  },
  {
    to: '/agenda',
    label: 'Agenda',
    icon: 'calendar',
    permission: 'schedule:read',
    group: 'CLÍNICA',
  },
  {
    to: '/pacientes',
    label: 'Pacientes',
    icon: 'users',
    permission: 'patient:read_demographics',
    group: 'CLÍNICA',
  },
  {
    to: '/interconsultas',
    label: 'Interconsultas',
    icon: 'referral',
    permission: 'patient:read_clinical',
    group: 'CLÍNICA',
  },
  {
    to: '/trazabilidad',
    label: 'Trazabilidad',
    icon: 'layers',
    permission: 'traceability:write',
    group: 'CLÍNICA',
  },
  {
    to: '/contacto',
    label: 'Centro de contacto',
    icon: 'calendar',
    permission: 'schedule:read',
    group: 'CLÍNICA',
  },
  {
    to: '/asistente',
    label: 'Asistente',
    icon: 'spark',
    permission: 'schedule:read',
    group: 'CLÍNICA',
  },
  {
    to: '/marketing',
    label: 'Marketing y campañas',
    icon: 'referral',
    permission: 'reports:financial',
    group: 'GESTIÓN',
  },
  {
    to: '/operaciones',
    label: 'Operación y resultados',
    icon: 'grid',
    anyPermission: [
      'reports:financial',
      'billing:collect',
      'schedule:read',
      'traceability:write',
      'patient:write',
    ],
    group: 'GESTIÓN',
  },
  {
    to: '/presupuestos',
    label: 'Presupuestos',
    icon: 'file',
    permission: 'quote:write',
    group: 'GESTIÓN',
  },
  {
    to: '/personal',
    label: 'Doctores y personal',
    icon: 'heart',
    permission: 'config:users',
    group: 'GESTIÓN',
  },
  {
    to: '/nomina',
    label: 'Nómina',
    icon: 'wallet',
    permission: 'reports:financial',
    group: 'GESTIÓN',
  },
  {
    to: '/cobros',
    label: 'Cobro con Deuna',
    icon: 'wallet',
    permission: 'billing:collect',
    group: 'GESTIÓN',
  },
  {
    to: '/equipo',
    label: 'Equipo y roles',
    icon: 'users',
    permission: 'config:users',
    group: 'ADMINISTRACIÓN',
  },
  {
    to: '/configuracion/integraciones',
    label: 'Integraciones',
    icon: 'grid',
    permission: 'config:clinic',
    group: 'ADMINISTRACIÓN',
  },
  {
    to: '/clinica',
    label: 'Clínica y módulos',
    icon: 'settings',
    permission: 'config:clinic',
    group: 'ADMINISTRACIÓN',
  },
  {
    to: '/auditoria',
    label: 'Auditoría',
    icon: 'shield',
    permission: 'audit:read',
    group: 'ADMINISTRACIÓN',
  },
  { to: '/herramientas', label: 'Escáner y validadores', icon: 'search', group: 'ADMINISTRACIÓN' },
  {
    to: '/seguridad',
    label: 'Seguridad (2FA)',
    icon: 'shield',
    allowPending: true,
    group: 'ADMINISTRACIÓN',
  },
  { to: '/acerca', label: 'Acerca de', icon: 'info', allowPending: true, group: 'ADMINISTRACIÓN' },
];
export function Layout() {
  const me = useMe();

  const { logout } = useSessionActions();
  const location = useLocation();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [offline, setOffline] = useState(!navigator.onLine);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  if (me.isLoading) return <p style={{ padding: 24 }}>Cargando su espacio de trabajo…</p>;
  if (!me.data) return <p className="alert">No se pudo cargar su sesión.</p>;
  const data = me.data;
  const items = NAV.filter(
    (i) =>
      (data.mfaPending ? i.allowPending : true) &&
      (!i.permission || can(data, i.permission)) &&
      (!i.anyPermission || i.anyPermission.some((p) => can(data, p))),
  );
  const initials = data.user.fullName
    .split(' ')
    .filter((s) => !s.includes('.'))
    .slice(0, 2)
    .map((s) => s[0])
    .join('');
  return (
    <div
      className="shell"
      style={
        data.activeClinic.brandColors.primary
          ? { ['--accent' as string]: data.activeClinic.brandColors.primary }
          : undefined
      }
    >
      <a className="skip-link" href="#contenido">
        Saltar al contenido
      </a>
      <nav className="side" aria-label="Menú principal">
        <Link className="clinic-brand" to="/">
          <span className="brand-symbol">
            <Icon name="tooth" size={27} />
          </span>
          <span>
            <strong>{data.activeClinic.name.split(' — ')[0]}</strong>
            <small>GESTIÓN ODONTOLÓGICA</small>
          </span>
        </Link>
        <div className="sidebar-links">
          {items.map((i, index) => (
            <div key={i.to}>
              {index === 0 || items[index - 1]?.group !== i.group ? (
                <p className="nav-group">{i.group}</p>
              ) : null}
              <NavLink to={i.to} end={i.to === '/'}>
                <Icon name={i.icon} />
                <span>{i.label}</span>
                {i.to === '/asistente' && <span className="nav-tag">Beta</span>}
              </NavLink>
            </div>
          ))}
        </div>
        <div className="sidebar-foot">
          <Icon name="shield" size={17} />
          <span>
            Espacio seguro de la clínica<small>Demo · entorno local</small>
          </span>
        </div>
      </nav>
      <div className="workspace">
        <header className="top">
          <div className="breadcrumb">
            Mi espacio <span>/</span>
            <strong>
              {NAV.find((i) => i.to === location.pathname)?.label ?? 'Ficha del paciente'}
            </strong>
          </div>
          <form
            className="global-search"
            onSubmit={(e) => {
              e.preventDefault();
              navigate(`/pacientes?q=${encodeURIComponent(search)}`);
            }}
          >
            <Icon name="search" size={18} />
            <input
              aria-label="Buscar paciente global"
              placeholder="Buscar un paciente…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </form>
          <div className="top-actions">
            {data.branches.sites.length > 0 && (
              <label className="site-picker">
                <Icon name="settings" size={17} />
                <select
                  aria-label="Sucursal activa"
                  value={data.branches.scope}
                  onChange={(e) => {
                    chooseSite(e.target.value);
                    window.location.reload();
                  }}
                >
                  {data.branches.all && <option value="all">Todas las sucursales</option>}
                  {data.branches.sites.map((site) => (
                    <option key={site.id} value={site.id}>
                      {site.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {can(data, 'schedule:read') && (
              <Link
                className="icon-button"
                to="/asistente"
                aria-label="Avisos y controles pendientes"
              >
                <Icon name="bell" />
              </Link>
            )}
            <span className="top-divider" />
            <span className="avatar">{initials}</span>
            <div className="user-label">
              <strong>{data.user.fullName}</strong>
              <small>{ROLE_LABELS[data.role]}</small>
            </div>
            <button className="icon-button" aria-label="Salir" title="Salir" onClick={logout}>
              <Icon name="logout" size={18} />
            </button>
          </div>
        </header>
        <main className="content" id="contenido">
          {data.branches.sites.some(
            (s) =>
              s.id === data.branches.scope &&
              s.timezone !== Intl.DateTimeFormat().resolvedOptions().timeZone,
          ) && (
            <p className="muted small">
              Los horarios corresponden a{' '}
              {data.branches.sites.find((s) => s.id === data.branches.scope)?.timezone}. Tu
              dispositivo usa {Intl.DateTimeFormat().resolvedOptions().timeZone}.
            </p>
          )}
          {offline && (
            <p role="status" className="note warning">
              Sin conexión. Trabaja en la <Link to="/consulta-rapida">consulta rápida local</Link>{' '}
              para sincronizar al volver.
            </p>
          )}
          {data.mfaPending && (
            <p className="alert">
              Active la verificación en dos pasos. <Link to="/seguridad">Activar</Link>
            </p>
          )}
          <Suspense fallback={<p className="card">Cargando módulo…</p>}>
            <Outlet />
          </Suspense>
        </main>
        <footer className="workspace-footer">
          <span>{data.activeClinic.name}</span>
          <span>Diseñado para cuidar cada detalle.</span>
        </footer>
      </div>
    </div>
  );
}
