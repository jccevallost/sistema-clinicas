import { z } from 'zod';

/** Configuración validada al arrancar (prompt §19). Si falta algo, el proceso no inicia y dice qué falta. */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().default(3100),
    APP_TIMEZONE: z.literal('America/Guayaquil').default('America/Guayaquil'),
    /** saas = varias clínicas; dedicated = instancia propia de una clínica (§3.4, §15). */
    DEPLOYMENT_MODE: z.enum(['saas', 'dedicated']).default('saas'),
    DATABASE_URL: z.url(),
    REDIS_URL: z.url(),
    S3_ENDPOINT: z.url(),
    S3_REGION: z.string(),
    S3_BUCKET: z.string(),
    S3_ACCESS_KEY: z.string(),
    S3_SECRET_KEY: z.string().min(16),
    BOOKING_LINK_SECRET: z.string().min(32),
    PATIENT_FILE_QUOTA_BYTES: z.coerce
      .number()
      .int()
      .min(1)
      .default(128 * 1024 * 1024),
    CLAMAV_HOST: z.string().min(1).optional(),
    CLAMAV_PORT: z.coerce.number().int().min(1).max(65535).default(3310),
    META_AUTH_TEMPLATE: z
      .string()
      .regex(/^[a-z0-9_]+$/)
      .optional(),
    GEMINI_VERTEX_PROJECT: z
      .string()
      .regex(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/)
      .optional(),
    GEMINI_VERTEX_REGION: z
      .string()
      .regex(/^[a-z]+-[a-z]+[0-9]+$/)
      .optional(),
    AI_IMAGE_REGION_NOTE: z.string().min(3).optional(),
    AI_IMAGE_DESTINATION_COUNTRY: z.string().min(2).max(100).optional(),
    SMILE_DAILY_LIMIT: z.coerce.number().int().min(1).max(100).default(3),
    SMILE_IMAGE_USD: z.coerce.number().min(0).default(0.067),
    JWT_SECRET: z.string().min(32),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    /** Cierre por inactividad del panel clínico (§5). Cada clínica puede ajustarlo en settings.sessionIdleMinutes. */
    SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).max(480).default(30),
    LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(3).max(20).default(5),
    LOGIN_LOCK_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
    /** 2FA obligatorio para el Dueño (§4). Apagado por ahora a pedido de New Era (D-053); el 2FA sigue disponible como opción. */
    OWNER_2FA_REQUIRED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
    COOKIE_SECURE: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),
    FIELD_ENCRYPTION_KEY: z.string().regex(/^[0-9a-f]{64}$/, '64 caracteres hexadecimales'),
    // Canales y proveedores opcionales de la clínica.
    WHATSAPP_PROVIDER: z.enum(['simulator', 'cloud']).default('simulator'),
    CHANNEL_CLINIC_ID: z.uuid().optional(),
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
    GEMINI_IMAGE_API_KEY: z.string().optional(),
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
  .superRefine((env, ctx) => {
    if (env.BOOKING_LINK_SECRET === env.JWT_SECRET)
      ctx.addIssue({
        code: 'custom',
        path: ['BOOKING_LINK_SECRET'],
        message: 'Debe ser independiente de JWT_SECRET',
      });
    if (env.WHATSAPP_PROVIDER === 'cloud') {
      for (const key of [
        'CHANNEL_CLINIC_ID',
        'PATIENT_BOOKING_ORIGIN',
        'META_PHONE_ID',
        'META_ACCESS_TOKEN',
      ] as const)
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
    if (env.NODE_ENV === 'production' && !env.COOKIE_SECURE)
      ctx.addIssue({
        code: 'custom',
        path: ['COOKIE_SECURE'],
        message: 'debe ser true en producción',
      });
  });
export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuración inválida (ejecute pnpm run configure): ${fields}`);
  }
  return parsed.data;
}
