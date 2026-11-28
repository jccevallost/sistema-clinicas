import { siteInstant, addDays } from '@dental/shared';
import { currentTenant } from '../../common/tenancy/tenant-context';
import { createHash } from 'node:crypto';
import { localDay, quoteTotal, type PracticeData } from '@dental/shared';
import { z } from 'zod';
import type { Tx } from '../../common/database/prisma.service';

const param = z.string().trim().max(240).optional();
export const AdTags = z.object({
  utm_source: param,
  utm_medium: param,
  utm_campaign: param,
  utm_id: param,
  utm_content: param,
  utm_term: param,
  gclid: param,
  gbraid: param,
  wbraid: param,
  fbclid: param,
  ttclid: param,
  ctwa_clid: param,
  ad_id: param,
  source_id: param,
});
type AdTags = z.infer<typeof AdTags>;
export type Platform = 'Meta' | 'Google' | 'TikTok';
export type Campaign = { platform: Platform; campaignId: string; name: string };
type Touch = Campaign & {
  patientId?: string;
  thread?: string;
  medium?: string;
  content?: string;
  term?: string;
  clickFingerprint?: string;
  adId?: string;
};
export function campaign(tags: AdTags | undefined): Campaign | null {
  if (!tags) return null;
  const src = tags.utm_source?.toLowerCase() ?? '';
  const platform =
    tags.gclid || tags.gbraid || tags.wbraid || ['google', 'googleads', 'adwords'].includes(src)
      ? 'Google'
      : tags.ttclid || ['tiktok', 'tiktokads'].includes(src)
        ? 'TikTok'
        : tags.fbclid ||
            tags.ctwa_clid ||
            ['meta', 'facebook', 'fb', 'instagram', 'ig', 'facebookads'].includes(src)
          ? 'Meta'
          : null;
  if (!platform) return null;
  // An ad/creative ID alone does not identify its campaign.
  const campaignId = tags.utm_id || tags.utm_campaign || 'sin-campana';
  return { platform, campaignId, name: tags.utm_campaign || campaignId };
}
export async function recordTouch(
  tx: Tx,
  clinicId: string,
  key: string,
  tags: AdTags | undefined,
  extra: { thread?: string; patientId?: string; siteId?: string },
) {
  const identity = campaign(tags);
  if (!identity || !tags) return null;
  const click =
    tags.gclid || tags.gbraid || tags.wbraid || tags.fbclid || tags.ctwa_clid || tags.ttclid;
  const data = {
    ...identity,
    ...extra,
    medium: tags.utm_medium ?? '',
    content: tags.utm_content ?? '',
    term: tags.utm_term ?? '',
    adId: tags.ad_id || tags.source_id || '',
    clickFingerprint: click
      ? createHash('sha256')
          .update(clinicId + click)
          .digest('hex')
      : '',
  };
  const where = { clinicId, kind: 'AD_TOUCH', key };
  return tx.engagementEntry.upsert({
    where: { clinicId_kind_key: where },
    create: { ...where, siteId: extra.siteId, data },
    update: {},
  });
}
export async function attachTouch(tx: Tx, id: string, patientId: string, siteId?: string) {
  const r = await tx.engagementEntry.findFirst({ where: { id, kind: 'AD_TOUCH' } });
  if (!r) return;
  const data = r.data as Touch;
  if (!data.patientId || data.patientId === patientId)
    await tx.engagementEntry.update({
      where: { id },
      data: { siteId: r.siteId ?? siteId, data: { ...data, patientId } },
    });
}
export type Metric = Campaign & {
  spend: number;
  expenseDays: number;
  chats: number;
  bookings: number;
  accepted: number;
  closed: number;
  collected: number;
  invoiced: number;
};
const toKey = (c: Campaign) => JSON.stringify([c.platform, c.campaignId]);
export const Spend = z.object({
  platform: z.enum(['Meta', 'Google', 'TikTok']),
  campaignId: z.string().trim().min(1).max(240),
  name: z.string().trim().min(1).max(240),
  day: z.iso.date(),
  cents: z.number().int().min(0).max(1000000000),
  currency: z.literal('USD'),
});
export async function saveSpend(
  tx: Tx,
  clinicId: string,
  data: z.infer<typeof Spend>,
  source: string,
) {
  const key = createHash('sha256')
    .update(JSON.stringify([data.platform, data.campaignId, data.day]))
    .digest('hex');
  const where = { clinicId, kind: 'AD_SPEND', key };
  const value = { ...data, source };
  return tx.engagementEntry.upsert({
    where: { clinicId_kind_key: where },
    create: { ...where, data: value },
    update: { data: value },
  });
}
export async function marketingReport(tx: Tx, from: string, to: string) {
  const branches = currentTenant().branches;
  const zone = branches?.sites.find((s) => s.id === branches.scope)?.timezone;
  const start = new Date(siteInstant(from, '00:00', zone)),
    end = new Date(siteInstant(addDays(to, 1), '00:00', zone));
  const [touchRows, costs, appointments, quotes, cash] = await Promise.all([
    tx.engagementEntry.findMany({
      where: { kind: 'AD_TOUCH', createdAt: { gte: new Date(+start - 90 * 86400000), lt: end } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    }),
    tx.engagementEntry.findMany({
      where: {
        kind: 'AD_SPEND',
        AND: [{ data: { path: ['day'], gte: from } }, { data: { path: ['day'], lte: to } }],
      },
    }),
    tx.practiceTimeline.findMany({
      where: { kind: 'APPOINTMENT', createdAt: { gte: start, lt: end }, deletedAt: null },
      select: { id: true, patientId: true, createdAt: true, data: true },
    }),
    tx.practiceTimeline.findMany({
      where: {
        kind: 'QUOTE',
        updatedAt: { gte: start, lt: end },
        deletedAt: null,
        data: { path: ['status'], equals: 'ACCEPTED' },
      },
      select: { patientId: true, updatedAt: true, data: true },
    }),
    tx.clinicOperation.findMany({
      where: {
        kind: { in: ['CASH_IN', 'INVOICE'] },
        day: { gte: new Date(from), lte: new Date(to) },
      },
      select: { kind: true, data: true, amountCents: true, day: true, createdAt: true },
    }),
  ]);
  const groups = new Map<string, Metric>();
  function group(c: Campaign) {
    const k = toKey(c);
    let row = groups.get(k);
    if (!row) {
      row = {
        platform: c.platform,
        campaignId: c.campaignId,
        name: c.name,
        spend: 0,
        expenseDays: 0,
        chats: 0,
        bookings: 0,
        accepted: 0,
        closed: 0,
        collected: 0,
        invoiced: 0,
      };
      groups.set(k, row);
    }
    return row;
  }
  for (const r of costs) {
    const spend = Spend.parse(r.data),
      g = group(spend);
    g.spend += spend.cents;
    g.expenseDays++;
  }
  const chats = new Set<string>(),
    history = new Map<string, { at: number; touch: Touch }[]>();
  for (const r of touchRows) {
    const t = r.data as Touch;
    if (t.thread && r.createdAt >= start) {
      const k = toKey(t) + ':' + t.thread;
      if (!chats.has(k)) {
        chats.add(k);
        group(t).chats++;
      }
    }
    if (t.patientId) {
      const a = history.get(t.patientId) ?? [];
      a.push({ at: +r.createdAt, touch: t });
      history.set(t.patientId, a);
    }
  }
  function assigned(patientId: string | null, at: number) {
    if (!patientId) return;
    return history.get(patientId)?.find((t) => t.at <= at && t.at >= at - 90 * 86400000)?.touch;
  }
  let unassignedBookings = 0,
    unassignedClosed = 0;
  for (const r of appointments) {
    if ((r.data as PracticeData['APPOINTMENT']).status === 'CANCELLED') continue;
    const t = assigned(r.patientId, +r.createdAt);
    if (t) group(t).bookings++;
    else unassignedBookings++;
  }
  for (const r of quotes) {
    const amount = quoteTotal((r.data as PracticeData['QUOTE']).lines),
      t = assigned(r.patientId, +r.updatedAt);
    if (t) {
      const g = group(t);
      g.closed += amount;
      g.accepted++;
    } else unassignedClosed += amount;
  }
  for (const r of cash) {
    const d = r.data as { patientId?: string; status?: string };
    if (r.kind === 'INVOICE' && d.status !== 'ISSUED') continue;
    const cashDay = r.day.toISOString().slice(0, 10);
    const at =
      cashDay === localDay(r.createdAt, zone)
        ? +r.createdAt
        : Date.parse(siteInstant(addDays(cashDay, 1), '00:00', zone)) - 1;
    const t = assigned(d.patientId ?? null, at);
    if (t) {
      const g = group(t);
      if (r.kind === 'INVOICE') g.invoiced += r.amountCents;
      else g.collected += r.amountCents;
    }
  }
  return {
    rows: [...groups.values()].sort(
      (a, b) => b.closed - a.closed || b.chats - a.chats || a.name.localeCompare(b.name),
    ),
    unassignedBookings,
    unassignedClosed,
    from,
    to,
  };
}
