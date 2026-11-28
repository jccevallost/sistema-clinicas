/** Catálogo de eventos de dominio (prompt §3.5). Se publican por el outbox; nunca se accede a tablas de otro módulo. */
export const DOMAIN_EVENTS = [
  'appointment.created',
  'appointment.confirmed',
  'appointment.checked_in',
  'appointment.completed',
  'appointment.no_show',
  'appointment.cancelled',
  'appointment.rescheduled',
  'procedure.performed',
  'quote.sent',
  'quote.opened',
  'quote.accepted',
  'quote.expired',
  'phase.completed',
  'phase.stalled',
  'phase.handoff_requested',
  'phase.handoff_acknowledged',
  'interconsult.requested',
  'interconsult.answered',
  'interconsult.overdue',
  'referral.sent',
  'referral.report_received',
  'referral.patient_not_returned',
  'protocol.step_due',
  'protocol.patient_replied',
  'lab_order.sent',
  'lab_order.due_soon',
  'lab_order.late',
  'lab_order.received',
  'lab_order.remake',
  'payment.received',
  'payment.failed',
  'payment.reconciled',
  'installment.due',
  'installment.overdue',
  'invoice.authorized',
  'invoice.rejected',
  'membership.renewed',
  'membership.lapsed',
  'lot.recall_flagged',
  'kit.used',
  'survey.answered',
  'lead.created',
  'lead.stage_changed',
  'message.delivered',
  'message.read',
  'message.failed',
  'message.opt_out',
  // Fase 0 (identidad y tenancy)
  'patient.created',
  'membership.created',
  'clinic.module_changed',
] as const;
export type DomainEventType = (typeof DOMAIN_EVENTS)[number];
export const isDomainEvent = (t: string): t is DomainEventType =>
  (DOMAIN_EVENTS as readonly string[]).includes(t);

/** Colas BullMQ (prompt §3.6). Todas idempotentes, con backoff exponencial y dead-letter. */
export const QUEUES = [
  'messaging.send',
  'messaging.webhook',
  'protocols.schedule',
  'protocols.execute',
  'tasks.rules',
  'tasks.escalate',
  'billing.recurring',
  'billing.reconcile',
  'invoicing.emit',
  'ai.summaries',
  'ai.chatbot',
  'reports.daily_owner',
  'pdf.render',
  'portability.export',
  'portability.import',
  // Fase 0: entrada genérica de eventos del outbox y cola de fallidos.
  'domain.events',
  'dead_letter',
] as const;
export type QueueName = (typeof QUEUES)[number];

/** Nombre de cola compatible con Redis/BullMQ (sin puntos ni dos puntos ambiguos). */
export const queueKey = (q: QueueName) => q.replace(/\./g, '-');

/** Qué colas reciben cada evento. Fase 0: todo va a `domain.events`; las fases siguientes agregan rutas. */
export const EVENT_ROUTES: Partial<Record<DomainEventType, QueueName[]>> = {
  'procedure.performed': ['protocols.schedule', 'tasks.rules'],
  'message.opt_out': ['protocols.schedule', 'messaging.send'],
};
export const routeEvent = (t: DomainEventType): QueueName[] => EVENT_ROUTES[t] ?? ['domain.events'];

export const DEFAULT_JOB_OPTIONS = {
  attempts: 5,
  backoff: { type: 'exponential' as const, delay: 5_000 },
  removeOnComplete: 1000,
  removeOnFail: false,
};
