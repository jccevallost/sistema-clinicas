import type { Role } from './enums.js';

/**
 * Matriz de permisos del prompt §6. Códigos `recurso:acción`.
 * El alcance indica si el permiso vale para todo, solo lo propio o solo lo asignado:
 *   - OWN: solo su propia agenda / sus comisiones.
 *   - ASSIGNED: solo pacientes con al menos una fase, interconsulta o cita asignada en esa clínica.
 *   - READ: solo lectura (para `schedule:*`).
 * Cada clínica puede sobrescribir con `clinic_memberships.permissions_override`.
 */
export const PERMISSIONS = [
  'site:access',
  'schedule:read',
  'schedule:write',
  'patient:read_demographics',
  'patient:read_clinical',
  'patient:write',
  'clinical:write',
  'quote:write',
  'quote:discount',
  'plan:write',
  'phase:assign',
  'plan:override',
  'checklist:confirm',
  'traceability:write',
  'billing:collect',
  'billing:refund',
  'cash:close',
  'commissions:read',
  'reports:financial',
  'config:clinic',
  'config:users',
  'config:catalog',
  'config:templates',
  'audit:read',
  'export:clinic',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export type Scope = 'ALL' | 'SITE' | 'OWN' | 'ASSIGNED';
export type Grant = { scope: Scope; maxDiscountPct?: number };
type Matrix = Partial<Record<Permission, Grant>>;

const all: Grant = { scope: 'ALL' };
const own: Grant = { scope: 'OWN' };
const assigned: Grant = { scope: 'ASSIGNED' };

/** Límite de descuento por defecto para profesionales (configurable por clínica). */
export const DEFAULT_PROFESSIONAL_DISCOUNT_PCT = 10;

export const ROLE_MATRIX: Record<Role, Matrix> = {
  OWNER: Object.fromEntries(PERMISSIONS.map((p) => [p, all])) as Matrix,
  DENTIST: {
    'site:access': { scope: 'SITE' },
    'schedule:read': own,
    'schedule:write': own,
    'patient:read_demographics': all,
    'patient:read_clinical': all,
    'patient:write': all,
    'clinical:write': all,
    'quote:write': all,
    'quote:discount': { scope: 'ALL', maxDiscountPct: DEFAULT_PROFESSIONAL_DISCOUNT_PCT },
    'plan:write': all,
    'phase:assign': all,
    'checklist:confirm': all,
    'traceability:write': all,
    'commissions:read': own,
  },
  SPECIALIST: {
    'site:access': { scope: 'SITE' },
    'schedule:read': own,
    'schedule:write': own,
    'patient:read_demographics': assigned,
    'patient:read_clinical': assigned,
    'clinical:write': assigned,
    'quote:write': assigned,
    'quote:discount': { scope: 'ASSIGNED', maxDiscountPct: DEFAULT_PROFESSIONAL_DISCOUNT_PCT },
    'plan:write': assigned,
    'phase:assign': assigned,
    'checklist:confirm': all,
    'traceability:write': all,
    'commissions:read': own,
  },
  RECEPTION: {
    'site:access': { scope: 'SITE' },
    'schedule:read': all,
    'schedule:write': all,
    'patient:read_demographics': all,
    'patient:write': all,
    'quote:write': all,
    'billing:collect': all,
    'cash:close': all,
  },
  ASSISTANT: {
    'site:access': { scope: 'SITE' },
    'schedule:read': all,
    'patient:read_demographics': all,
    'checklist:confirm': all,
    'traceability:write': all,
  },
  ACCOUNTANT: {
    'site:access': { scope: 'SITE' },
    'patient:read_demographics': all,
    'billing:collect': all,
    'billing:refund': all,
    'cash:close': all,
    'commissions:read': all,
    'reports:financial': all,
  },
  LAB_EXTERNAL: {},
  PATIENT: {},
};

/** Sobrescritura por clínica: { "grant": {"reports:financial": {"scope":"ALL"}}, "revoke": ["quote:discount"] } */
export type PermissionOverride = { grant?: Matrix; revoke?: Permission[] };

export function effectiveGrant(
  role: Role,
  permission: Permission,
  override?: PermissionOverride | null,
): Grant | null {
  if (override?.revoke?.includes(permission)) return null;
  return override?.grant?.[permission] ?? ROLE_MATRIX[role][permission] ?? null;
}

export function hasPermission(
  role: Role,
  permission: Permission,
  override?: PermissionOverride | null,
): boolean {
  return effectiveGrant(role, permission, override) !== null;
}

/** ¿Puede aplicar este descuento? Sin límite definido = sin tope (Dueño). */
export function canApplyDiscount(
  role: Role,
  pct: number,
  override?: PermissionOverride | null,
): boolean {
  const g = effectiveGrant(role, 'quote:discount', override);
  if (!g) return pct === 0;
  return g.maxDiscountPct === undefined || pct <= g.maxDiscountPct;
}

export const isPermission = (value: string): value is Permission =>
  (PERMISSIONS as readonly string[]).includes(value);
