import { currentTenant } from '../../common/tenancy/tenant-context';
import type {
  ClinicPerformance,
  CashPoint,
  SitePerformance,
  TreatmentContribution,
} from '@dental/shared';
import type { Tx } from '../../common/database/prisma.service';

export async function clinicPerformance(
  tx: Tx,
  clinic: { id: string; name: string },
  from: string,
  to: string,
): Promise<ClinicPerformance> {
  const scope = currentTenant().branches?.scope;
  const locations = await tx.site.findMany({
    where:
      scope && scope !== 'all'
        ? {
            id: {
              in: currentTenant()
                .branches?.sites.filter((s) => s.id === scope)
                .map((s) => s.id),
            },
          }
        : {},
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });
  const sites: SitePerformance[] = locations.map((s) => ({
    ...s,
    income: 0,
    expense: 0,
    movements: 0,
    appointments: 0,
    completed: 0,
    missed: 0,
  }));
  const bySite = new Map(sites.map((s) => [s.id, s]));
  const series = new Map<string, CashPoint>();
  const groups = await tx.clinicOperation.groupBy({
    by: ['siteId', 'day', 'kind'],
    where: {
      kind: { in: ['CASH_IN', 'CASH_OUT'] },
      day: { gte: new Date(from), lte: new Date(to) },
    },
    _sum: { amountCents: true },
    _count: true,
  });
  for (const row of groups) {
    const location = bySite.get(row.siteId!);
    if (!location) continue;
    const day = row.day.toISOString().slice(0, 10);
    const point = series.get(day) ?? { day, income: 0, expense: 0 };
    const dimension = row.kind === 'CASH_IN' ? 'income' : 'expense';
    location[dimension] += row._sum.amountCents ?? 0;
    location.movements += row._count;
    point[dimension] += row._sum.amountCents ?? 0;
    series.set(day, point);
  }
  const attendance = await tx.$queryRaw<
    { siteId: string; appointments: number; completed: number; missed: number }[]
  >`
    SELECT c.site_id AS "siteId", COUNT(*)::int AS appointments,
      (COUNT(*) FILTER (WHERE r.data->>'status'='COMPLETED'))::int AS completed,
      (COUNT(*) FILTER (WHERE r.data->>'status'='NO_SHOW'))::int AS missed
    FROM practice_records r JOIN chairs c ON c.clinic_id=r.clinic_id AND c.id=(r.data->>'chairId')::uuid
    WHERE r.kind='APPOINTMENT' AND r.deleted_at IS NULL AND r.data->>'status'<>'CANCELLED'
      AND ((r.data->>'startsAt')::timestamptz AT TIME ZONE coalesce((SELECT timezone FROM sites s WHERE s.id=r.site_id),(SELECT timezone FROM clinics WHERE id=r.clinic_id)))::date BETWEEN ${from}::date AND ${to}::date
    GROUP BY c.site_id`;
  for (const row of attendance) {
    const location = bySite.get(row.siteId);
    if (location)
      Object.assign(location, {
        appointments: row.appointments,
        completed: row.completed,
        missed: row.missed,
      });
  }
  // Cohortes explícitas: presupuestos por creación y marcas por última actualización.
  const [activity] = await tx.$queryRaw<
    {
      plansQuoted: number;
      plansAccepted: number;
      treatmentsPlanned: number;
      treatmentsDone: number;
    }[]
  >`
    SELECT (COUNT(*) FILTER (WHERE kind='QUOTE'))::int AS "plansQuoted",
      (COUNT(*) FILTER (WHERE kind='QUOTE' AND data->>'status'='ACCEPTED'))::int AS "plansAccepted",
      (COUNT(*) FILTER (WHERE kind='DENTAL' AND data->>'state'='PLANNED'))::int AS "treatmentsPlanned",
      (COUNT(*) FILTER (WHERE kind='DENTAL' AND data->>'state'='COMPLETED'))::int AS "treatmentsDone"
    FROM practice_records r WHERE deleted_at IS NULL AND kind IN ('QUOTE','DENTAL') AND
      ((CASE WHEN kind='QUOTE' THEN created_at ELSE updated_at END) AT TIME ZONE coalesce((SELECT timezone FROM sites s WHERE s.id=r.site_id),(SELECT timezone FROM clinics WHERE id=r.clinic_id)))::date BETWEEN ${from}::date AND ${to}::date`;
  const totals = sites.reduce(
    (a, s) => ({
      income: a.income + s.income,
      expense: a.expense + s.expense,
      movements: a.movements + s.movements,
      appointments: a.appointments + s.appointments,
      completed: a.completed + s.completed,
      missed: a.missed + s.missed,
    }),
    { income: 0, expense: 0, movements: 0, appointments: 0, completed: 0, missed: 0 },
  );
  const contribution = await tx.$queryRaw<
    TreatmentContribution[]
  >`SELECT min(data->>'treatment') AS name,
      SUM(amount_cents)::float8 AS income, SUM((data->>'directCostCents')::integer)::float8 AS cost, COUNT(*)::int AS count
    FROM clinic_operations WHERE kind='CASH_IN' AND data ? 'directCostCents' AND day BETWEEN ${from}::date AND ${to}::date
    GROUP BY lower(data->>'treatment') ORDER BY SUM(amount_cents)-SUM((data->>'directCostCents')::integer) DESC`;
  return {
    ...clinic,
    sites,
    contribution,
    points: [...series.values()].sort((a, b) => a.day.localeCompare(b.day)),
    ...totals,
    ...activity!,
  };
}
