import { addDays, localDay, quoteTotal, type PracticeData } from '@dental/shared';
import type { Tx } from '../../common/database/prisma.service';

export type Tracking = {
  status: 'OPEN' | 'REVIEW' | 'PAUSED' | 'CLOSED' | 'OPT_OUT';
  reason: string;
  note: string;
};
export const initialTracking: Tracking = {
  status: 'OPEN',
  reason: 'Sin respuesta registrada',
  note: '',
};
type Evidence = { kind: string; id: string; data: unknown; updatedAt: Date };
export function signals(records: Evidence[], lastVisit: Date | null, today = localDay()) {
  const appts = records
    .filter((r) => r.kind === 'APPOINTMENT')
    .map((r) => ({
      id: r.id,
      ...(r.data as PracticeData['APPOINTMENT']),
      day: localDay(new Date((r.data as PracticeData['APPOINTMENT']).startsAt)),
    }));
  if (
    appts.some(
      (a) =>
        a.day >= today && ['SCHEDULED', 'CONFIRMED', 'CHECKED_IN', 'IN_CHAIR'].includes(a.status),
    )
  )
    return [];
  const done = appts
    .filter((a) => a.status === 'COMPLETED')
    .sort((a, b) => b.day.localeCompare(a.day));
  const reasons: { label: string; key: string; date: string }[] = [];
  const cleaning = done.find((a) => /profilaxis|limpieza/i.test(a.reason));
  // Add six calendar months, clamping the day to the last day of the target month.
  if (cleaning) {
    const date = new Date(cleaning.day + 'T12:00:00Z'),
      n = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + 6);
    const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    date.setUTCDate(Math.min(n, last));
    if (date.toISOString().slice(0, 10) <= today)
      reasons.push({
        label: 'Seis meses desde la última profilaxis registrada',
        date: cleaning.day,
        key: 'clean:' + cleaning.id,
      });
  }
  const quotes = records
    .filter((r) => r.kind === 'QUOTE')
    .sort((a, b) => +b.updatedAt - +a.updatedAt);
  const rejected = quotes.find(
    (r) =>
      (r.data as PracticeData['QUOTE']).status === 'REJECTED' &&
      quoteTotal((r.data as PracticeData['QUOTE']).lines) >= 50000,
  );
  if (
    rejected &&
    localDay(rejected.updatedAt) <= addDays(today, -30) &&
    !quotes.some(
      (q) =>
        q.updatedAt > rejected.updatedAt &&
        ['ACCEPTED', 'SENT', 'OPENED'].includes((q.data as PracticeData['QUOTE']).status),
    )
  )
    reasons.push({
      label: 'Presupuesto desde USD 500 rechazado hace 30 días o más',
      date: localDay(rejected.updatedAt),
      key: 'quote:' + rejected.id,
    });
  const ortho = appts
    .filter((a) => /ortodoncia|bracket/i.test(a.reason) && a.status !== 'CANCELLED')
    .sort((a, b) => b.day.localeCompare(a.day))[0];
  if (ortho?.status === 'NO_SHOW' && ortho.day <= addDays(today, -30))
    reasons.push({
      label: 'Control de ortodoncia ausente hace 30 días o más',
      date: ortho.day,
      key: 'ortho:' + ortho.id,
    });
  const last = [lastVisit ? localDay(lastVisit) : '', done[0]?.day ?? ''].sort().at(-1);
  if (!reasons.length && last && last <= addDays(today, -180))
    reasons.push({
      label: 'Sin atención registrada en 180 días',
      date: last,
      key: 'inactive:' + last,
    });
  return reasons;
}
export async function candidates(tx: Tx, requireSiteEvidence = false) {
  const [people, records, history] = await Promise.all([
    tx.patient.findMany({
      where: { status: 'ACTIVE', deletedAt: null },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        lastVisitAt: true,
        whatsappOptIn: true,
        marketingOptIn: true,
        phoneE164: true,
      },
    }),
    tx.practiceTimeline.findMany({
      where: { kind: { in: ['APPOINTMENT', 'QUOTE'] }, deletedAt: null },
      select: { id: true, patientId: true, kind: true, data: true, updatedAt: true },
    }),
    tx.engagementEntry.findMany({ where: { kind: { in: ['TRACK', 'SEND'] } } }),
  ]);
  const byPatient = new Map<string, Evidence[]>();
  for (const r of records)
    if (r.patientId) {
      const a = byPatient.get(r.patientId) ?? [];
      a.push(r);
      byPatient.set(r.patientId, a);
    }
  const tracking = new Map(
    history.filter((r) => r.kind === 'TRACK').map((r) => [r.key, r.data as Tracking]),
  );
  const deliveries = new Map(
    history.filter((r) => r.kind === 'SEND').map((r) => [r.key, r.data as { state: string }]),
  );
  const recent = new Set(
    history
      .filter((r) => r.kind === 'SEND' && r.updatedAt.getTime() > Date.now() - 30 * 86400000)
      .map((r) => r.key.split(':')[0]),
  );
  return people.flatMap((p) => {
    if (requireSiteEvidence && !byPatient.has(p.id)) return [];
    const evidence = signals(byPatient.get(p.id) ?? [], p.lastVisitAt);
    if (!evidence.length) return [];
    const campaignKey =
        p.id +
        ':' +
        evidence
          .map((e) => e.key)
          .sort()
          .join('|'),
      tracked = tracking.get(p.id) ?? initialTracking;
    const prior = recent.has(p.id);
    const delivery = deliveries.get(campaignKey)?.state ?? (prior ? 'COOLDOWN' : 'NONE');
    return [
      {
        patientId: p.id,
        name: p.firstName + ' ' + p.lastName,
        firstName: p.firstName,
        phone: p.phoneE164,
        eligible: !!(
          p.whatsappOptIn &&
          p.marketingOptIn &&
          p.phoneE164 &&
          tracked.status === 'OPEN'
        ),
        evidence,
        campaignKey,
        tracking: tracked,
        delivery,
      },
    ];
  });
}
