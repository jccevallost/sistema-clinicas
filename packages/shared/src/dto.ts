import { z } from 'zod';
import { DATA_CONSENT_KINDS, MODULE_CODES, ROLES } from '@dental/domain';
import { normalizeEcuadorPhone, validateCedula, validateRuc } from './ecuador.js';

// Mensajes de validación en español en API, worker y formularios.
z.config(z.locales.es());

export const LoginDto = z.object({
  email: z.email().transform((e) => e.toLowerCase()),
  password: z.string().min(1).max(200),
  /** Código TOTP de 6 dígitos (obligatorio para el Dueño). */
  totp: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
  /** Clínica con la que iniciar; si se omite y hay varias, la respuesta pide elegir. */
  clinicId: z.uuid().optional(),
});
export type LoginDto = z.infer<typeof LoginDto>;

export const SwitchClinicDto = z.object({ clinicId: z.uuid() });
export const TotpVerifyDto = z.object({ code: z.string().regex(/^\d{6}$/) });

export const PasswordSchema = z.string().min(12, 'Mínimo 12 caracteres').max(200);

export const CreateMembershipDto = z.object({
  email: z.email().transform((e) => e.toLowerCase()),
  fullName: z.string().min(3).max(120),
  role: z.enum(ROLES).exclude(['PATIENT', 'LAB_EXTERNAL']),
  specialty: z.string().max(80).optional(),
  initialPassword: PasswordSchema.optional(),
});

export const UpdateModuleDto = z.object({
  module: z.enum(MODULE_CODES),
  enabled: z.boolean(),
  config: z.record(z.string(), z.unknown()).optional(),
});

const phone = z.string().transform((v, ctx) => {
  const p = normalizeEcuadorPhone(v);
  if (!p) {
    ctx.addIssue({ code: 'custom', message: 'Teléfono de Ecuador inválido' });
    return z.NEVER;
  }
  return p.e164;
});

const contact = z.object({
  name: z.string().min(2).max(120),
  relationship: z.string().min(2).max(80),
  phone: phone,
});
export const PatientDetailsDto = z.object({
  address: z.string().max(300).optional(),
  occupation: z.string().max(100).optional(),
  emergencyContact: contact.optional(),
  guardian: contact.extend({ idNumber: z.string().max(20).optional() }).optional(),
  insurance: z.object({ provider: z.string().max(120), policy: z.string().max(80) }).optional(),
  referralSource: z.string().max(100).optional(),
  dataOptIn: z.boolean().default(false),
});
export const UpdatePatientDto = PatientDetailsDto.extend({
  firstName: z.string().min(1).max(80),
  lastName: z.string().min(1).max(80),
  phone: phone.optional(),
  email: z.email().optional(),
});
export const CreatePatientDto = z
  .object({
    idType: z.enum(['CEDULA', 'PASAPORTE', 'RUC']),
    idNumber: z.string().min(3).max(20),
    firstName: z.string().min(1).max(80),
    lastName: z.string().min(1).max(80),
    birthDate: z.iso
      .date()
      .refine(
        (d) => d <= new Date().toISOString().slice(0, 10),
        'La fecha de nacimiento no puede ser futura',
      )
      .optional(),
    sex: z.enum(['F', 'M', 'X']).optional(),
    phone: phone.optional(),
    email: z.email().optional(),
    whatsappOptIn: z.boolean().default(false),
    marketingOptIn: z.boolean().default(false),
  })
  .extend(PatientDetailsDto.shape)
  .superRefine((p, ctx) => {
    if (p.idType === 'CEDULA') {
      const r = validateCedula(p.idNumber);
      if (!r.valid) ctx.addIssue({ code: 'custom', path: ['idNumber'], message: r.reason });
    }
    if (p.idType === 'RUC') {
      const r = validateRuc(p.idNumber, { strictSocietyChecksum: false });
      if (!r.valid) ctx.addIssue({ code: 'custom', path: ['idNumber'], message: r.reason });
    }
  });
export type CreatePatientDto = z.infer<typeof CreatePatientDto>;

export const DataConsentDto = z.object({
  kind: z.enum(DATA_CONSENT_KINDS),
  granted: z.boolean(),
  scope: z.record(z.string(), z.unknown()).optional(),
});
