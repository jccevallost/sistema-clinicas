import { writeRecord } from '../practice/application/write-record';
import { siteInstant, addDays, localDay } from '@dental/shared';
import type { PrismaClient } from '../../generated/prisma/client';
import { AuditService } from '../../common/audit/audit.service';

// Only the fictitious Quito clinic receives examples. No real channel or consent is enabled.
export async function seedContact(db: PrismaClient, clinicId: string) {
  const clinic = await db.clinic.findFirst({ where: { id: clinicId, slug: 'demo-quito' } });
  if (!clinic) return;
  await db.$transaction(async (tx) => {
    const seedKey = { clinicId, kind: 'DEMO', key: 'contact-v1' };
    if (await tx.engagementEntry.findUnique({ where: { clinicId_kind_key: seedKey } })) return;
    const doctor = await tx.clinicMembership.findFirst({
      where: { clinicId, role: 'DENTIST', active: true },
    });
    if (!doctor) return;
    const chair = await tx.chair.findFirst({
      where: {
        clinicId,
        active: true,
        site: { assignments: { some: { membershipId: doctor.id } } },
      },
    });
    if (!chair) return;
    await tx.$executeRaw`SELECT set_config('app.site_scope',${chair.siteId},true)`;
    const hoursKey = { clinicId, kind: 'HOURS', key: doctor.id + ':' + chair.siteId };
    await tx.engagementEntry.upsert({
      where: { clinicId_kind_key: hoursKey },
      update: {},
      create: {
        ...hoursKey,
        data: {
          enabled: true,
          chairId: chair.id,
          start: '08:30',
          end: '17:30',
          days: [1, 2, 3, 4, 5, 6],
          minutes: '30',
        },
      },
    });
    const today = localDay();
    const past = addDays(today, -200);
    const patient = await tx.patient.upsert({
      where: {
        clinicId_idType_idNumber: { clinicId, idType: 'PASAPORTE', idNumber: 'DEMO-SEGUI-01' },
      },
      update: {},
      create: {
        clinicId,
        idType: 'PASAPORTE',
        idNumber: 'DEMO-SEGUI-01',
        firstName: 'Emilia',
        lastName: 'Vega (demo)',
        lastVisitAt: new Date(past + 'T12:00:00Z'),
        tags: ['demo'],
        marketingOptIn: false,
        whatsappOptIn: false,
      },
    });
    const visit = await writeRecord(tx, {
      clinicId,
      kind: 'APPOINTMENT',
      memberId: doctor.id,
      patientId: patient.id,
      data: {
        startsAt: siteInstant(past, '10:00', clinic.timezone),
        minutes: 30,
        reason: 'Profilaxis',
        notes: 'Ejemplo ficticio',
        status: 'COMPLETED',
        chairId: chair.id,
        recallDays: 0,
      },
    });
    await new AuditService().record(tx, {
      action: 'CREATE',
      entity: 'practice.APPOINTMENT',
      entityId: visit.id,
      patientId: patient.id,
      override: { clinicId },
      diff: { source: 'seed-demo' },
    });
    await tx.engagementEntry.create({ data: { ...seedKey, data: { installed: true } } });
  });
}
