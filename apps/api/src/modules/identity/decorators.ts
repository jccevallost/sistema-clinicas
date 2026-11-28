import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { ModuleCode, Permission } from '@dental/domain';
import { currentTenant, type TenantContext } from '../../common/tenancy/tenant-context';

export const IS_PUBLIC = 'isPublic';
export const ALLOW_MFA_PENDING = 'allowMfaPending';
export const REQUIRED_PERMISSION = 'requiredPermission';
export const REQUIRED_MODULE = 'requiredModule';

/** Ruta sin autenticación (login, refresh, salud, webhooks firmados). */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Ruta accesible aunque el Dueño todavía no active el 2FA (enrolamiento y /auth/me). */
export const AllowMfaPending = () => SetMetadata(ALLOW_MFA_PENDING, true);
/** Permiso `recurso:acción` de la matriz §6 (con sobrescritura por clínica). */
export const RequirePermission = (p: Permission) => SetMetadata(REQUIRED_PERMISSION, p);
/** Módulo comercial activo requerido (clinic_modules). */
export const RequiresModule = (m: ModuleCode) => SetMetadata(REQUIRED_MODULE, m);

export const Ctx = createParamDecorator((_: unknown, _ctx: ExecutionContext): TenantContext =>
  currentTenant(),
);
