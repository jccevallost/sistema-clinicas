import type { CreatePatientDto } from '@dental/shared';
import type { Tx } from '../../common/database/prisma.service';
import type { AuditService } from '../../common/audit/audit.service';
import type { OutboxService } from '../../common/outbox/outbox.service';
import { AppError } from '../../common/http/app-error';
import { currentTenant } from '../../common/tenancy/tenant-context';

export const demographics = {
  id: true,
  idType: true,
  idNumber: true,
  firstName: true,
  lastName: true,
  birthDate: true,
  sex: true,
  phoneE164: true,
  email: true,
  whatsappOptIn: true,
  marketingOptIn: true,
  status: true,
  lastVisitAt: true,
  address: true,
  guardian: true,
  emergencyContact: true,
  occupation: true,
  insurance: true,
  referralSource: true,
} as const;

export async function createPatient(
  tx: Tx,
  dto: CreatePatientDto,
  audit: AuditService,
  outbox: OutboxService,
) {
  const ctx = currentTenant();
  const dup = await tx.patient.findFirst({
    where: { idType: dto.idType, idNumber: dto.idNumber, deletedAt: null },
    select: { id: true },
  });
  if (dup)
    throw new AppError(
      409,
      'DUPLICATE_PATIENT',
      'Ya existe un paciente con esa identificación.',
      undefined,
      { patientId: dup.id },
    );
  // Duplicado probable por nombre + teléfono: se advierte, no se bloquea (§8.1.2).
  const similar = dto.phone
    ? await tx.patient.count({
        where: {
          phoneE164: dto.phone,
          lastName: { equals: dto.lastName, mode: 'insensitive' },
          deletedAt: null,
        },
      })
    : 0;
  const p = await tx.patient.create({
    data: {
      clinicId: ctx.clinicId,
      idType: dto.idType,
      idNumber: dto.idNumber,
      firstName: dto.firstName,
      lastName: dto.lastName,
      birthDate: dto.birthDate ? new Date(dto.birthDate) : undefined,
      sex: dto.sex,
      phoneE164: dto.phone,
      email: dto.email,
      whatsappOptIn: dto.whatsappOptIn,
      marketingOptIn: dto.marketingOptIn,
      address: dto.address,
      occupation: dto.occupation,
      emergencyContact: dto.emergencyContact,
      guardian: dto.guardian,
      insurance: dto.insurance,
      referralSource: dto.referralSource,
      createdBy: ctx.userId,
    },
    select: demographics,
  });
  // LOPDP: los opt-in quedan como consentimientos registrados (WhatsApp y marketing por separado).
  const consents = [
    ['DATA', dto.dataOptIn],
    ['WHATSAPP', dto.whatsappOptIn],
    ['MARKETING', dto.marketingOptIn],
  ] as const;
  for (const [kind, granted] of consents)
    if (granted)
      await tx.dataConsent.create({
        data: {
          clinicId: ctx.clinicId,
          patientId: p.id,
          kind,
          granted: true,
          scope: { source: 'registro' },
          createdBy: ctx.userId,
        },
      });
  await audit.record(tx, {
    action: 'CREATE',
    entity: 'patient',
    entityId: p.id,
    patientId: p.id,
    diff: {
      idType: dto.idType,
      whatsappOptIn: dto.whatsappOptIn,
      marketingOptIn: dto.marketingOptIn,
    },
  });
  await outbox.publish(tx, 'patient.created', { patientId: p.id });
  return { ...p, warnings: similar ? ['POSSIBLE_DUPLICATE'] : [] };
}
