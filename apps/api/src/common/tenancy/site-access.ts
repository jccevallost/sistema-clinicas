import {
  effectiveGrant,
  type PermissionOverride,
  type Permission,
  type Role,
} from '@dental/domain';
import type { Tx } from '../database/prisma.service';
import { AppError } from '../http/app-error';
export async function siteAccess(
  tx: Tx,
  member: { id: string; role: Role; permissionsOverride: unknown },
  requested?: unknown,
  permission?: Permission,
) {
  const overrides = member.permissionsOverride as PermissionOverride;
  const access = effectiveGrant(member.role, 'site:access', overrides);
  const all =
    access?.scope === 'ALL' &&
    (!permission || effectiveGrant(member.role, permission, overrides)?.scope !== 'SITE');
  const sites = await tx.site.findMany({
    where: {
      status: 'ACTIVE',
      ...(!access ? { id: { in: [] as string[] } } : {}),
      ...(all ? {} : { assignments: { some: { membershipId: member.id } } }),
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, name: true, timezone: true },
  });
  if (
    requested !== undefined &&
    !(requested === 'all' && all) &&
    !sites.some((site) => site.id === requested)
  )
    throw new AppError(
      403,
      'SITE_FORBIDDEN',
      'La sucursal seleccionada no está disponible para su cuenta.',
    );
  const scope =
    typeof requested === 'string' ? requested : (sites[0]?.id ?? (all ? 'all' : 'none'));
  return { sites, all, scope };
}

export function visibleDoctors(scope?: string) {
  if (!scope || scope === 'all') return {};
  if (scope === 'none') return { id: { in: [] as string[] } };
  return { OR: [{ role: 'OWNER' as const }, { assignments: { some: { siteId: scope } } }] };
}
