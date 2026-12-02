import { z } from 'zod';

const note = z.string().trim().min(2).max(160);
const site = z.uuid();
const common = z.object({ requestKey: z.uuid(), siteId: site });
export const MoneyMovement = common.extend({
  kind: z.enum(['CASH_IN', 'CASH_OUT']),
  day: z.iso.date(),
  label: note,
  reference: z.enum(['TREATMENT', 'CONSULT', 'SUPPLIES', 'LAB', 'STAFF', 'RENT', 'OTHER']),
  amountCents: z.number().int().min(1).max(99_999_999),
  doctorId: z.uuid().optional(),
  method: z.enum(['CASH', 'TRANSFER', 'CARD', 'OTHER']),
  patientId: z.uuid().optional(),
  treatment: note.optional(),
  directCostCents: z.number().int().min(0).max(99_999_999).optional(),
});
export const StockMovement = common.extend({
  kind: z.enum(['STOCK_IN', 'STOCK_OUT']),
  label: note,
  reference: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9._-]{0,39}$/, 'Use letras, números, guiones o puntos.'),
  quantity: z.number().int().min(1).max(999999),
  detail: note,
});
export const LabOrder = common.extend({
  label: note,
  reference: note,
  workCode: z.string().trim().min(2).max(40),
  dueOn: z.iso.date(),
});
export const TeamMessage = z.object({
  requestKey: z.uuid(),
  text: z.string().trim().min(1).max(600),
});
export const LabChange = z.object({
  version: z.number().int().positive(),
  status: z.enum(['IN_PROGRESS', 'RECEIVED', 'CANCELLED']),
});

export type OperationRow = {
  id: string;
  siteId: string | null;
  kind: string;
  day: string;
  label: string;
  reference: string;
  amountCents: number;
  units: number;
  version: number;
  createdAt: string;
  data: {
    doctorId?: string;
    method?: string;
    treatment?: string;
    directCostCents?: string;
    patientId?: string;
    lines?: { treatment: string; amountCents: number }[];
    detail?: string;
    dueOn?: string;
    status?: string;
    workCode?: string;
    author?: string;
  };
};
export type CashPoint = { day: string; income: number; expense: number };
export type SitePerformance = {
  id: string;
  name: string;
  income: number;
  expense: number;
  movements: number;
  appointments: number;
  completed: number;
  missed: number;
};
export type TreatmentContribution = { name: string; income: number; cost: number; count: number };
export type ClinicPerformance = {
  id: string;
  name: string;
  sites: SitePerformance[];
  points: CashPoint[];
  contribution: TreatmentContribution[];
  income: number;
  expense: number;
  movements: number;
  appointments: number;
  completed: number;
  missed: number;
  plansQuoted: number;
  plansAccepted: number;
  treatmentsPlanned: number;
  treatmentsDone: number;
};
export type OperationsReport = { from: string; to: string; clinics: ClinicPerformance[] };
export type StockBalance = { siteId: string; reference: string; label: string; units: number };

export const ExternalInvoice = common
  .extend({
    number: z
      .string()
      .trim()
      .toUpperCase()
      .min(3)
      .max(60)
      .regex(/^[A-Z0-9][A-Z0-9._/-]*$/, 'Revise el número del comprobante.'),
    day: z.iso.date(),
    patientId: z.uuid().optional(),
    confirmed: z.literal(true),
    lines: z
      .array(z.object({ treatment: note, amountCents: z.number().int().min(1).max(99_999_999) }))
      .min(1)
      .max(80),
  })
  .refine(
    (i) => i.lines.reduce((n, l) => n + l.amountCents, 0) <= 99_999_999,
    'El total supera el importe permitido.',
  );
export type AnalyticalChart = {
  title: string;
  unit: 'USD' | 'COUNT' | 'PERCENT';
  /** 'trend' = serie mensual en orden cronológico (se dibuja como línea). */
  shape?: 'trend';
  rows: { label: string; value: number; observations: number }[];
  detail: string;
};
export type AnalyticalAnswer = {
  question: string;
  answer: string;
  charts: AnalyticalChart[];
  source: 'indicadores' | 'indicadores + IA';
  period: string;
};
/** Hechos mensuales por sede para el tablero del dueño; el cliente los agrega según el filtro. */
export type OwnerDashboard = {
  from: string;
  to: string;
  sites: { id: string; name: string }[];
  doctors: { id: string; name: string }[];
  cash: { month: string; siteId: string; income: number; expense: number; count: number }[];
  doctorIncome: { month: string; siteId: string; doctorId: string; income: number }[];
  treatments: {
    month: string;
    siteId: string;
    treatment: string;
    income: number;
    cost: number;
    count: number;
  }[];
  appointments: { month: string; siteId: string; booked: number; missed: number }[];
};
