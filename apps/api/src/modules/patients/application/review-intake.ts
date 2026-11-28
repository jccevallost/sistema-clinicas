import { CreatePatientDto } from '@dental/shared';
import { z } from 'zod';
import { AppError } from '../../../common/http/app-error';
import type { Tx } from '../../../common/database/prisma.service';
import type { AuditService } from '../../../common/audit/audit.service';
import { currentTenant } from '../../../common/tenancy/tenant-context';
import { lockSchedule } from '../../engagement/booking';
import type { StoragePort } from '../../files/local-storage';
import { clinicalPatient } from '../../practice/application/clinical-patient';
export const ReviewIdentity = z.object({
  idType: z.enum(['CEDULA', 'PASAPORTE', 'RUC']),
  idNumber: z.string().max(20),
  confirmed: z.literal(true),
  linkExisting: z.boolean().default(false),
});
export async function reviewIntake(
  tx: Tx,
  patientId: string,
  input: z.infer<typeof ReviewIdentity>,
  services: { audit: AuditService; storage: StoragePort },
) {
  const ctx = currentTenant();
  await lockSchedule(tx, ctx.clinicId);
  const patient = await tx.patient.findFirst({
    where: { id: patientId, status: 'PENDING_VERIFICATION', deletedAt: null },
  });
  if (!patient)
    throw new AppError(409, 'INTAKE_CLOSED', 'La ficha ya se revisó o no está disponible.');
  const identity = CreatePatientDto.parse({
    firstName: patient.firstName,
    lastName: patient.lastName,
    idType: input.idType,
    idNumber: input.idNumber,
  });
  const match = await tx.patient.findFirst({
    where: { id: { not: patientId }, idType: identity.idType, idNumber: identity.idNumber },
  });
  if (match) {
    if (!match.deletedAt) await clinicalPatient(tx, match.id, 'patient:write');
    if (!input.linkExisting || match.status !== 'ACTIVE' || match.deletedAt)
      throw new AppError(
        409,
        'REVIEW_MATCH',
        'Revise la ficha existente y confirme expresamente la vinculación.',
      );
    const work = await tx.practiceRecord.count({
      where: { patientId, kind: { not: 'APPOINTMENT' } },
    });
    if (work)
      throw new AppError(
        409,
        'REVIEW_CLINICAL',
        'Esta ficha contiene actividad clínica que requiere conciliación profesional.',
      );
    await tx.practiceRecord.updateMany({
      where: { patientId, kind: 'APPOINTMENT' },
      data: { patientId: match.id, version: { increment: 1 } },
    });
    await services.storage.transferPortalFiles(tx, patientId, match.id);
    await tx.patient.update({
      where: { id: patientId },
      data: {
        status: 'ARCHIVED',
        deletedAt: new Date(),
        updatedBy: ctx.userId,
        ...(patient.idType === 'PROVISIONAL' ? { idNumber: patient.id } : {}),
      },
    });
  } else
    await tx.patient.update({
      where: { id: patientId },
      data: {
        idType: identity.idType,
        idNumber: identity.idNumber,
        status: 'ACTIVE',
        updatedBy: ctx.userId,
      },
    });
  await services.audit.record(tx, {
    action: 'UPDATE',
    entity: 'patient.identity_review',
    entityId: patientId,
    patientId,
    diff: { verified: true, linkedId: match?.id ?? null },
  });
  return { patientId: match?.id ?? patientId };
}
