/**
 * Con OWNER_2FA_REQUIRED=false (valor por defecto hoy, D-053) el Dueño entra directo y tiene todos los
 * permisos. El 2FA sigue disponible: si un usuario lo activa, el ingreso le pide el código.
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Client } from 'pg';
import request from 'supertest';
import { PERMISSIONS } from '@dental/domain';
import { hashPassword } from '../src/modules/identity/auth.service';
import { totpAt } from '../src/common/security/tokens';

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.OWNER_2FA_REQUIRED = 'false';

const PASSWORD = 'Contraseña-de-prueba-2';
const tag = randomUUID().slice(0, 8);
const clinicId = randomUUID();
const email = `owner2-${tag}@t.ec`;
let app: INestApplication;
let owner: Client;
let http: ReturnType<typeof request>;

beforeAll(async () => {
  owner = new Client({ connectionString: process.env.TEST_DATABASE_OWNER_URL });
  await owner.connect();
  await owner.query('INSERT INTO clinics (id, slug, name, updated_at) VALUES ($1, $2, $3, now())', [
    clinicId,
    `o2-${tag}`,
    'Clínica sin 2FA',
  ]);
  const u = (
    await owner.query(
      'INSERT INTO users (email, full_name, password_hash, updated_at) VALUES ($1, $2, $3, now()) RETURNING id',
      [email, 'Dueña', await hashPassword(PASSWORD)],
    )
  ).rows[0].id;
  await owner.query(
    "INSERT INTO clinic_memberships (clinic_id, user_id, role, updated_at) VALUES ($1, $2, 'OWNER', now())",
    [clinicId, u],
  );
  const { createApp } = await import('../src/bootstrap');
  app = await createApp({ logger: false });
  await app.init();
  http = request(app.getHttpServer());
});

afterAll(async () => {
  await app?.close();
  for (const t of ['refresh_tokens', 'clinic_memberships'])
    await owner.query(`DELETE FROM ${t} WHERE clinic_id = $1`, [clinicId]);
  await owner.query('DELETE FROM users WHERE email = $1', [email]);
  await owner.query('DELETE FROM clinics WHERE id = $1', [clinicId]);
  await owner.end();
});

const login = (extra: Record<string, unknown> = {}) =>
  http
    .post('/api/v1/auth/login')
    .set('X-Forwarded-For', `10.7.0.${Math.floor(Math.random() * 200) + 1}`)
    .send({ email, password: PASSWORD, ...extra });

it('el Dueño entra directo, sin restricciones y con todos los permisos', async () => {
  const res = await login();
  expect(res.status).toBe(200);
  expect(res.body.mfaPending).toBe(false);
  const me = await http
    .get('/api/v1/auth/me')
    .set({ Authorization: `Bearer ${res.body.accessToken}` });
  expect(me.body.permissions).toHaveLength(PERMISSIONS.length);
  expect(
    (await http.get('/api/v1/patients').set({ Authorization: `Bearer ${res.body.accessToken}` }))
      .status,
  ).toBe(200);
});

it('el 2FA sigue siendo opcional: si lo activa, el ingreso pide el código', async () => {
  const t = (await login()).body.accessToken as string;
  const setup = await http.post('/api/v1/auth/2fa/setup').set({ Authorization: `Bearer ${t}` });
  await http
    .post('/api/v1/auth/2fa/verify')
    .set({ Authorization: `Bearer ${t}` })
    .send({ code: totpAt(setup.body.secret) })
    .expect(200);
  expect((await login()).body.code).toBe('TOTP_REQUIRED');
  expect((await login({ totp: totpAt(setup.body.secret) })).status).toBe(200);
});
