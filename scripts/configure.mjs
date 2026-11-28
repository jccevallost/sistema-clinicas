// pnpm run configure — genera la configuración local (idempotente, nunca sobrescribe secretos, nunca los imprime).
//   .env (raíz)       secretos de infraestructura que usa infra/docker/docker-compose.yml
//   apps/api/.env     configuración de la API (el worker la reutiliza)
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const secret = (n = 24) => randomBytes(n).toString('hex');
const parse = (f) =>
  existsSync(f)
    ? Object.fromEntries(
        readFileSync(f, 'utf8')
          .split('\n')
          .filter((l) => l && !l.startsWith('#') && l.includes('='))
          .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
      )
    : {};

const rootEnv = '.env';
if (!existsSync(rootEnv)) writeFileSync(rootEnv, '', { mode: 0o600 });
const root = parse(rootEnv);
const add = [
  'POSTGRES_PASSWORD',
  'REDIS_PASSWORD',
  'S3_ROOT_PASSWORD',
  'DENTAL_OWNER_PASSWORD',
  'DENTAL_APP_PASSWORD',
]
  .filter((k) => !root[k])
  .map((k) => `${k}=${secret()}`);
if (add.length) {
  const raw = readFileSync(rootEnv, 'utf8');
  appendFileSync(rootEnv, (raw && !raw.endsWith('\n') ? '\n' : '') + add.join('\n') + '\n');
}
const env = parse(rootEnv);

const apiEnv = 'apps/api/.env';
if (existsSync(apiEnv)) {
  if (!parse(apiEnv).BOOKING_LINK_SECRET)
    appendFileSync(apiEnv, '\nBOOKING_LINK_SECRET=' + secret(32) + '\n');
  console.log('Configuración local disponible.');
} else {
  const pg = (user, pass, db) => `postgresql://${user}:${pass}@127.0.0.1:55432/${db}`;
  writeFileSync(
    apiEnv,
    [
      '# Generado por pnpm run configure — solo para este equipo. No publicar.',
      'NODE_ENV=development',
      'PORT=3100',
      'APP_TIMEZONE=America/Guayaquil',
      'DEPLOYMENT_MODE=saas',
      `DATABASE_URL=${pg('dental_app', env.DENTAL_APP_PASSWORD, 'dental')}`,
      `DATABASE_OWNER_URL=${pg('dental_owner', env.DENTAL_OWNER_PASSWORD, 'dental')}`,
      `SHADOW_DATABASE_URL=${pg('dental_owner', env.DENTAL_OWNER_PASSWORD, 'dental_shadow')}`,
      `TEST_DATABASE_URL=${pg('dental_app', env.DENTAL_APP_PASSWORD, 'dental_test')}`,
      `TEST_DATABASE_OWNER_URL=${pg('dental_owner', env.DENTAL_OWNER_PASSWORD, 'dental_test')}`,
      `REDIS_URL=redis://:${env.REDIS_PASSWORD}@127.0.0.1:56379/0`,
      'S3_ENDPOINT=http://127.0.0.1:59000',
      'S3_REGION=us-east-1',
      'S3_BUCKET=dental-dev',
      'S3_ACCESS_KEY=dental',
      `S3_SECRET_KEY=${env.S3_ROOT_PASSWORD}`,
      'SMTP_URL=smtp://127.0.0.1:51025',
      `BOOKING_LINK_SECRET=${secret(32)}`,
      `JWT_SECRET=${secret(32)}`,
      'JWT_ACCESS_TTL_SECONDS=900',
      'REFRESH_TTL_DAYS=30',
      'SESSION_IDLE_MINUTES=30',
      'LOGIN_MAX_ATTEMPTS=5',
      'LOGIN_LOCK_MINUTES=15',
      '# 2FA obligatorio para el Dueño: apagado por ahora (D-053). Cambiar a true para exigirlo.',
      'OWNER_2FA_REQUIRED=false',
      '# En local se usa HTTP; en producción debe ser true.',
      'COOKIE_SECURE=false',
      `FIELD_ENCRYPTION_KEY=${secret(32)}`,
      '# Integraciones (docs/DECISIONES.md): WhatsApp aún no implementado; tarjeta simulada; Deuna real con credenciales.',
      'WHATSAPP_PROVIDER=simulator',
      'PAYMENT_PROVIDER=simulator',
      'INVOICING_PROVIDER=simulator',
      'LLM_PROVIDER=disabled',
      'QR_PAYMENT_PROVIDER=simulator',
      'DEUNA_ENV=sandbox',
      'DEUNA_PRIVATE_KEY=',
      'DEUNA_PUBLIC_KEY=',
      'DEUNA_STORE_CODE=',
      'DEUNA_PAYMENT_METHOD=voucher',
      'DEUNA_PROCESSOR=deuna_wallet',
      '',
    ].join('\n'),
    { mode: 0o600 },
  );
  console.log('apps/api/.env creado (no se imprimen secretos).');
}
