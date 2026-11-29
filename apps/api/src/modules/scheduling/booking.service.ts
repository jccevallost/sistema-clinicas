import { addDays, localDay, siteInstant, type PracticeData } from '@dental/shared';
import { visibleDoctors } from '../../common/tenancy/site-access';
import { AppError } from '../../common/http/app-error';
import type { Tx } from '../../common/database/prisma.service';
import { Hours, type Slot } from '../engagement/booking';

import { overlaps } from '@dental/domain';

type Reservation = {
  clinicId: string;
  memberId: string;
  patientId: string;
  actor?: string;
  data: PracticeData['APPOINTMENT'];
  previous?: { id: string; version: number };
};
export class BookingService {
  static available = available;
  static lock(tx: Tx, clinicId: string) {
    return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'practice:' + clinicId},0))`;
  }
  static async reserve(tx: Tx, input: Reservation) {
    const { clinicId, memberId, patientId, data, previous, actor } = input;
    await this.lock(tx, clinicId);
    const chair = await tx.chair.findFirst({
      where: { id: data.chairId, clinicId, active: true },
      select: { siteId: true, site: { select: { timezone: true } } },
    });
    if (!chair)
      throw new AppError(400, 'CHAIR_INVALID', 'Seleccione un sillón activo de la sucursal.');
    const doctor = await tx.clinicMembership.findFirst({
      where: {
        id: memberId,
        clinicId,
        active: true,
        role: { in: ['DENTIST', 'SPECIALIST', 'OWNER'] },
        ...visibleDoctors(chair.siteId),
      },
      select: { id: true },
    });
    if (!doctor)
      throw new AppError(400, 'DOCTOR_SITE', 'El profesional no está asignado a esta sucursal.');
    const startsAt = new Date(data.startsAt),
      endsAt = new Date(+startsAt + data.minutes * 60000);
    const day = localDay(startsAt, chair.site.timezone);
    if (data.status !== 'CANCELLED' && data.status !== 'NO_SHOW') {
      if (day !== localDay(new Date(+endsAt - 1), chair.site.timezone))
        throw new AppError(400, 'DAY_BOUNDARY', 'La cita debe estar dentro de un mismo día.');
      if (data.status === 'COMPLETED' && +startsAt > Date.now())
        throw new AppError(400, 'FUTURE_COMPLETION', 'No puede completar una cita futura.');
      if (
        await tx.leave.findFirst({
          where: {
            clinicId,
            memberId,
            deletedAt: null,
            status: 'APPROVED',
            startsOn: { lte: new Date(day) },
            endsOn: { gte: new Date(day) },
          },
          select: { id: true },
        })
      )
        throw new AppError(409, 'ON_LEAVE', 'El profesional tiene vacaciones aprobadas ese día.');
    }
    const fields = { ...data, startsAt, endsAt, siteId: chair.siteId };
    return previous
      ? tx.appointment.update({
          where: { id: previous.id, version: previous.version },
          data: { ...fields, updatedBy: actor, version: { increment: 1 } },
        })
      : tx.appointment.create({
          data: { clinicId, memberId, patientId, ...fields, createdBy: actor },
        });
  }
  static async patientBusy(
    tx: Tx,
    patient: { id?: string; phoneE164?: string },
    start: string,
    minutes: number,
    excludeId?: string,
  ) {
    const startsAt = new Date(start),
      endsAt = new Date(+startsAt + minutes * 60000);
    return !!(await tx.appointment.findFirst({
      where: {
        patient,
        id: excludeId ? { not: excludeId } : undefined,
        deletedAt: null,
        status: { notIn: ['NO_SHOW', 'CANCELLED'] },
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
      },
      select: { id: true },
    }));
  }
}
const minuteOfDay = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
const weekday = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
async function available(
  tx: Tx,
  clinicId: string,
  day: string,
  opts: {
    siteId?: string;
    at?: string;
    memberId?: string;
    minutes?: number;
    excludeId?: string;
    internalChair?: string;
  } = {},
) {
  const [windows, doctors, chairs, appts, leaves] = await Promise.all([
    tx.engagementEntry.findMany({
      where: {
        kind: 'HOURS',
        ...(opts.memberId
          ? { OR: [{ key: opts.memberId }, { key: { startsWith: opts.memberId + ':' } }] }
          : {}),
      },
    }),
    tx.clinicMembership.findMany({
      where: {
        clinicId,
        active: true,
        role: { in: ['OWNER', 'DENTIST', 'SPECIALIST'] },
        user: { status: 'ACTIVE' },
      },
      select: {
        id: true,
        role: true,
        assignments: { select: { siteId: true } },
        user: { select: { fullName: true } },
      },
    }),
    tx.chair.findMany({
      where: {
        ...(opts.siteId ? { siteId: opts.siteId } : {}),
        active: true,
        site: { status: 'ACTIVE' },
      },
      include: { site: { select: { name: true, timezone: true, openingHours: true } } },
    }),
    tx.appointment.findMany({
      where: {
        deletedAt: null,
        id: opts.excludeId ? { not: opts.excludeId } : undefined,
        status: { notIn: ['CANCELLED', 'NO_SHOW'] },
        startsAt: { lt: new Date(addDays(day, 2)) },
        endsAt: { gt: new Date(addDays(day, -1)) },
      },
      select: { memberId: true, chairId: true, startsAt: true, endsAt: true },
    }),
    tx.leave.findMany({
      where: {
        status: 'APPROVED',
        deletedAt: null,
        startsOn: { lte: new Date(addDays(day, 1)) },
        endsOn: { gte: new Date(addDays(day, -1)) },
      },
    }),
  ]);
  const hours = windows.map((entry) => ({
    memberId: entry.key.split(':')[0],
    siteId: entry.siteId,
    hours: Hours.parse(entry.data),
  }));
  const requested = chairs.find((chair) => chair.id === opts.internalChair);
  const internalHours =
    requested && opts.memberId
      ? hours.find(
          (row) =>
            row.hours.enabled &&
            row.memberId === opts.memberId &&
            (row.siteId === requested.siteId ||
              chairs.some(
                (chair) => chair.id === row.hours.chairId && chair.siteId === requested.siteId,
              )),
        )
      : undefined;
  const entries = opts.internalChair
    ? requested
      ? [
          {
            memberId: opts.memberId,
            hours: {
              ...internalHours?.hours,
              enabled: internalHours?.hours.enabled ?? true,
              days: internalHours?.hours.days ?? [0, 1, 2, 3, 4, 5, 6],
              start:
                internalHours?.hours.start ??
                (Object.keys(requested.site.openingHours as object).length ? '00:00' : '08:00'),
              end:
                internalHours?.hours.end ??
                (Object.keys(requested.site.openingHours as object).length ? '24:00' : '19:00'),
              minutes: internalHours?.hours.minutes ?? '30',
              chairId: requested.id,
            },
          },
        ]
      : []
    : hours;
  const slots: Slot[] = [];
  for (const entry of entries) {
    const h = entry.hours;
    const chair = chairs.find((chair) => chair.id === h.chairId);
    const doctor = doctors.find((doctor) => doctor.id === entry.memberId);
    if (
      !h.enabled ||
      !chair ||
      !doctor ||
      (doctor.role !== 'OWNER' && !doctor.assignments.some((a) => a.siteId === chair.siteId))
    )
      continue;
    const zone = chair.site.timezone;
    const siteDay = opts.at ? localDay(new Date(opts.at), zone) : day;
    const today = localDay(new Date(), zone);
    const dow = new Date(siteDay + 'T12:00:00Z').getUTCDay();
    if (!h.days.includes(dow) || siteDay < today || siteDay > addDays(today, 90)) continue;
    if (
      leaves.some(
        (leave) =>
          leave.memberId === doctor.id &&
          leave.startsOn.toISOString().slice(0, 10) <= siteDay &&
          leave.endsOn.toISOString().slice(0, 10) >= siteDay,
      )
    )
      continue;
    const siteHours = chair.site.openingHours as Record<string, string[][]>;
    const ranges = Object.keys(siteHours).length
      ? (siteHours[weekday[dow]] ?? [])
      : [[h.start, h.end]];
    const minutes = opts.minutes ?? Number(h.minutes);
    for (let t = minuteOfDay(h.start); t + minutes <= minuteOfDay(h.end); t += 15) {
      const clock =
        String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
      let instant: string;
      try {
        instant = siteInstant(siteDay, clock, zone);
      } catch {
        continue;
      }
      const start = Date.parse(instant),
        end = start + minutes * 60000;
      if (
        start < Date.now() + (opts.internalChair ? 0 : 15 * 60000) ||
        !ranges.some(([a, b]) => t >= minuteOfDay(a) && t + minutes <= minuteOfDay(b))
      )
        continue;
      if (
        appts.some(
          (row) =>
            (row.memberId === doctor.id || row.chairId === chair.id) &&
            overlaps({ start, end }, { start: +row.startsAt, end: +row.endsAt }),
        )
      )
        continue;
      slots.push({
        memberId: doctor.id,
        chairId: chair.id,
        doctor: doctor.user.fullName,
        site: chair.site.name,
        siteId: chair.siteId,
        timezone: zone,
        startsAt: new Date(start).toISOString(),
        minutes,
      });
    }
  }
  const hidden = await tx.$queryRaw<
    { idx: number }[]
  >`SELECT ordinality::int-1 AS idx FROM jsonb_array_elements(${JSON.stringify(slots)}::jsonb) WITH ORDINALITY AS candidate(slot,ordinality) WHERE busy_in_other_branch((slot->>'memberId')::uuid,(slot->>'startsAt')::timestamptz,(slot->>'startsAt')::timestamptz+make_interval(mins=>(slot->>'minutes')::int),${opts.excludeId ?? null}::uuid)`;
  const occupied = new Set(hidden.map((row) => row.idx));
  return slots
    .filter((_, index) => !occupied.has(index))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.doctor.localeCompare(b.doctor));
}
