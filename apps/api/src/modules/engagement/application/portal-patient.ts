import { createHmac } from 'node:crypto';
import { CreatePatientDto } from '@dental/shared';
import { AppError } from '../../../common/http/app-error';
import type { AuditService } from '../../../common/audit/audit.service';
import type { Tx } from '../../../common/database/prisma.service';
import { encryptField } from '../../../common/security/tokens';
import { readBooking } from '../booking';

export async function identifyForBooking(
  tx: Tx,
  audit: AuditService,
  context: { clinicId: string; secret: string; fieldKey: string },
  input: { phone: string; patient?: unknown; invitation?: string; whatsappOptIn?: boolean },
) {
  const { clinicId, secret, fieldKey } = context;
  if (input.invitation) {
    const id = readBooking(secret, input.invitation, clinicId, 'invitation');
    const matches = await tx.patient.findFirst({
      where: { id, phoneE164: input.phone, deletedAt: null, status: 'ACTIVE' },
      select: { id: true },
    });
    if (!matches)
      throw new AppError(
        403,
        'PHONE_VERIFICATION',
        'Verifique el celular asociado a la invitación con recepción.',
      );
    return id;
  }
  const person = CreatePatientDto.parse(input.patient);
  if (person.phone !== input.phone)
    throw new AppError(403, 'PHONE_VERIFICATION', 'Verifique el celular de esta reserva.');
  const existing = await tx.patient.findFirst({
    where: { idType: person.idType, idNumber: person.idNumber },
  });
  if (
    existing &&
    !existing.deletedAt &&
    ['ACTIVE', 'PENDING_VERIFICATION'].includes(existing.status) &&
    existing.phoneE164 === input.phone
  )
    return existing.id;
  const provisionalId = createHmac('sha256', fieldKey)
    .update(JSON.stringify([clinicId, person.idType, person.idNumber, input.phone]))
    .digest('hex');
  const identity = existing
    ? { idType: 'PROVISIONAL' as const, idNumber: provisionalId }
    : { idType: person.idType, idNumber: person.idNumber };
  const pending = await tx.patient.findFirst({
    where: { ...identity, deletedAt: null, status: 'PENDING_VERIFICATION' },
    select: { id: true },
  });
  if (pending) return pending.id;
  const patient = await tx.patient.create({
    data: {
      clinicId,
      ...identity,
      status: 'PENDING_VERIFICATION',
      firstName: person.firstName,
      lastName: person.lastName,
      phoneE164: input.phone,
      whatsappOptIn: !!input.whatsappOptIn,
      tags: [],
      referralSource: 'Agenda online',
    },
    select: { id: true },
  });
  if (existing)
    await tx.engagementEntry.create({
      data: {
        clinicId,
        kind: 'INTAKE_IDENTITY',
        key: patient.id,
        data: {
          submitted: encryptField(
            JSON.stringify({ idType: person.idType, idNumber: person.idNumber }),
            fieldKey,
          ),
        },
      },
    });
  await tx.dataConsent.create({
    data: {
      clinicId,
      patientId: patient.id,
      kind: 'DATA',
      granted: true,
      scope: { source: 'booking', purpose: 'gestionar cita' },
    },
  });
  if (input.whatsappOptIn)
    await tx.dataConsent.create({
      data: {
        clinicId,
        patientId: patient.id,
        kind: 'WHATSAPP',
        granted: true,
        scope: { source: 'booking', purpose: 'recordatorios de citas' },
      },
    });
  await audit.record(tx, {
    action: 'CREATE',
    entity: 'patient',
    entityId: patient.id,
    patientId: patient.id,
    override: { clinicId },
    diff: { source: 'booking', verification: 'pending' },
  });
  return patient.id;
}
