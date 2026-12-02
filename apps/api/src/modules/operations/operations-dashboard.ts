import { localDay, type OwnerDashboard } from '@dental/shared';
import type { Tx } from '../../common/database/prisma.service';
import { currentTenant } from '../../common/tenancy/tenant-context';

/** Agregados mensuales por sede de los últimos `months` meses (incluye el mes en curso). */
export async function ownerDashboard(
  tx: Tx,
  months: number,
  today = localDay(),
): Promise<OwnerDashboard> {
  const start = new Date(today + 'T12:00:00Z');
  start.setUTCDate(1);
  start.setUTCMonth(start.getUTCMonth() - months + 1);
  const from = start.toISOString().slice(0, 10);
  const scope = currentTenant().branches?.scope;
  const sites = await tx.site.findMany({
    where: scope && scope !== 'all' ? { id: scope } : {},
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });
  const ids = sites.map((s) => s.id);
  const cash = await tx.$queryRaw<OwnerDashboard['cash']>`
    SELECT to_char(day,'YYYY-MM') AS month, site_id::text AS "siteId",
      COALESCE(SUM(amount_cents) FILTER (WHERE kind='CASH_IN'),0)::float8 AS income,
      COALESCE(SUM(amount_cents) FILTER (WHERE kind='CASH_OUT'),0)::float8 AS expense,
      (COUNT(*) FILTER (WHERE kind='CASH_IN'))::int AS count
    FROM clinic_operations WHERE kind IN ('CASH_IN','CASH_OUT') AND site_id = ANY(${ids}::uuid[])
      AND day BETWEEN ${from}::date AND ${today}::date
    GROUP BY 1,2 ORDER BY 1`;
  const doctorIncome = await tx.$queryRaw<OwnerDashboard['doctorIncome']>`
    SELECT to_char(day,'YYYY-MM') AS month, site_id::text AS "siteId", data->>'doctorId' AS "doctorId",
      SUM(amount_cents)::float8 AS income
    FROM clinic_operations WHERE kind='CASH_IN' AND data ? 'doctorId' AND site_id = ANY(${ids}::uuid[])
      AND day BETWEEN ${from}::date AND ${today}::date
    GROUP BY 1,2,3`;
  const treatments = await tx.$queryRaw<OwnerDashboard['treatments']>`
    SELECT to_char(day,'YYYY-MM') AS month, site_id::text AS "siteId", min(data->>'treatment') AS treatment,
      SUM(amount_cents)::float8 AS income,
      SUM(COALESCE((data->>'directCostCents')::integer,0))::float8 AS cost, COUNT(*)::int AS count
    FROM clinic_operations WHERE kind='CASH_IN' AND data ? 'treatment' AND site_id = ANY(${ids}::uuid[])
      AND day BETWEEN ${from}::date AND ${today}::date
    GROUP BY 1,2,lower(data->>'treatment')`;
  const appointments = await tx.$queryRaw<OwnerDashboard['appointments']>`
    SELECT to_char((a.starts_at AT TIME ZONE s.timezone)::date,'YYYY-MM') AS month, a.site_id::text AS "siteId",
      COUNT(*)::int AS booked, (COUNT(*) FILTER (WHERE a.status='NO_SHOW'))::int AS missed
    FROM appointments a JOIN sites s ON s.clinic_id=a.clinic_id AND s.id=a.site_id
    WHERE a.deleted_at IS NULL AND a.status<>'CANCELLED' AND a.site_id = ANY(${ids}::uuid[])
      AND (a.starts_at AT TIME ZONE s.timezone)::date BETWEEN ${from}::date AND ${today}::date
    GROUP BY 1,2`;
  const doctors = await tx.clinicMembership.findMany({
    where: {
      id: {
        in: [...new Set(doctorIncome.map((d) => d.doctorId))].filter((id) =>
          /^[0-9a-f-]{36}$/i.test(id),
        ),
      },
    },
    select: { id: true, user: { select: { fullName: true } } },
  });
  return {
    from,
    to: today,
    sites,
    doctors: doctors.map((d) => ({ id: d.id, name: d.user.fullName })),
    cash,
    doctorIncome,
    treatments,
    appointments,
  };
}
