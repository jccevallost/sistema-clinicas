import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import type { Tx } from '../database/prisma.service';
import { tenantStorage } from '../tenancy/tenant-context';

export type AuditEntry = {
  action: Prisma.AuditLogCreateInput['action'];
  entity: string;
  entityId?: string | null;
  patientId?: string | null;
  diff?: Record<string, unknown> | null;
  /** Para eventos sin contexto de clínica (login fallido) o antes de tenerlo (login). */
  override?: {
    clinicId?: string | null;
    userId?: string | null;
    membershipId?: string | null;
    role?: Prisma.AuditLogCreateInput['actorRole'];
    ip?: string;
    userAgent?: string;
    requestId?: string;
  };
};

const SECRET_KEYS = /pass|secret|token|totp|hash/i;
/** Nunca se audita el valor de un secreto, solo que cambió. */
export function redact(
  diff: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!diff) return null;
  return Object.fromEntries(
    Object.entries(diff).map(([k, v]) => [k, SECRET_KEYS.test(k) ? '[redactado]' : v]),
  );
}

/**
 * Auditoría inmutable (§5). Se escribe en la MISMA transacción que la operación: si la auditoría
 * falla, la operación se revierte. La fecha y el hash encadenado los pone la base (trigger).
 */
@Injectable()
export class AuditService {
  async record(tx: Tx, e: AuditEntry) {
    const ctx = tenantStorage.getStore();
    const o = e.override ?? {};
    // createMany: INSERT sin RETURNING (las filas sin clínica no pasan la política de lectura).
    await tx.auditLog.createMany({
      data: [
        {
          clinicId: o.clinicId !== undefined ? o.clinicId : (ctx?.clinicId ?? null),
          actorUserId: o.userId !== undefined ? o.userId : (ctx?.userId ?? null),
          actorMembershipId:
            o.membershipId !== undefined ? o.membershipId : (ctx?.membershipId ?? null),
          actorRole: o.role ?? ctx?.role ?? null,
          action: e.action,
          entity: e.entity,
          entityId: e.entityId ?? null,
          patientId: e.patientId ?? null,
          diff: (redact(e.diff) ?? undefined) as object | undefined,
          ip: o.ip ?? ctx?.ip ?? null,
          userAgent: o.userAgent ?? ctx?.userAgent ?? null,
          requestId: o.requestId ?? ctx?.requestId ?? null,
        },
      ],
    });
  }
}
