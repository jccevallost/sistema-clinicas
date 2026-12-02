import type { Permission } from '@dental/domain';
import { can, type Me } from '../session';
import type { IconName } from './Icon';

type Item = {
  to: string;
  label: string;
  icon: IconName;
  permission?: Permission;
  kind?: 'quick' | 'inbox';
  allowPending?: boolean;
};
export const groups: { name: string; items: Item[] }[] = [
  { name: '', items: [{ to: '/', label: 'Mi día', icon: 'grid' }] },
  {
    name: 'Inteligencia',
    items: [
      { to: '/reportes-ia', label: 'Reportes IA', icon: 'spark', permission: 'reports:financial' },
    ],
  },
  {
    name: 'Atención',
    items: [
      { to: '/agenda', label: 'Agenda', icon: 'calendar', permission: 'schedule:read' },
      {
        to: '/pacientes',
        label: 'Pacientes',
        icon: 'users',
        permission: 'patient:read_demographics',
      },
      { to: '/consulta-rapida', label: 'Consulta rápida', icon: 'tooth', kind: 'quick' },
      {
        to: '/simulador-sonrisa',
        label: 'Simulador de sonrisa',
        icon: 'spark',
        permission: 'patient:read_clinical',
      },
      {
        to: '/interconsultas',
        label: 'Interconsultas',
        icon: 'referral',
        permission: 'patient:read_clinical',
      },
    ],
  },
  {
    name: 'Mensajería',
    items: [
      { to: '/contacto?view=inbox', label: 'Bandeja', icon: 'inbox', kind: 'inbox' },
      { to: '/asistente', label: 'Recordatorios', icon: 'bell', permission: 'schedule:read' },
      { to: '/contacto', label: 'Disponibilidad', icon: 'clock', permission: 'schedule:read' },
      {
        to: '/marketing',
        label: 'Marketing y campañas',
        icon: 'megaphone',
        permission: 'reports:financial',
      },
      { to: '/contacto?view=follow', label: 'Reactivación', icon: 'history', kind: 'inbox' },
    ],
  },
  {
    name: 'Finanzas',
    items: [
      { to: '/presupuestos', label: 'Presupuestos', icon: 'file', permission: 'quote:write' },
      { to: '/cobros', label: 'Cobros', icon: 'card', permission: 'billing:collect' },
      {
        to: '/operaciones?view=invoice',
        label: 'Comprobantes',
        icon: 'receipt',
        permission: 'billing:collect',
      },
      {
        to: '/operaciones?view=report',
        label: 'Reportes',
        icon: 'chart',
        permission: 'reports:financial',
      },
    ],
  },
  {
    name: 'Equipo',
    items: [
      { to: '/personal', label: 'Personal', icon: 'briefcase', permission: 'config:users' },
      {
        to: '/personal?view=leave',
        label: 'Vacaciones',
        icon: 'beach',
        permission: 'config:users',
      },
      { to: '/nomina', label: 'Nómina', icon: 'wallet', permission: 'reports:financial' },
    ],
  },
  {
    name: 'Inventario y esterilización',
    items: [
      {
        to: '/operaciones?view=inventory',
        label: 'Inventario',
        icon: 'archive',
        permission: 'traceability:write',
      },
      {
        to: '/trazabilidad',
        label: 'Trazabilidad',
        icon: 'layers',
        permission: 'traceability:write',
      },
      {
        to: '/herramientas',
        label: 'Escáner y validadores',
        icon: 'scanner',
        permission: 'traceability:write',
      },
    ],
  },
  {
    name: 'Configuración',
    items: [
      {
        to: '/clinica',
        label: 'Clínica y sucursales',
        icon: 'building',
        permission: 'config:clinic',
      },
      { to: '/equipo', label: 'Usuarios y roles', icon: 'id', permission: 'config:users' },
      { to: '/contacto?view=channels', label: 'Flujos de mensajería', icon: 'chat', kind: 'inbox' },
      {
        to: '/configuracion/integraciones',
        label: 'Integraciones',
        icon: 'plug',
        permission: 'config:clinic',
      },
      { to: '/auditoria', label: 'Auditoría', icon: 'shield', permission: 'audit:read' },
      { to: '/seguridad', label: 'Seguridad', icon: 'lock', allowPending: true },
      { to: '/acerca', label: 'Acerca de', icon: 'info', allowPending: true },
    ],
  },
];

export const quickAllowed = (me: Me) =>
  can(me, 'patient:read_demographics') &&
  (['patient:write', 'clinical:write', 'quote:write', 'schedule:write'] as const).some((p) =>
    can(me, p),
  );

export function navigation(me: Me) {
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (me.mfaPending) return item.allowPending;
        if (item.kind === 'quick') return quickAllowed(me);
        if (item.kind === 'inbox')
          return (['schedule:read', 'patient:read_demographics'] as const).every((p) =>
            ['ALL', 'SITE'].includes(me.grants[p] ?? ''),
          );
        return !item.permission || can(me, item.permission);
      }),
    }))
    .filter((group) => group.items.length);
}

export function shortcuts(me: Me, items: Item[]) {
  const preferred =
    me.role === 'RECEPTION'
      ? ['/agenda', '/pacientes', '/contacto?view=inbox', '/cobros']
      : me.role === 'DENTIST' || me.role === 'SPECIALIST'
        ? ['/agenda', '/consulta-rapida', '/pacientes', '/interconsultas']
        : ['/', '/agenda', '/pacientes', '/consulta-rapida', '/cobros', '/operaciones?view=report'];
  const ordered = preferred.flatMap((to) => items.filter((item) => item.to === to));
  return [...new Set([...ordered, ...items])].slice(0, 4);
}
export function prioritize(me: Me, menu: ReturnType<typeof navigation>, preferred: Item[]) {
  if (me.mfaPending || !['RECEPTION', 'DENTIST', 'SPECIALIST'].includes(me.role)) return menu;
  const first = preferred.filter((item) => item.to !== '/');
  return [
    { name: '', items: [...menu[0]!.items, ...first] },
    ...menu
      .slice(1)
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => !first.includes(item)),
      }))
      .filter((group) => group.items.length),
  ];
}

export function currentItem(path: string, search: string, items: Item[]) {
  const view = new URLSearchParams(search).get('view');
  const candidate = items.find((item) => item.to === path + (view ? '?view=' + view : ''));
  if (candidate) return candidate;
  // Sin ?view= la página abre Analítica, así que se marca Reportes antes que cualquier otra pestaña.
  if (path === '/operaciones')
    return (
      items.find((item) => item.to === '/operaciones?view=report') ??
      items.find((item) => item.to.startsWith('/operaciones?'))
    );
  if (path.startsWith('/pacientes/')) return items.find((item) => item.to === '/pacientes');
  return items.find((item) => item.to === path);
}
