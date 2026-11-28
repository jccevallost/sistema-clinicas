import { writeRecord } from '../practice/application/write-record';
import { randomUUID } from 'node:crypto';
import { siteInstant, addDays, localDay } from '@dental/shared';
import type { PrismaClient } from '../../generated/prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { recordTouch, saveSpend } from './marketing';
export async function seedDemoFunnel(db: PrismaClient, clinicId: string) {
  if (!(await db.clinic.count({ where: { slug: 'demo-quito', id: clinicId } }))) return;
  await db.$transaction(async (tx) => {
    const key = { clinicId, kind: 'DEMO', key: 'marketing-and-invoices-v1' };
    if (await tx.engagementEntry.findUnique({ where: { clinicId_kind_key: key } })) return;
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
    const now = localDay(),
      previous = addDays(now.slice(0, 7) + '-01', -1);
    const p = await tx.patient.create({
      data: {
        clinicId,
        idType: 'PASAPORTE',
        idNumber: 'DEMO-ATRIB-01',
        firstName: 'Camila',
        lastName: 'Prado (demo)',
        tags: ['demo'],
        referralSource: 'Campaña ficticia de implantes',
      },
    });
    const audit = new AuditService(),
      override = { clinicId };
    const touch = await recordTouch(
      tx,
      clinicId,
      'demo-funnel-touch',
      {
        utm_source: 'meta',
        utm_id: 'DEMO-IMP',
        utm_campaign: 'Demo · Implantes',
        utm_medium: 'cpc',
      },
      { thread: 'conversacion-ficticia', patientId: p.id },
    );
    await saveSpend(
      tx,
      clinicId,
      {
        platform: 'Meta',
        campaignId: 'DEMO-IMP',
        name: 'Demo · Implantes',
        day: now,
        currency: 'USD',
        cents: 20000,
      },
      'seed-demo',
    );
    for (const status of ['ACCEPTED', 'SENT']) {
      const row = await writeRecord(tx, {
        clinicId,
        patientId: p.id,
        kind: 'QUOTE',
        createdBy: doctor.userId,
        data: {
          title: 'Implantes · demostración',
          validUntil: addDays(now, 30),
          status,
          lines: [
            {
              description: 'Implantes',
              quantity: 1,
              unitCents: status === 'ACCEPTED' ? 320000 : 80000,
            },
          ],
          notes: 'Registro ficticio de demostración',
        },
      });
      await audit.record(tx, {
        action: 'CREATE',
        entity: 'practice.QUOTE',
        entityId: row.id,
        patientId: p.id,
        override,
        diff: { source: 'seed-demo' },
      });
    }
    const row = await writeRecord(tx, {
      clinicId,
      patientId: p.id,
      memberId: doctor.id,
      kind: 'APPOINTMENT',
      createdBy: doctor.userId,
      data: {
        reason: 'Evaluación de implantes',
        startsAt: siteInstant(addDays(now, 7), '08:00'),
        minutes: 15,
        chairId: chair.id,
        status: 'PENDING',
        recallDays: 0,
        notes: 'Reserva ficticia para la demostración de atribución',
      },
    });
    await audit.record(tx, {
      action: 'CREATE',
      entity: 'practice.APPOINTMENT',
      entityId: row.id,
      patientId: p.id,
      override,
      diff: { source: 'seed-demo' },
    });
    for (const [day, amount] of [
      [now, 240000],
      [previous, 120000],
    ] as const) {
      const invoice = await tx.clinicOperation.create({
        data: {
          clinicId,
          siteId: chair.siteId,
          kind: 'INVOICE',
          requestKey: randomUUID(),
          day: new Date(day),
          reference: 'DEMO-IMPL-' + day,
          label: 'Implantes · demostración',
          amountCents: amount,
          createdBy: doctor.userId,
          data: {
            status: 'ISSUED',
            patientId: p.id,
            lines: [{ treatment: 'Implantes', amountCents: amount }],
            source: 'seed-demo',
          },
        },
      });
      await audit.record(tx, {
        action: 'CREATE',
        entity: 'operations.INVOICE',
        entityId: invoice.id,
        override,
        diff: { source: 'seed-demo' },
      });
    }
    await tx.engagementEntry.create({ data: { ...key, data: { touch: touch?.id ?? null } } });
  });
}
