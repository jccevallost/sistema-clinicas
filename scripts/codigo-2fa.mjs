// pnpm demo:codigo <correo> — SOLO DESARROLLO. Muestra el código TOTP vigente de un usuario de la demo,
// para probar el inicio de sesión del Dueño sin un celular. Lee el secreto cifrado de la base local y lo
// descifra con FIELD_ENCRYPTION_KEY. Se niega a correr en producción o contra una base que no sea local.
import { createDecipheriv, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const email = (process.argv[2] ?? '').toLowerCase();
if (!email) {
  console.error('Uso: pnpm demo:codigo <correo>   (ej.: pnpm demo:codigo duena@demo.test)');
  process.exit(1);
}
const env = Object.fromEntries(
  readFileSync('apps/api/.env', 'utf8')
    .split('\n')
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
if (
  env.NODE_ENV === 'production' ||
  !/@127\.0\.0\.1:|@localhost:/.test(env.DATABASE_OWNER_URL ?? '')
) {
  console.error('Este comando solo funciona en desarrollo, contra la base local.');
  process.exit(1);
}

const pg = createRequire(new URL('../apps/api/package.json', import.meta.url))('pg');
const db = new pg.Client({ connectionString: env.DATABASE_OWNER_URL });
await db.connect();
const row = (
  await db.query('SELECT totp_secret_enc, totp_enabled FROM users WHERE email = $1', [email])
).rows[0];
await db.end();
if (!row) {
  console.error(`No existe el usuario ${email}.`);
  process.exit(1);
}
if (!row.totp_secret_enc) {
  console.error(`${email} todavía no inició la activación de 2FA (panel → Seguridad → Activar).`);
  process.exit(1);
}

const [, iv, tag, data] = row.totp_secret_enc.split('.');
const d = createDecipheriv(
  'aes-256-gcm',
  Buffer.from(env.FIELD_ENCRYPTION_KEY, 'hex'),
  Buffer.from(iv, 'base64url'),
);
d.setAuthTag(Buffer.from(tag, 'base64url'));
const secret = Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString(
  'utf8',
);

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
let bits = 0,
  value = 0;
const key = [];
for (const ch of secret) {
  value = (value << 5) | B32.indexOf(ch);
  bits += 5;
  if (bits >= 8) {
    key.push((value >>> (bits - 8)) & 255);
    bits -= 8;
  }
}
const step = Math.floor(Date.now() / 30000);
const counter = Buffer.alloc(8);
counter.writeBigUInt64BE(BigInt(step));
const h = createHmac('sha1', Buffer.from(key)).update(counter).digest();
const o = h[h.length - 1] & 0xf;
const code = ((h.readUInt32BE(o) & 0x7fffffff) % 1e6).toString().padStart(6, '0');
const left = 30 - Math.floor((Date.now() / 1000) % 30);
console.log(
  `Código para ${email}: ${code}  (vence en ${left} s${row.totp_enabled ? '' : '; 2FA aún sin confirmar'})`,
);
