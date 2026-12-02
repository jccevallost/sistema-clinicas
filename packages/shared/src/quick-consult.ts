import { z } from 'zod';
import { CreatePatientDto } from './dto.js';
import { AppointmentData, DentalData, EndoData, QuoteData } from './practice.js';

export const QuickConsultDto = z
  .object({
    operationId: z.uuid(),
    clinicId: z.uuid(),
    memberId: z.uuid(),
    capturedAt: z.iso.datetime(),
    patient: z.discriminatedUnion('mode', [
      z.object({ mode: z.literal('existing'), id: z.uuid() }),
      z.object({ mode: z.literal('new'), details: CreatePatientDto }),
    ]),
    note: z.string().trim().min(1).max(8000).optional(),
    quote: QuoteData.extend({ status: z.literal('DRAFT') }).optional(),
    appointment: z
      .object({
        memberId: z.uuid(),
        data: AppointmentData.extend({
          status: z.preprocess((v) => (v === 'PENDING' ? 'SCHEDULED' : v), z.literal('SCHEDULED')),
        }),
      })
      .optional(),
    /** Marcas que el presupuesto deja en el odontograma y el endodograma (planificadas). */
    chart: z
      .object({
        dental: z.array(DentalData).max(64).default([]),
        endo: z.array(EndoData).max(32).default([]),
      })
      .optional(),
  })
  .refine(
    (v) => v.patient.mode === 'new' || !!(v.note || v.quote || v.appointment),
    'Agregue una evolución, un presupuesto o una cita.',
  );

export type QuickConsultInput = z.input<typeof QuickConsultDto>;
export type QuickConsultCommand = z.output<typeof QuickConsultDto>;
export type QuickConsultReceipt = {
  patientId: string;
  noteId?: string;
  quoteId?: string;
  appointmentId?: string;
  /** Registros creados en el odontograma y el endodograma. */
  chartIds?: string[];
};
