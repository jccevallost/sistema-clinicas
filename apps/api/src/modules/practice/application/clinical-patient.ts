import { effectiveGrant, type Permission } from '@dental/domain';
import type { Tx } from '../../../common/database/prisma.service';
import { currentTenant } from '../../../common/tenancy/tenant-context';
import { AppError } from '../../../common/http/app-error';
export async function clinicalPatient(tx: Tx, patientId: string, permission: Permission) {
  const ctx = currentTenant();
  const restricted = [permission, 'patient:read_demographics'].some(
    (key) =>
      effectiveGrant(ctx.role, key as Permission, ctx.permissionsOverride)?.scope === 'ASSIGNED',
  );
  const assigned =
    !restricted ||
    (await tx.practiceTimeline.findFirst({
      where: {
        patientId,
        memberId: ctx.membershipId,
        kind: { in: ['REFERRAL', 'APPOINTMENT'] },
        deletedAt: null,
      },
      select: { id: true },
    }));
  if (
    !assigned ||
    !(await tx.patient.findFirst({
      where: { id: patientId, deletedAt: null },
      select: { id: true },
    }))
  )
    throw new AppError(404, 'PATIENT_NOT_FOUND', 'Paciente sin acceso en esta clínica.');
}
