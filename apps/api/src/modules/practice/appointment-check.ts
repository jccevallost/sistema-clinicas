import { visibleDoctors } from '../../common/tenancy/site-access';
import { localDay, type PracticeData } from '@dental/shared';
import type { Tx } from '../../common/database/prisma.service';
import { AppError } from '../../common/http/app-error';

export async function checkPracticeAppointment(
  tx: Tx,
  d: PracticeData['APPOINTMENT'],
  memberId: string,
  id?: string,
) {
  const chair = await tx.chair.findFirst({
    where: { id: d.chairId, active: true },
    select: { site: { select: { id: true, timezone: true } } },
  });
  if (!chair)
    throw new AppError(400, 'CHAIR_INVALID', 'Seleccione un sillón activo de la sucursal.');
  if (
    !(await tx.clinicMembership.findFirst({
      where: { id: memberId, active: true, ...visibleDoctors(chair.site.id) },
    }))
  )
    throw new AppError(400, 'DOCTOR_SITE', 'El profesional no está asignado a esta sucursal.');
  const zone = chair.site.timezone;
  if (['CANCELLED', 'NO_SHOW'].includes(d.status)) return;
  const start = new Date(d.startsAt).getTime();
  const end = start + d.minutes * 60000;
  if (localDay(new Date(start), zone) !== localDay(new Date(end - 1), zone))
    throw new AppError(400, 'DAY_BOUNDARY', 'La cita debe estar dentro de un mismo día.');
  if (d.status === 'COMPLETED' && start > Date.now())
    throw new AppError(400, 'FUTURE_COMPLETION', 'No puede completar una cita futura.');
  const appointments = await tx.practiceRecord.findMany({
    where: {
      kind: 'APPOINTMENT',
      deletedAt: null,
      id: { not: id },
      OR: [{ memberId }, { data: { path: ['chairId'], equals: d.chairId } }],
    },
  });
  const overlap = appointments.some((r) => {
    const a = r.data as PracticeData['APPOINTMENT'];
    const s = Date.parse(a.startsAt);
    return !['CANCELLED', 'NO_SHOW'].includes(a.status) && start < s + a.minutes * 60000 && end > s;
  });
  const [remote] = await tx.$queryRaw<
    { busy: boolean }[]
  >`SELECT busy_in_other_branch(${memberId}::uuid,${new Date(start)}::timestamptz,${new Date(end)}::timestamptz,${id ?? null}::uuid) AS busy`;
  if (overlap || remote?.busy)
    throw new AppError(
      409,
      'SCHEDULE_CONFLICT',
      'El profesional o sillón ya tiene una cita en ese horario.',
    );
  const leave = await tx.practiceRecord.findMany({
    where: { kind: 'LEAVE', memberId, deletedAt: null },
  });
  if (
    leave.some((r) => {
      const a = r.data as PracticeData['LEAVE'];
      return (
        a.status === 'APPROVED' &&
        a.startsOn <= localDay(new Date(start), zone) &&
        a.endsOn >= localDay(new Date(start), zone)
      );
    })
  )
    throw new AppError(409, 'ON_LEAVE', 'El profesional tiene vacaciones aprobadas ese día.');
}
