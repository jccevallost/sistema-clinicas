import { createHmac, timingSafeEqual } from 'node:crypto';
import { addDays, localDay, type PracticeData } from '@dental/shared';
import { z } from 'zod';
import type { Tx } from '../../common/database/prisma.service';
import { AppError } from '../../common/http/app-error';

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const Hours = z
  .object({
    enabled: z.boolean(),
    days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    start: hhmm,
    end: hhmm,
    chairId: z.uuid(),
    minutes: z.enum(['15', '30', '45', '60']).default('30'),
  })
  .refine((v) => v.start < v.end, 'La hora de cierre debe ser posterior a la apertura.');
export type Hours = z.infer<typeof Hours>;
export type Slot = {
  memberId: string;
  chairId: string;
  doctor: string;
  site: string;
  startsAt: string;
  minutes: number;
};
const proof = z.object({
  clinicId: z.uuid(),
  id: z.uuid(),
  kind: z.enum(['appointment', 'invitation', 'touch', 'phone']),
  exp: z.number(),
});
type Proof = z.infer<typeof proof>;
export const publicContext = (clinicId: string) => ({
  clinicId,
  userId: '00000000-0000-0000-0000-000000000000',
});
export const lockSchedule = (tx: Tx, clinicId: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'practice:' + clinicId},0))`;
export async function activeClinic(tx: Tx, clinicId: string) {
  const c = await tx.clinic.findFirst({
    where: { id: clinicId, status: 'ACTIVE' },
    select: { id: true, name: true, settings: true },
  });
  if (!c) throw new AppError(404, 'CLINIC_UNAVAILABLE', 'Esta clínica no está disponible.');
  return c;
}
export function signBooking(secret: string, payload: Proof) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return (
    body +
    '.' +
    createHmac('sha256', secret)
      .update('booking-v1:' + body)
      .digest('base64url')
  );
}
export function managementToken(secret: string, clinicId: string, id: string, startsAt: string) {
  return signBooking(secret, {
    clinicId,
    id,
    kind: 'appointment',
    exp: Date.parse(startsAt) + 86400000,
  });
}
export function readBooking(secret: string, token: string, clinicId: string, kind: Proof['kind']) {
  const [body, mac, extra] = token.split('.');
  if (body && mac && !extra) {
    const expected = createHmac('sha256', secret)
      .update('booking-v1:' + body)
      .digest('base64url');
    if (
      mac.length === expected.length &&
      /^[\w-]+$/.test(mac) &&
      timingSafeEqual(Buffer.from(mac), Buffer.from(expected))
    ) {
      try {
        const p = proof.parse(JSON.parse(Buffer.from(body, 'base64url').toString()));
        if (p.clinicId === clinicId && p.kind === kind && p.exp > Date.now()) return p.id;
      } catch {
        /* Unrecognized or expired link. */
      }
    }
  }
  throw new AppError(
    403,
    'INVALID_LINK',
    'Este enlace venció o es inválido. Contacte a recepción.',
  );
}
const minuteOfDay = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
const weekday = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
export async function available(
  tx: Tx,
  clinicId: string,
  day: string,
  opts: { memberId?: string; minutes?: number; excludeId?: string } = {},
) {
  if (day < localDay() || day > addDays(localDay(), 90)) return [];
  const [windows, doctors, chairs, records] = await Promise.all([
    tx.engagementEntry.findMany({
      where: { kind: 'HOURS', ...(opts.memberId ? { key: opts.memberId } : {}) },
    }),
    tx.clinicMembership.findMany({
      where: {
        clinicId,
        active: true,
        role: { in: ['OWNER', 'DENTIST', 'SPECIALIST'] },
        user: { status: 'ACTIVE' },
      },
      select: { id: true, user: { select: { fullName: true } } },
    }),
    tx.chair.findMany({
      where: { active: true, site: { status: 'ACTIVE' } },
      include: { site: { select: { name: true, openingHours: true } } },
    }),
    tx.practiceRecord.findMany({
      where: {
        deletedAt: null,
        ...(opts.excludeId ? { id: { not: opts.excludeId } } : {}),
        OR: [
          {
            kind: 'APPOINTMENT',
            AND: [
              { data: { path: ['startsAt'], gte: addDays(day, -1) } },
              { data: { path: ['startsAt'], lt: addDays(day, 2) } },
            ],
          },
          {
            kind: 'LEAVE',
            AND: [
              { data: { path: ['status'], equals: 'APPROVED' } },
              { data: { path: ['startsOn'], lte: day } },
              { data: { path: ['endsOn'], gte: day } },
            ],
          },
        ],
      },
      select: { kind: true, memberId: true, data: true },
    }),
  ]);
  const midnight = Date.parse(day + 'T00:00:00-05:00'),
    dow = new Date(midnight).getUTCDay();
  const appts = records
    .filter((r) => r.kind === 'APPOINTMENT')
    .map((r) => ({ memberId: r.memberId, d: r.data as PracticeData['APPOINTMENT'] }))
    .filter(
      (r) =>
        !['CANCELLED', 'NO_SHOW'].includes(r.d.status) && localDay(new Date(r.d.startsAt)) === day,
    );
  const slots: Slot[] = [];
  for (const entry of windows) {
    const h = Hours.parse(entry.data),
      chair = chairs.find((c) => c.id === h.chairId),
      doctor = doctors.find((d) => d.id === entry.key);
    if (!h.enabled || !h.days.includes(dow) || !chair || !doctor) continue;
    if (
      records.some((r) => {
        const v = r.data as PracticeData['LEAVE'];
        return (
          r.kind === 'LEAVE' &&
          r.memberId === entry.key &&
          v.status === 'APPROVED' &&
          v.startsOn <= day &&
          v.endsOn >= day
        );
      })
    )
      continue;
    const siteHours = chair.site.openingHours as Record<string, string[][]>;
    const ranges = Object.keys(siteHours).length
      ? (siteHours[weekday[dow]] ?? [])
      : [[h.start, h.end]];
    const minutes = opts.minutes ?? Number(h.minutes);
    for (let t = minuteOfDay(h.start); t + minutes <= minuteOfDay(h.end); t += 15) {
      const start = midnight + t * 60000,
        end = start + minutes * 60000;
      if (
        start < Date.now() + 15 * 60000 ||
        !ranges.some(([a, b]) => t >= minuteOfDay(a) && t + minutes <= minuteOfDay(b))
      )
        continue;
      if (
        appts.some(
          ({ memberId, d }) =>
            (memberId === entry.key || d.chairId === chair.id) &&
            start < Date.parse(d.startsAt) + d.minutes * 60000 &&
            end > Date.parse(d.startsAt),
        )
      )
        continue;
      slots.push({
        memberId: entry.key,
        chairId: chair.id,
        doctor: doctor.user.fullName,
        site: chair.site.name,
        startsAt: new Date(start).toISOString(),
        minutes,
      });
    }
  }
  return slots.sort(
    (a, b) => a.startsAt.localeCompare(b.startsAt) || a.doctor.localeCompare(b.doctor),
  );
}
