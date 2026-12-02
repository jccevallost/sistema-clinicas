import { APPOINTMENT_STATUSES, QUOTE_STATUSES } from '@dental/domain';
import { z } from 'zod';
import { FDI_GROUPS } from './service-catalog.js';

export const RECORD_KINDS = [
  'APPOINTMENT',
  'DENTAL',
  'ENDO',
  'REFERRAL',
  'QUOTE',
  'RECALL',
  'TRACE',
  'STAFF',
  'LEAVE',
  'PAYROLL',
] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];
const text = z.string().trim().min(1).max(1000);
const cents = z.number().int().min(0).max(100_000_000);
const fdiTeeth = new Set<number>(FDI_GROUPS.flatMap((group) => [...group.teeth]));
export const Tooth = z
  .number()
  .int()
  .refine(
    (piece) => fdiTeeth.has(piece),
    'Selecciona una pieza FDI válida de la dentición permanente o temporal.',
  );
export const Surface = z.enum(['V', 'L', 'M', 'D', 'O', 'TOTAL']);
export const DENTAL_CONDITIONS = {
  CARIES: 'Caries',
  RESTORATION: 'Restauración',
  MISSING: 'Ausente',
  CROWN: 'Corona',
  EXTRACTION: 'Extracción indicada',
  SEALANT: 'Sellante',
  FRACTURE: 'Fractura',
  IMPLANT: 'Implante',
} as const;
export const AppointmentData = z.object({
  startsAt: z.iso.datetime({ offset: true }),
  minutes: z.number().int().min(15).max(240),
  chairId: z.uuid(),
  reason: text,
  status: z.preprocess(
    (v) => (v === 'PENDING' ? 'SCHEDULED' : v === 'ARRIVED' ? 'CHECKED_IN' : v),
    z.enum(APPOINTMENT_STATUSES),
  ),
  recallDays: z.number().int().min(0).max(730).default(0),
  notes: z.string().max(1000).default(''),
});
export const DentalData = z.object({
  tooth: Tooth,
  surface: Surface,
  condition: z.enum(
    Object.keys(DENTAL_CONDITIONS) as [
      keyof typeof DENTAL_CONDITIONS,
      ...(keyof typeof DENTAL_CONDITIONS)[],
    ],
  ),
  state: z.enum(['EXISTING', 'PLANNED', 'COMPLETED']),
  notes: z.string().max(1000).default(''),
});
export const EndoData = z.object({
  tooth: Tooth,
  diagnosis: text,
  stage: z.enum(['DIAGNOSIS', 'ACCESS', 'INSTRUMENTATION', 'OBTURATION', 'CONTROL']),
  canals: z
    .array(
      z.object({
        name: text,
        length: z.number().min(0).max(40),
        instrument: z.string().max(80),
        filled: z.boolean(),
      }),
    )
    .min(1)
    .max(6),
  notes: z.string().max(2000).default(''),
});
export const ReferralData = z.object({
  specialty: text,
  reason: text,
  priority: z.enum(['NORMAL', 'URGENT']),
  dueDate: z.iso.date(),
  status: z.enum(['REQUESTED', 'ACCEPTED', 'COMPLETED', 'CANCELLED']),
  response: z.string().max(3000).default(''),
});
export const QuoteData = z.object({
  facialAssessmentId: z.uuid().optional(),
  title: text,
  validUntil: z.iso.date(),
  status: z.preprocess((v) => (v === 'PRESENTED' ? 'SENT' : v), z.enum(QUOTE_STATUSES)),
  lines: z
    .array(
      z.object({
        description: text,
        tooth: z.preprocess(
          (value) => (value === null || value === '' ? undefined : value),
          Tooth.optional(),
        ),
        quantity: z.number().int().min(1).max(100),
        unitCents: cents,
      }),
    )
    .min(1)
    .max(100),
  notes: z.string().max(2000).default(''),
});
export const RecallData = z.object({
  reason: text,
  dueDate: z.iso.date(),
  status: z.enum(['PENDING', 'SCHEDULED', 'DISMISSED']),
  appointmentId: z.uuid().optional(),
  sourceId: z.uuid().optional(),
});
export const TraceData = z.object({
  procedure: text,
  lot: text,
  material: text,
  sterilizationCycle: text,
  expiresOn: z.iso.date(),
  tooth: Tooth.optional(),
  notes: z.string().max(2000).default(''),
});
export const StaffData = z.object({
  registry: z.string().max(80),
  contract: z.enum(['EMPLOYEE', 'SERVICES']),
  baseCents: cents,
  commissionPct: z.number().min(0).max(100),
  deductionPct: z.number().min(0).max(100),
  vacationDays: z.number().int().min(0).max(365),
  startedOn: z.iso.date(),
});
export const LeaveData = z
  .object({
    startsOn: z.iso.date(),
    endsOn: z.iso.date(),
    status: z.enum(['REQUESTED', 'APPROVED', 'REJECTED']),
    notes: z.string().max(1000).default(''),
  })
  .refine((d) => d.endsOn >= d.startsOn, 'La fecha final debe ser posterior a la inicial');
export const PayrollData = z.object({
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  baseCents: cents,
  productionCents: cents,
  commissionPct: z.number().min(0).max(100),
  commissionCents: cents,
  bonusCents: cents,
  deductionCents: cents,
  netCents: cents,
  status: z.enum(['DRAFT', 'APPROVED']),
  notes: z.string().max(1000).default(''),
});
export const PracticeSchemas = {
  APPOINTMENT: AppointmentData,
  DENTAL: DentalData,
  ENDO: EndoData,
  REFERRAL: ReferralData,
  QUOTE: QuoteData,
  RECALL: RecallData,
  TRACE: TraceData,
  STAFF: StaffData,
  LEAVE: LeaveData,
  PAYROLL: PayrollData,
};
export type PracticeData = { [K in RecordKind]: z.infer<(typeof PracticeSchemas)[K]> };
export type PracticeRecord<K extends RecordKind = RecordKind> = {
  id: string;
  kind: K;
  patientId: string | null;
  /** Presente cuando quien consulta puede ver los datos del paciente. */
  patientName?: string;
  memberId: string | null;
  data: PracticeData[K];
  version: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
};
export const RecordWrite = z.object({
  recallId: z.uuid().optional(),
  patientId: z.uuid().nullable().default(null),
  memberId: z.uuid().nullable().default(null),
  data: z.unknown(),
  version: z.number().int().positive().optional(),
});
export const quoteTotal = (lines: PracticeData['QUOTE']['lines']) =>
  lines.reduce((sum, line) => sum + line.quantity * line.unitCents, 0);
export function payrollTotals(
  baseCents: number,
  productionCents: number,
  commissionPct: number,
  bonusCents: number,
  deductionCents: number,
) {
  const commissionCents = Math.round((productionCents * commissionPct) / 100);
  return { commissionCents, netCents: baseCents + commissionCents + bonusCents - deductionCents };
}
export function addDays(day: string, days: number) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function daysInclusive(start: string, end: string) {
  return Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
}
export { localDay } from './timezone.js';
