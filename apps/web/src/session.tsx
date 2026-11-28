import { createContext, useContext } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Permission, Role } from '@dental/domain';
import { api } from './api';

export type Me = {
  user: { fullName: string; email: string; totpEnabled: boolean };
  activeClinic: { id: string; name: string; brandColors: { primary?: string } };
  role: Role;
  mfaPending: boolean;
  clinics: Array<{ id: string; name: string; role: Role }>;
  permissions: Permission[];
};

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => api<Me>('/auth/me') });

export const SessionActions = createContext<{
  logout: () => void;
  onNewToken: () => Promise<void>;
}>({ logout: () => undefined, onNewToken: async () => undefined });
export const useSessionActions = () => useContext(SessionActions);

export const can = (me: Me | undefined, p: Permission) => !!me?.permissions.includes(p);

export const fmtDate = (iso: string) =>
  new Intl.DateTimeFormat('es-EC', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'America/Guayaquil',
  }).format(new Date(iso));
