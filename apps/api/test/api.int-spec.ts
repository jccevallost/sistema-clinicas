/**
 * Pruebas de la API completa (Nest + PostgreSQL real, base dental_test):
 * autenticación, 2FA del Dueño, rotación de refresh, bloqueo, permisos, aislamiento entre clínicas
 * a nivel de API, especialista itinerante, auditoría de lecturas clínicas y outbox.
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Client } from 'pg';
import request from 'supertest';
import { hashPassword } from '../src/modules/identity/auth.service';
import { totpAt } from '../src/common/security/tokens';

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.NODE_ENV = 'test';
// Este archivo prueba el 2FA obligatorio del Dueño (opción encendida). El caso apagado está en owner-sin-2fa.int-spec.ts.
process.env.OWNER_2FA_REQUIRED = 'true';

const PASSWORD = 'Contraseña-de-prueba-1';
const tag = randomUUID().slice(0, 8);
const ids = { A: randomUUID(), B: randomUUID() };
const emails = {
  owner: `owner-${tag}@t.ec`,
  dentist: `dent-${tag}@t.ec`,
  reception: `rec-${tag}@t.ec`,
  specialist: `esp-${tag}@t.ec`,
  locked: `lock-${tag}@t.ec`,
};
let app: INestApplication;
let owner: Client;
let http: ReturnType<typeof request>;
let ipSeq = 1;
/** Cada login sale de una IP distinta para no chocar con el límite de 10/min (que se prueba aparte). */
const ip = () => `10.0.${Math.floor(ipSeq / 250)}.${(ipSeq++ % 250) + 1}`;

async function login(email: string, extra: Record<string, unknown> = {}) {
  return http
    .post('/api/v1/auth/login')
    .set('X-Forwarded-For', ip())
    .send({ email, password: PASSWORD, ...extra });
}
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const cookieOf = (res: request.Response) =>
  ([] as string[])
    .concat(res.headers['set-cookie'] ?? [])
    .find((c) => c.startsWith('rt='))!
    .split(';')[0]!;

beforeAll(async () => {
  owner = new Client({ connectionString: process.env.TEST_DATABASE_OWNER_URL });
  await owner.connect();
  for (const [id, slug] of [
    [ids.A, `ca-${tag}`],
    [ids.B, `cb-${tag}`],
  ]) {
    await owner.query(
      'INSERT INTO clinics (id, slug, name, updated_at) VALUES ($1, $2, $3, now())',
      [id, slug, `Clínica ${slug}`],
    );
  }
  const hash = await hashPassword(PASSWORD);
  const user = async (email: string) =>
    (
      await owner.query(
        'INSERT INTO users (email, full_name, password_hash, updated_at) VALUES ($1, $2, $3, now()) RETURNING id',
        [email, email.split('@')[0], hash],
      )
    ).rows[0].id as string;
  const member = (clinic: string, userId: string, role: string) =>
    owner.query(
      'INSERT INTO clinic_memberships (clinic_id, user_id, role, updated_at) VALUES ($1, $2, $3, now())',
      [clinic, userId, role],
    );
  await member(ids.A, await user(emails.owner), 'OWNER');
  await member(ids.A, await user(emails.dentist), 'DENTIST');
  await member(ids.A, await user(emails.reception), 'RECEPTION');
  const esp = await user(emails.specialist);
  await member(ids.A, esp, 'SPECIALIST');
  await member(ids.B, esp, 'SPECIALIST');
  await member(ids.A, await user(emails.locked), 'DENTIST');
  await owner.query(
    "INSERT INTO patients (clinic_id, id_type, id_number, first_name, last_name, updated_at) VALUES ($1, 'PASAPORTE', $2, 'Paciente', 'DeB', now())",
    [ids.B, `PB${tag}`],
  );

  const { createApp } = await import('../src/bootstrap');
  app = await createApp({ logger: false });
  await app.init();
  http = request(app.getHttpServer());
});

afterAll(async () => {
  await app?.close();
  const c = [ids.A, ids.B];
  for (const t of [
    'clinical_alerts',
    'data_consents',
    'patients',
    'refresh_tokens',
    'clinic_memberships',
    'clinic_modules',
    'outbox_events',
  ])
    await owner.query(`DELETE FROM ${t} WHERE clinic_id = ANY($1)`, [c]);
  await owner.query('DELETE FROM users WHERE email LIKE $1', [`%-${tag}@t.ec`]);
  await owner.query('DELETE FROM clinics WHERE id = ANY($1)', [c]);
  await owner.end();
});

describe('autenticación', () => {
  it('rechaza credenciales inválidas con un mensaje genérico', async () => {
    const res = await http
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', ip())
      .send({ email: emails.dentist, password: 'otra' });
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: 'INVALID_CREDENTIALS', requestId: expect.any(String) });
  });

  it('bloquea la cuenta tras 5 intentos fallidos', async () => {
    for (let i = 0; i < 5; i++)
      await http
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', ip())
        .send({ email: emails.locked, password: 'mal' });
    const res = await login(emails.locked);
    expect(res.status).toBe(423);
    expect(res.body.code).toBe('ACCOUNT_LOCKED');
  });

  it('limita los intentos de login por IP', async () => {
    const same = '10.99.99.99';
    let last = 0;
    for (let i = 0; i < 11; i++)
      last = (
        await http
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', same)
          .send({ email: `nadie-${tag}@t.ec`, password: 'x' })
      ).status;
    expect(last).toBe(429);
  });

  it('valida el cuerpo y responde en español', async () => {
    const res = await http
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', ip())
      .send({ email: 'no-es-correo' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION');
    expect(res.body.fields.email).toMatch(/correo/i);
  });

  it('rota el refresh y detecta la reutilización (revoca toda la sesión)', async () => {
    const first = await login(emails.dentist);
    expect(first.status).toBe(200);
    const c1 = cookieOf(first);
    expect(String(first.headers['set-cookie'])).toMatch(/HttpOnly/i);
    const second = await http.post('/api/v1/auth/refresh').set('Cookie', c1);
    expect(second.status).toBe(200);
    const c2 = cookieOf(second);
    expect(c2).not.toBe(c1);
    const reuse = await http.post('/api/v1/auth/refresh').set('Cookie', c1);
    expect(reuse.body.code).toBe('SESSION_REVOKED');
    expect((await http.post('/api/v1/auth/refresh').set('Cookie', c2)).status).toBe(401);
  });

  it('cierra la sesión por inactividad', async () => {
    const res = await login(emails.dentist);
    await owner.query(
      "UPDATE refresh_tokens SET last_used_at = now() - interval '31 minutes' WHERE family_id = (SELECT family_id FROM refresh_tokens ORDER BY created_at DESC LIMIT 1)",
    );
    const r = await http.post('/api/v1/auth/refresh').set('Cookie', cookieOf(res));
    expect(r.body.code).toBe('SESSION_IDLE');
  });
});

describe('2FA obligatorio para el Dueño (OWNER_2FA_REQUIRED=true)', () => {
  it('sin 2FA la sesión queda limitada al enrolamiento; al activarlo, el login exige el código', async () => {
    const first = await login(emails.owner);
    expect(first.body.mfaPending).toBe(true);
    const limited = first.body.accessToken as string;
    expect((await http.get('/api/v1/patients').set(bearer(limited))).body.code).toBe(
      'MFA_ENROLLMENT_REQUIRED',
    );
    expect((await http.get('/api/v1/auth/me').set(bearer(limited))).status).toBe(200);

    const setup = await http.post('/api/v1/auth/2fa/setup').set(bearer(limited));
    expect(setup.body.otpauthUri).toMatch(/^otpauth:\/\/totp\//);
    expect(
      (await http.post('/api/v1/auth/2fa/verify').set(bearer(limited)).send({ code: '000000' }))
        .body.code,
    ).toBe('INVALID_TOTP');
    const verified = await http
      .post('/api/v1/auth/2fa/verify')
      .set(bearer(limited))
      .send({ code: totpAt(setup.body.secret) });
    expect(verified.status).toBe(200);
    expect(verified.body.mfaPending).toBe(false);
    expect((await http.get('/api/v1/patients').set(bearer(verified.body.accessToken))).status).toBe(
      200,
    );

    expect((await login(emails.owner)).body.code).toBe('TOTP_REQUIRED');
    const ok = await login(emails.owner, { totp: totpAt(setup.body.secret) });
    expect(ok.status).toBe(200);
    expect(ok.body.mfaPending).toBe(false);
  });
});

describe('pacientes, permisos y auditoría', () => {
  let dentist: string;
  let reception: string;
  let patientId: string;

  beforeAll(async () => {
    dentist = (await login(emails.dentist)).body.accessToken;
    reception = (await login(emails.reception)).body.accessToken;
  });

  it('valida la cédula ecuatoriana al crear', async () => {
    const res = await http
      .post('/api/v1/patients')
      .set(bearer(dentist))
      .send({ idType: 'CEDULA', idNumber: '1712345670', firstName: 'Ana', lastName: 'Paz' });
    expect(res.status).toBe(400);
    expect(res.body.fields.idNumber).toMatch(/verificador/);
  });

  it('crea el paciente: auditoría CREATE, evento patient.created en el outbox y consentimiento de WhatsApp', async () => {
    const res = await http.post('/api/v1/patients').set(bearer(dentist)).send({
      idType: 'CEDULA',
      idNumber: '1712345675',
      firstName: 'Ana',
      lastName: 'Paz',
      phone: '099 123 4567',
      whatsappOptIn: true,
    });
    expect(res.status).toBe(201);
    expect(res.body.phoneE164).toBe('+593991234567');
    patientId = res.body.id;
    expect(
      (
        await owner.query(
          "SELECT 1 FROM outbox_events WHERE clinic_id = $1 AND type = 'patient.created' AND payload->>'patientId' = $2",
          [ids.A, patientId],
        )
      ).rowCount,
    ).toBe(1);
    expect(
      (
        await owner.query(
          "SELECT 1 FROM audit_logs WHERE clinic_id = $1 AND action = 'CREATE' AND entity_id = $2",
          [ids.A, patientId],
        )
      ).rowCount,
    ).toBe(1);
    expect(
      (
        await owner.query(
          "SELECT 1 FROM data_consents WHERE patient_id = $1 AND kind = 'WHATSAPP' AND granted",
          [patientId],
        )
      ).rowCount,
    ).toBe(1);
  });

  it('bloquea el duplicado por cédula', async () => {
    const res = await http
      .post('/api/v1/patients')
      .set(bearer(reception))
      .send({ idType: 'CEDULA', idNumber: '1712345675', firstName: 'Otra', lastName: 'Persona' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('DUPLICATE_PATIENT');
  });

  it('busca por nombre aproximado', async () => {
    const res = await http.get('/api/v1/patients').query({ q: 'ana pas' }).set(bearer(reception));
    expect(res.body.map((p: { id: string }) => p.id)).toContain(patientId);
  });

  it('recepción ve datos demográficos pero no clínicos; la denegación queda auditada', async () => {
    expect((await http.get(`/api/v1/patients/${patientId}`).set(bearer(reception))).status).toBe(
      200,
    );
    const denied = await http.get(`/api/v1/patients/${patientId}/alerts`).set(bearer(reception));
    expect(denied.status).toBe(403);
    expect(
      (
        await owner.query(
          "SELECT 1 FROM audit_logs WHERE clinic_id = $1 AND action = 'PERMISSION_DENIED' AND entity_id = 'patient:read_clinical'",
          [ids.A],
        )
      ).rowCount,
    ).toBeGreaterThan(0);
  });

  it('cada lectura de datos clínicos queda en la auditoría', async () => {
    await http
      .post(`/api/v1/patients/${patientId}/alerts`)
      .set(bearer(dentist))
      .send({
        type: 'MEDICATION',
        code: 'ANTICOAGULANT',
        description: 'Warfarina',
        severity: 'HIGH',
      })
      .expect(201);
    const res = await http.get(`/api/v1/patients/${patientId}/alerts`).set(bearer(dentist));
    expect(res.body[0]).toMatchObject({ code: 'ANTICOAGULANT', severity: 'HIGH' });
    expect(
      (
        await owner.query(
          "SELECT 1 FROM audit_logs WHERE clinic_id = $1 AND action = 'READ' AND patient_id = $2",
          [ids.A, patientId],
        )
      ).rowCount,
    ).toBe(1);
  });

  it('la clínica A no ve al paciente de B aunque conozca su UUID (404)', async () => {
    const pb = (await owner.query('SELECT id FROM patients WHERE clinic_id = $1', [ids.B])).rows[0]
      .id;
    expect((await http.get(`/api/v1/patients/${pb}`).set(bearer(dentist))).status).toBe(404);
  });

  it('la cadena de auditoría de la clínica está íntegra', async () => {
    const t = (await login(emails.owner, { totp: undefined })).body;
    // El Dueño ya tiene 2FA; usamos al odontólogo con permiso otorgado para leer la auditoría.
    expect(t.code).toBe('TOTP_REQUIRED');
    await owner.query(
      `UPDATE clinic_memberships SET permissions_override = '{"grant":{"audit:read":{"scope":"ALL"}}}' WHERE clinic_id = $1 AND user_id = (SELECT id FROM users WHERE email = $2)`,
      [ids.A, emails.dentist],
    );
    const res = await http.get('/api/v1/audit/verify').set(bearer(dentist));
    expect(res.body).toEqual({ intact: true, problems: [] });
  });
});

describe('especialista itinerante (dos clínicas, datos aislados)', () => {
  it('un solo acceso, cambio de clínica con token nuevo y sin acceso a clínicas ajenas', async () => {
    const res = await login(emails.specialist);
    expect(res.body.clinics).toHaveLength(2);
    const otherId = res.body.clinic.id === ids.A ? ids.B : ids.A;
    const switched = await http
      .post('/api/v1/auth/switch-clinic')
      .set(bearer(res.body.accessToken))
      .send({ clinicId: otherId });
    expect(switched.status).toBe(200);
    expect(switched.body.clinic.id).toBe(otherId);
    const me = await http.get('/api/v1/auth/me').set(bearer(switched.body.accessToken));
    expect(me.body.activeClinic.id).toBe(otherId);
    // Alcance ASSIGNED: sin fases/citas asignadas (Fase 1) no ve pacientes.
    expect(
      (await http.get('/api/v1/patients').set(bearer(switched.body.accessToken))).body,
    ).toEqual([]);
    expect(
      (
        await http
          .post('/api/v1/auth/switch-clinic')
          .set(bearer(res.body.accessToken))
          .send({ clinicId: randomUUID() })
      ).status,
    ).toBe(403);
  });
});

describe('membresías', () => {
  it('una membresía desactivada pierde el acceso en la siguiente petición', async () => {
    const t = (await login(emails.reception)).body.accessToken;
    expect((await http.get('/api/v1/auth/me').set(bearer(t))).status).toBe(200);
    await owner.query(
      'UPDATE clinic_memberships SET active = false WHERE clinic_id = $1 AND user_id = (SELECT id FROM users WHERE email = $2)',
      [ids.A, emails.reception],
    );
    const r = await http.get('/api/v1/auth/me').set(bearer(t));
    expect(r.status).toBe(401);
    expect(r.body.code).toBe('MEMBERSHIP_INACTIVE');
  });

  it('un rol sin config:clinic no puede cambiar los módulos de la clínica', async () => {
    const t = (await login(emails.dentist)).body.accessToken;
    // El odontólogo no tiene config:clinic.
    expect(
      (
        await http
          .put('/api/v1/clinics/current/modules')
          .set(bearer(t))
          .send({ module: 'TRACE', enabled: false })
      ).status,
    ).toBe(403);
  });
});
