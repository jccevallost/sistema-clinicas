import { z } from 'zod';
export const integrationFields = z
  .object({
    META_AUTH_TEMPLATE: z
      .string()
      .regex(/^[a-z0-9_]+$/)
      .optional(),
    GEMINI_VERTEX_PROJECT: z
      .string()
      .regex(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/)
      .optional(),
    GEMINI_VERTEX_REGION: z.enum(['us', 'eu']).optional(),
    AI_IMAGE_REGION_NOTE: z.string().min(3).optional(),
    AI_IMAGE_DESTINATION_COUNTRY: z.string().min(2).max(100).optional(),
    AI_IMAGE_CLINICAL_AGREEMENT_REF: z.string().trim().min(4).max(180).optional(),
    SMILE_DAILY_LIMIT: z.coerce.number().int().min(1).max(100).default(3),
    SMILE_IMAGE_USD: z.coerce.number().min(0).default(0.07392),
    WHATSAPP_PROVIDER: z.enum(['simulator', 'cloud']).default('simulator'),
    PATIENT_BOOKING_ORIGIN: z
      .url({ protocol: /^https$/ })
      .refine((v) => new URL(v).origin === v, 'Solo origen HTTPS, sin ruta')
      .optional(),
    CLINIC_WHATSAPP_TO: z
      .string()
      .regex(/^\d{8,15}$/)
      .optional(),
    META_AD_ACCOUNT_ID: z.string().regex(/^\d+$/).optional(),
    META_ADS_READ_TOKEN: z.string().optional(),
    GOOGLE_ADS_CUSTOMER_ID: z
      .string()
      .regex(/^\d{10}$/)
      .optional(),
    GOOGLE_ADS_MANAGER_ID: z
      .string()
      .regex(/^\d{10}$/)
      .optional(),
    GOOGLE_ADS_DEVELOPER_TOKEN: z.string().optional(),
    GOOGLE_ADS_CLIENT_ID: z.string().optional(),
    GOOGLE_ADS_CLIENT_SECRET: z.string().optional(),
    GOOGLE_ADS_REFRESH_TOKEN: z.string().optional(),
    GOOGLE_ADS_VERSION: z
      .string()
      .regex(/^v\d+$/)
      .default('v26'),
    TIKTOK_ADVERTISER_ID: z.string().regex(/^\d+$/).optional(),
    TIKTOK_ADS_READ_TOKEN: z.string().optional(),
    ADS_IMPORT_SECRET: z.string().min(32).optional(),
    MANYCHAT_BRIDGE_SECRET: z.string().min(32).optional(),
    META_ACCESS_TOKEN: z.string().optional(),
    META_PHONE_ID: z.string().regex(/^\d+$/).optional(),
    META_GRAPH_VERSION: z
      .string()
      .regex(/^v\d+\.\d+$/)
      .default('v27.0'),
    META_REACTIVATION_TEMPLATE: z
      .string()
      .regex(/^[a-z0-9_]+$/)
      .optional(),
    META_APPOINTMENT_TEMPLATE: z
      .string()
      .regex(/^[a-z0-9_]+$/)
      .optional(),
    APPOINTMENT_REMINDERS_AUTOSEND: z.enum(['false', 'true']).default('false'),
    META_TEMPLATE_LANGUAGE: z.string().default('es'),
    REACTIVATION_AUTOSEND: z.enum(['false', 'true']).default('false'),
    PAYMENT_PROVIDER: z.enum(['simulator']).default('simulator'),
    INVOICING_PROVIDER: z.enum(['simulator']).default('simulator'),
    LLM_PROVIDER: z.enum(['disabled', 'anthropic']).default('disabled'),
    GEMINI_IMAGE_MODEL: z.string().optional(),
    ANTHROPIC_API_KEY: z.string().optional(),
    ANTHROPIC_MODEL: z.string().optional(),
    QR_PAYMENT_PROVIDER: z.enum(['simulator', 'deuna']).default('simulator'),
    DEUNA_ENV: z.enum(['sandbox', 'production']).default('sandbox'),
    DEUNA_PRIVATE_KEY: z.string().optional(),
    DEUNA_PUBLIC_KEY: z.string().optional(),
    DEUNA_STORE_CODE: z.string().optional(),
    DEUNA_NOTIFY_URL: z.url({ protocol: /^https$/ }).optional(),
    DEUNA_PAYMENT_METHOD: z.string().default('voucher'),
    DEUNA_PROCESSOR: z.string().default('deuna_wallet'),
  })
  .strict()
  .superRefine((env, ctx) => {
    if (env.WHATSAPP_PROVIDER === 'cloud') {
      for (const key of ['PATIENT_BOOKING_ORIGIN', 'META_PHONE_ID', 'META_ACCESS_TOKEN'] as const)
        if (!env[key])
          ctx.addIssue({ code: 'custom', path: [key], message: 'Requerido para WhatsApp Cloud' });
    }
    if (
      env.WHATSAPP_PROVIDER === 'cloud' &&
      env.REACTIVATION_AUTOSEND === 'true' &&
      !env.META_REACTIVATION_TEMPLATE
    )
      ctx.addIssue({
        code: 'custom',
        path: ['META_REACTIVATION_TEMPLATE'],
        message: 'Requerida para reactivación automática',
      });
    if (
      env.WHATSAPP_PROVIDER === 'cloud' &&
      env.APPOINTMENT_REMINDERS_AUTOSEND === 'true' &&
      !env.META_APPOINTMENT_TEMPLATE
    )
      ctx.addIssue({
        code: 'custom',
        path: ['META_APPOINTMENT_TEMPLATE'],
        message: 'Requerida para recordatorios de citas',
      });
    if (env.QR_PAYMENT_PROVIDER === 'deuna') {
      for (const key of ['DEUNA_PRIVATE_KEY', 'DEUNA_PUBLIC_KEY', 'DEUNA_STORE_CODE'] as const) {
        if (!env[key])
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: 'requerido con QR_PAYMENT_PROVIDER=deuna',
          });
      }
    }
  });
export const integrationKeys = Object.keys(integrationFields.shape);
export const secretField = (key: string) =>
  /TOKEN|SECRET|PRIVATE_KEY|API_KEY|AGREEMENT_REF/.test(key);
