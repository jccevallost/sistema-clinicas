/** Catálogos del dominio. Los valores coinciden con los enums de Prisma (apps/api/prisma/schema.prisma). */

export const ROLES = [
  'OWNER',
  'DENTIST',
  'SPECIALIST',
  'RECEPTION',
  'ASSISTANT',
  'ACCOUNTANT',
  'LAB_EXTERNAL',
  'PATIENT',
] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  OWNER: 'Dueño / Director',
  DENTIST: 'Odontólogo',
  SPECIALIST: 'Especialista itinerante',
  RECEPTION: 'Recepción',
  ASSISTANT: 'Asistente (esterilización e inventario)',
  ACCOUNTANT: 'Contabilidad',
  LAB_EXTERNAL: 'Laboratorio externo',
  PATIENT: 'Paciente',
};

/** Módulos activables por clínica (clinic_modules.module_code). BASE es obligatorio. */
export const MODULE_CODES = ['BASE', 'COMMERCIAL', 'TRACE', 'FINANCE', 'LOYALTY'] as const;
export type ModuleCode = (typeof MODULE_CODES)[number];

export const DEPLOYMENT_MODES = ['saas', 'dedicated'] as const;
export type DeploymentMode = (typeof DEPLOYMENT_MODES)[number];

export const APPOINTMENT_STATUSES = [
  'SCHEDULED',
  'CONFIRMED',
  'CHECKED_IN',
  'IN_CHAIR',
  'COMPLETED',
  'NO_SHOW',
  'CANCELLED',
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const PHASE_STATUSES = [
  'PENDING',
  'READY',
  'IN_PROGRESS',
  'BLOCKED',
  'STALLED',
  'COMPLETED',
  'CANCELLED',
] as const;
export type PhaseStatus = (typeof PHASE_STATUSES)[number];

export const QUOTE_STATUSES = [
  'DRAFT',
  'SENT',
  'OPENED',
  'ACCEPTED',
  'REJECTED',
  'EXPIRED',
] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export const ALERT_TYPES = ['ALLERGY', 'MEDICATION', 'CONDITION', 'PREGNANCY', 'OTHER'] as const;
export type AlertType = (typeof ALERT_TYPES)[number];

export const DATA_CONSENT_KINDS = ['DATA', 'WHATSAPP', 'MARKETING', 'THIRD_PARTY_SHARE'] as const;
export type DataConsentKind = (typeof DATA_CONSENT_KINDS)[number];

export const PAYMENT_METHODS = [
  'CASH',
  'CARD',
  'LINK',
  'DEUNA_QR',
  'TRANSFER',
  'MEMBERSHIP_CREDIT',
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Transiciones de la cita (prompt §8.1.1). Reprogramar no cambia de estado: conserva el historial. */
export const APPOINTMENT_TRANSITIONS: Record<AppointmentStatus, readonly AppointmentStatus[]> = {
  SCHEDULED: ['CONFIRMED', 'CHECKED_IN', 'NO_SHOW', 'CANCELLED'],
  CONFIRMED: ['CHECKED_IN', 'NO_SHOW', 'CANCELLED'],
  CHECKED_IN: ['IN_CHAIR', 'CANCELLED'],
  IN_CHAIR: ['COMPLETED'],
  COMPLETED: [],
  NO_SHOW: [],
  CANCELLED: [],
};

export const canTransitionAppointment = (from: AppointmentStatus, to: AppointmentStatus) =>
  APPOINTMENT_TRANSITIONS[from].includes(to);
