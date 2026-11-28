import { isTimeZone } from '@dental/shared';
import { z } from 'zod';

/** Configuración validada al arrancar (prompt §19). Si falta algo, el proceso no inicia y dice qué falta. */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().default(3100),
    APP_TIMEZONE: z.string().refine(isTimeZone).default('America/Guayaquil'),
    /** saas = varias clínicas; dedicated = instancia propia de una clínica (§3.4, §15). */
    DEPLOYMENT_MODE: z.enum(['saas', 'dedicated']).default('dedicated'),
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
  })
  .superRefine((env, ctx) => {
    if (env.BOOKING_LINK_SECRET === env.JWT_SECRET)
      ctx.addIssue({
        code: 'custom',
        path: ['BOOKING_LINK_SECRET'],
        message: 'Debe ser independiente de JWT_SECRET',
      });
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
