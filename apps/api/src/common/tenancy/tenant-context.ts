import { AsyncLocalStorage } from 'node:async_hooks';
import type { PermissionOverride, Role } from '@dental/domain';

/**
 * Contexto de la petición autenticada. Lo arma el guard de autenticación a partir del JWT y de la
 * membresía VIGENTE leída de la base (rol, permisos y estado no se confían al token).
 */
export type TenantContext = {
  branches?: {
    sites: { id: string; name: string; timezone: string }[];
    all: boolean;
    scope: string;
  };
  clinicId: string;
  userId: string;
  membershipId: string;
  role: Role;
  permissionsOverride: PermissionOverride | null;
  mfaPending: boolean;
  /** Familia del refresh token (sesión). */
  sessionId: string;
  requestId: string;
  ip?: string;
  userAgent?: string;
};

export const tenantStorage = new AsyncLocalStorage<TenantContext>();

export function currentTenant(): TenantContext {
  const ctx = tenantStorage.getStore();
  if (!ctx)
    throw new Error(
      'No hay contexto de clínica: esta operación requiere una petición autenticada.',
    );
  return ctx;
}
