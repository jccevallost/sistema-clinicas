import { createHash } from 'node:crypto';
import { addDays, localDay } from '@dental/shared';
import type { PrismaClient } from '../../generated/prisma/client';
import { AuditService } from '../../common/audit/audit.service';

/** Los UUID estables permiten volver a ejecutar el seed sin duplicar ingresos o movimientos. */
function demoKey(clinicId: string, label: string) {
  const hash = createHash('sha256')
    .update(clinicId + '|ops-demo|' + label)
    .digest('hex');
  return (
    hash.slice(0, 8) +
    '-' +
    hash.slice(8, 12) +
    '-4' +
    hash.slice(13, 16) +
    '-a' +
    hash.slice(17, 20) +
    '-' +
    hash.slice(20, 32)
  );
}
export async function seedOperations(db: PrismaClient, clinicId: string) {
  const member = await db.clinicMembership.findFirst({
    where: { clinicId, active: true, role: 'OWNER' },
  });
  const sites = await db.site.findMany({
    where: { clinicId, status: 'ACTIVE' },
    orderBy: { name: 'asc' },
  });
  if (!sites.length || !member) return;
  const today = localDay();
  const first = sites[0]!;
  const second = sites[1] ?? first;
  const audit = new AuditService();
  const rows = [
    {
      kind: 'CASH_IN',
      siteId: first.id,
      offset: -7,
      label: 'Demo · rehabilitación oral',
      reference: 'TREATMENT',
      amountCents: 18500,
      data: {
        method: 'CARD',
        doctorId: member.id,
        treatment: 'Rehabilitación',
        directCostCents: '7200',
      },
    },
    {
      kind: 'CASH_IN',
      siteId: second.id,
      offset: -5,
      label: 'Demo · controles preventivos',
      reference: 'CONSULT',
      amountCents: 9800,
      data: { method: 'CASH', doctorId: member.id },
    },
    {
      kind: 'CASH_OUT',
      siteId: first.id,
      offset: -4,
      label: 'Demo · compra de resinas',
      reference: 'SUPPLIES',
      amountCents: 6200,
      data: { method: 'TRANSFER' },
    },
    {
      kind: 'CASH_IN',
      siteId: first.id,
      offset: -2,
      label: 'Demo · tratamiento restaurador',
      reference: 'TREATMENT',
      amountCents: 24500,
      data: {
        method: 'TRANSFER',
        doctorId: member.id,
        treatment: 'Restauración',
        directCostCents: '5800',
      },
    },
    {
      kind: 'CASH_OUT',
      siteId: second.id,
      offset: -2,
      label: 'Demo · servicio de laboratorio',
      reference: 'LAB',
      amountCents: 3500,
      data: { method: 'TRANSFER' },
    },
    {
      kind: 'CASH_IN',
      siteId: second.id,
      offset: 0,
      label: 'Demo · consulta de valoración',
      reference: 'CONSULT',
      amountCents: 5500,
      data: { method: 'CASH', doctorId: member.id },
    },
    {
      kind: 'STOCK_IN',
      siteId: first.id,
      offset: 0,
      label: 'Resina universal · demo',
      reference: 'RES-A2',
      units: 12,
      data: { detail: 'Inventario inicial de demostración' },
    },
    {
      kind: 'LAB',
      siteId: second.id,
      offset: 0,
      label: 'Corona de demostración',
      reference: 'Laboratorio de ejemplo',
      data: { status: 'IN_PROGRESS', workCode: 'LAB-DEMO-001', dueOn: addDays(today, 4) },
    },
  ];
  await db.$transaction(async (tx) => {
    for (const { offset, data, ...row } of rows) {
      const requestKey = demoKey(clinicId, row.label);
      if (
        await tx.clinicOperation.findUnique({
          where: { clinicId_requestKey: { clinicId, requestKey } },
        })
      )
        continue;
      const result = await tx.clinicOperation.create({
        data: {
          ...row,
          clinicId,
          createdBy: member.userId,
          requestKey,
          day: new Date(addDays(today, offset)),
          data: { ...data, source: 'seed-demo' },
        },
      });
      await audit.record(tx, {
        action: 'CREATE',
        entity: 'operations.' + row.kind,
        entityId: result.id,
        diff: { source: 'seed-demo' },
        override: { clinicId, userId: member.userId, membershipId: member.id, role: member.role },
      });
    }
  });
}
