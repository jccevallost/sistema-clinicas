import { AppointmentData, LeaveData, QuoteData } from '@dental/shared';
import { AppError } from '../../../common/http/app-error';
import type { Tx } from '../../../common/database/prisma.service';
import { BookingService } from '../../scheduling/booking.service';
type Input = {
  clinicId: string;
  kind: string;
  data: object;
  patientId?: string | null;
  memberId?: string | null;
  createdBy?: string | null;
  siteId?: string | null;
};
type Previous = { id: string; version: number; siteId: string | null };
async function quoteSite(tx: Tx, clinicId: string) {
  const rows = await tx.$queryRaw<
    { id: string | null }[]
  >`SELECT CASE WHEN current_setting('app.site_scope',true) NOT IN ('','all','none')
    THEN current_setting('app.site_scope',true)::uuid ELSE (SELECT (array_agg(id))[1] FROM sites WHERE clinic_id=${clinicId}::uuid AND status='ACTIVE' HAVING count(*)=1) END AS id`;
  if (!rows[0]?.id)
    throw new AppError(
      400,
      'SITE_REQUIRED',
      'Seleccione la sucursal para registrar el presupuesto.',
    );
  return rows[0].id;
}
export async function writeRecord(tx: Tx, input: Input, previous?: Previous) {
  const { clinicId, kind, data, patientId, memberId, createdBy } = input;
  const update = previous ? { id: previous.id, version: previous.version } : undefined;
  const revision = { updatedBy: createdBy, version: { increment: 1 } };
  let row: { id: string };
  if (kind === 'APPOINTMENT') {
    row = await BookingService.reserve(tx, {
      clinicId,
      memberId: memberId!,
      patientId: patientId!,
      actor: createdBy ?? undefined,
      data: AppointmentData.parse(data),
      previous,
    });
  } else if (kind === 'QUOTE') {
    const { lines, validUntil, facialAssessmentId, ...body } = QuoteData.parse(data);
    const fields = {
      ...body,
      validUntil: new Date(validUntil),
      facialAssessmentId: facialAssessmentId ?? null,
    };
    row = update
      ? await tx.quote.update({ where: update, data: { ...fields, ...revision } })
      : await tx.quote.create({
          data: {
            ...fields,
            clinicId,
            memberId,
            patientId: patientId!,
            createdBy,
            siteId: input.siteId ?? (await quoteSite(tx, clinicId)),
          },
        });
    if (update) await tx.quoteLine.deleteMany({ where: { clinicId, quoteId: row.id } });
    await tx.quoteLine.createMany({
      data: lines.map(({ description, tooth, quantity, unitCents }, index) => ({
        clinicId,
        quoteId: row.id,
        position: index + 1,
        description,
        tooth,
        quantity,
        unitPrice: (unitCents / 100).toFixed(2),
      })),
    });
  } else if (kind === 'LEAVE') {
    const { startsOn, endsOn, ...rest } = LeaveData.parse(data);
    const fields = { ...rest, startsOn: new Date(startsOn), endsOn: new Date(endsOn) };
    row = update
      ? await tx.leave.update({ where: update, data: { ...fields, ...revision } })
      : await tx.leave.create({
          data: { ...fields, memberId: memberId!, clinicId, createdBy, siteId: input.siteId },
        });
  } else {
    return update
      ? tx.practiceRecord.update({ where: update, data: { data, ...revision } })
      : tx.practiceRecord.create({ data: input });
  }
  return tx.practiceTimeline.findFirstOrThrow({ where: { id: row.id, kind, clinicId } });
}
