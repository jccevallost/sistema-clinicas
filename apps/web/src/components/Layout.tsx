import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import { ROLE_LABELS } from '@dental/domain';
import { Button, Skeleton } from '@dental/ui';
import { chooseSite } from '../api';
import { useMe, useSessionActions } from '../session';
import { useConnection, useVaultStatus } from '../quick/status';
import { Icon } from './Icon';
import { GlobalSearch } from './GlobalSearch';
import { Modal } from './PracticeUI';
import { currentItem, navigation, prioritize, quickAllowed, shortcuts } from './navigation';
import './workspace.css';

const QuickConsult = lazy(() =>
  import('../pages/QuickConsult').then((module) => ({ default: module.QuickConsult })),
);

function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');
  function toggle() {
    const value = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = value;
    try {
      localStorage.setItem('dental.theme', value);
    } catch {
      /* preference is optional */
    }
    setDark(!dark);
  }
  return { dark, toggle };
}

export function Layout() {
  const me = useMe();
  const { logout } = useSessionActions();
  const location = useLocation();
  const online = useConnection();
  const { vaults, missing } = useVaultStatus();
  const { dark, toggle } = useTheme();
  const [nextSite, setNextSite] = useState<string | null>(null);
  const intentionalReload = useRef(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const [search, setSearch] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [mini, setMini] = useState(() => localStorage.getItem('dental.sidebar') === 'mini');
  const isQuick = location.pathname === '/consulta-rapida';
  const [visitedQuick, markQuick] = useState(isQuick);
  useEffect(() => {
    if (isQuick) markQuick(true);
    drawer.current?.close();
    setSearch(false);
  }, [location.key, isQuick]);
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        drawer.current?.close();
        setSearch((open) => !open);
      }
    };
    if (me.data && !me.data.mfaPending) window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, [me.data]);
  const data = me.data;
  const ownerKey = data ? data.activeClinic.id + '/' + data.membershipId : undefined;
  const pending = vaults
    .filter((row) => ownerKey && (row.id === ownerKey || row.id.startsWith(ownerKey + '/')))
    .reduce((total, row) => total + row.queued, 0);
  const hasPending = pending > 0 || missing;
  useEffect(() => {
    if (!hasPending) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (!intentionalReload.current) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasPending]);

  if (me.isLoading)
    return (
      <div className="content">
        <Skeleton rows={4} label="Cargando su espacio de trabajo" />
      </div>
    );
  if (!data) return <p className="alert">No se pudo cargar su sesión.</p>;
  function switchSite(id: string) {
    intentionalReload.current = true;
    chooseSite(id);
    window.location.reload();
  }
  const menu = navigation(data);
  const items = menu.flatMap((group) => group.items);
  const active = currentItem(location.pathname, location.search, items);
  const navItems = shortcuts(data, items);
  const initials = data.user.fullName
    .split(' ')
    .filter((word) => !word.includes('.'))
    .slice(0, 2)
    .map((word) => word[0])
    .join('');
  const site = data.branches.sites.find((site) => site.id === data.branches.scope);
  const localPending =
    ownerKey && vaults.some((row) => row.queued && row.id === ownerKey + '/' + data.branches.scope);
  const otherSites = data.branches.sites.flatMap((branch) => {
    const count = vaults.find((vault) => vault.id === ownerKey + '/' + branch.id)?.queued ?? 0;
    return branch.id !== data.branches.scope && count ? [{ ...branch, count }] : [];
  });
  const allowQuick = !data.mfaPending && quickAllowed(data);
  const status = missing
    ? 'Revisar el espacio local'
    : [
        !online ? 'Sin conexión' : '',
        pending
          ? pending + ' ' + (pending === 1 ? 'consulta por enviar' : 'consultas por enviar')
          : online
            ? 'Todo sincronizado'
            : '',
      ]
        .filter(Boolean)
        .join(' · ');
  const mobileSearchTitle = 'Buscar en la clínica';
  const clinicName = data.activeClinic.name.split(' — ')[0];
  const fallback = <Skeleton rows={4} label="Cargando módulo" />;
  const brand = (
    <Link className="clinic-brand" to="/">
      <span className="brand-symbol">
        <Icon name="tooth" size={24} />
      </span>
      <strong>{clinicName}</strong>
    </Link>
  );
  const menuLinks = (
    <div className="sidebar-links">
      {prioritize(data, menu, navItems).map((group) => (
        <div className="sidebar-group" key={group.name}>
          {group.name && <p className="nav-group">{group.name}</p>}
          {group.items.map((item) => (
            <Link
              to={item.to}
              key={item.to}
              title={item.label}
              aria-label={item.label}
              aria-current={active?.to === item.to ? 'page' : undefined}
            >
              <Icon name={item.icon} />
              <span>{item.label}</span>
            </Link>
          ))}
        </div>
      ))}
    </div>
  );

  return (
    <div
      className={'shell dental-shell' + (mini ? ' shell-mini' : '')}
      style={
        data.activeClinic.brandColors.primary
          ? { ['--clinic-accent' as string]: data.activeClinic.brandColors.primary }
          : undefined
      }
    >
      <a className="skip-link" href="#contenido">
        Saltar al contenido
      </a>
      <nav className="side desktop-side" aria-label="Menú principal">
        {brand}
        {menuLinks}
        <button
          className="sidebar-toggle icon-button"
          type="button"
          onClick={() => {
            localStorage.setItem('dental.sidebar', mini ? 'full' : 'mini');
            setMini(!mini);
          }}
          aria-label={mini ? 'Expandir menú' : 'Contraer menú'}
          title={mini ? 'Expandir menú' : 'Contraer menú'}
        >
          <Icon name="panel" />
        </button>
      </nav>
      <dialog
        ref={drawer}
        className="mobile-drawer"
        aria-label="Menú de navegación"
        onClick={(event) => {
          if (event.target === event.currentTarget) drawer.current?.close();
        }}
      >
        <div className="drawer-body">
          <div className="drawer-header">
            {brand}
            <button
              className="icon-button"
              type="button"
              aria-label="Cerrar menú"
              onClick={() => drawer.current?.close()}
            >
              <Icon name="close" />
            </button>
          </div>
          <nav
            className="side"
            aria-label="Menú principal"
            onClick={(event) => {
              if ((event.target as Element).closest('a')) drawer.current?.close();
            }}
          >
            {menuLinks}
          </nav>
          <div className="drawer-footer">
            <button
              className="icon-button"
              type="button"
              aria-label={dark ? 'Modo claro' : 'Modo oscuro'}
              onClick={toggle}
            >
              <Icon name={dark ? 'sun' : 'moon'} />
            </button>
            <button
              className="icon-button"
              type="button"
              aria-label="Salir"
              onClick={() => {
                drawer.current?.close();
                if (hasPending) setConfirmLogout(true);
                else logout();
              }}
            >
              <Icon name="logout" />
            </button>
          </div>
        </div>
      </dialog>
      <div className="workspace">
        <header className="top">
          <button
            type="button"
            className="icon-button mobile-menu-button"
            aria-label="Abrir menú"
            aria-haspopup="dialog"
            onClick={() => drawer.current?.showModal()}
          >
            <Icon name="menu" />
          </button>
          <nav aria-label="Ruta de navegación" className="breadcrumb">
            <Link to="/">Inicio</Link>
            {location.pathname !== '/' && (
              <>
                <Icon name="chevron" size={13} />
                {location.pathname.startsWith('/pacientes/') ? (
                  <>
                    <Link to="/pacientes">Pacientes</Link>
                    <Icon name="chevron" size={13} />
                    <strong>Ficha del paciente</strong>
                  </>
                ) : (
                  <strong>{active?.label ?? 'Página no encontrada'}</strong>
                )}
              </>
            )}
          </nav>
          <div className="top-actions">
            {!data.mfaPending && (
              <button
                type="button"
                className="icon-button search-trigger"
                onClick={() => setSearch(true)}
                aria-label={mobileSearchTitle}
              >
                <Icon name="search" size={18} />
                <span>Buscar</span>
                <kbd>Ctrl/⌘ K</kbd>
              </button>
            )}
            {data.branches.sites.length > 0 && (
              <label className="site-picker">
                <Icon name="building" size={16} />
                <select
                  aria-label="Sucursal activa"
                  value={data.branches.scope}
                  onChange={(event) =>
                    hasPending ? setNextSite(event.target.value) : switchSite(event.target.value)
                  }
                >
                  {data.branches.all && <option value="all">Todas las sucursales</option>}
                  {data.branches.sites.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {allowQuick && (
              <Link
                className={'sync-indicator ' + (!online || hasPending ? 'sync-attention' : '')}
                to="/consulta-rapida#pendientes"
                title={status}
              >
                <Icon name={online ? 'sync' : 'offline'} size={17} />
                <span>{status}</span>
              </Link>
            )}
            <button
              type="button"
              className="icon-button desktop-action"
              aria-label={dark ? 'Modo claro' : 'Modo oscuro'}
              onClick={toggle}
            >
              <Icon name={dark ? 'sun' : 'moon'} size={17} />
            </button>
            <span className="avatar" aria-label={data.user.fullName}>
              {initials}
            </span>
            <div className="user-label">
              <strong>{data.user.fullName}</strong>
              <small>{ROLE_LABELS[data.role]}</small>
            </div>
            <button
              type="button"
              className="icon-button desktop-action"
              aria-label="Salir"
              title="Salir"
              onClick={() => (hasPending ? setConfirmLogout(true) : logout())}
            >
              <Icon name="logout" size={18} />
            </button>
          </div>
        </header>
        <main className="content" id="contenido">
          {site && site.timezone !== Intl.DateTimeFormat().resolvedOptions().timeZone && (
            <p className="muted small">
              Los horarios corresponden a {site.timezone}. Tu dispositivo usa{' '}
              {Intl.DateTimeFormat().resolvedOptions().timeZone}.
            </p>
          )}
          {data.mfaPending && (
            <p className="alert">
              Active la verificación en dos pasos. <Link to="/seguridad">Activar</Link>
            </p>
          )}
          {allowQuick && isQuick && !!otherSites.length && (
            <section
              className="card offline-sites"
              aria-label="Consultas pendientes en otras sucursales"
            >
              <strong>Pendientes en otras sucursales</strong>
              <div className="row">
                {otherSites.map((branch) => (
                  <Button
                    key={branch.id}
                    variant="secondary"
                    onClick={() => setNextSite(branch.id)}
                  >
                    {branch.name} · {branch.count}
                  </Button>
                ))}
              </div>
            </section>
          )}
          {allowQuick && (isQuick || visitedQuick || localPending) && (
            <div className="quick-host" hidden={!isQuick}>
              <Suspense fallback={fallback}>
                <QuickConsult />
              </Suspense>
            </div>
          )}
          {(!isQuick || !allowQuick) && (
            <Suspense fallback={fallback}>
              {isQuick ? (
                <p className="alert">La consulta rápida no está disponible con esta cuenta.</p>
              ) : (
                <div className="page-enter" key={location.pathname}>
                  <Outlet />
                </div>
              )}
            </Suspense>
          )}
        </main>
        <footer className="workspace-footer">
          <span>{data.activeClinic.name}</span>
        </footer>
      </div>
      {!data.mfaPending && (
        <nav className="bottom-nav" aria-label="Accesos rápidos">
          {navItems.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              aria-current={item.to === active?.to ? 'page' : undefined}
            >
              <Icon name={item.icon} size={19} />
              {item.label}
            </Link>
          ))}
        </nav>
      )}
      {search && <GlobalSearch me={data} items={items} onClose={() => setSearch(false)} />}
      {nextSite && (
        <Modal
          title="Cambiar de sucursal con consultas pendientes"
          onClose={() => setNextSite(null)}
        >
          <p>
            Las consultas pendientes siguen en el espacio local de la sucursal donde las guardaste.
          </p>
          <div className="row">
            <Button variant="secondary" onClick={() => setNextSite(null)}>
              Quedarme en esta sucursal
            </Button>
            <Button onClick={() => switchSite(nextSite)}>Cambiar de sucursal</Button>
          </div>
        </Modal>
      )}
      {confirmLogout && (
        <Modal title="Hay consultas pendientes" onClose={() => setConfirmLogout(false)}>
          <p>
            Las consultas siguen cifradas en este navegador. Podrás enviarlas cuando vuelvas a
            iniciar sesión y desbloquees el espacio. Borrar los datos del sitio antes de sincronizar
            las elimina.
          </p>
          <div className="row">
            <Button variant="secondary" onClick={() => setConfirmLogout(false)}>
              Seguir en el panel
            </Button>
            <Button variant="danger" onClick={logout}>
              Cerrar sesión
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
