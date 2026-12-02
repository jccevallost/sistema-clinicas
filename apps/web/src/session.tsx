import { createContext, useContext } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Permission, Role, Scope } from '@dental/domain';
import { api } from './api';

export type Me = {
  user: { fullName: string; email: string; totpEnabled: boolean };
  activeClinic: { id: string; name: string; brandColors: { primary?: string } };
  role: Role;
  membershipId: string;
  grants: Partial<Record<Permission, Scope>>;
  mfaPending: boolean;
  branches: {
    all: boolean;
    scope: string;
    sites: { id: string; name: string; timezone: string }[];
  };
  clinics: Array<{ id: string; name: string; role: Role }>;
  permissions: Permission[];
};

let displayZone = 'America/Guayaquil';
export const useMe = () =>
  useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      const me = await api<Me>('/auth/me');
      displayZone =
        me.branches.sites.find((site) => site.id === me.branches.scope)?.timezone ??
        me.branches.sites[0]?.timezone ??
        'America/Guayaquil';
      return me;
    },
  });

export const SessionActions = createContext<{
  logout: () => void;
  onNewToken: () => Promise<void>;
}>({ logout: () => undefined, onNewToken: async () => undefined });
export const useSessionActions = () => useContext(SessionActions);

export const can = (me: Me | undefined, p: Permission) => !!me?.permissions.includes(p);

/** Día local (AAAA-MM-DD) en la zona de la sucursal, para agrupar por fecha. */
export const localDayOf = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: displayZone }).format(new Date(iso));
// Fechas sin hora (nacimiento): se leen en UTC para que la zona horaria no las corra un día.
export const fmtDay = (day: string) =>
  new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(day));
export const fmtDate = (iso: string, timezone = displayZone) =>
  new Intl.DateTimeFormat('es-EC', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: timezone,
  }).format(new Date(iso));
