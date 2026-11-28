import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { apiEnv, FIXTURE, ROOT } from './env';

/** Crea en dental_test una clínica propia para la prueba (con Dueña sin 2FA, recepción y especialista en 2 clínicas). */
export default async function setup() {
  const req = createRequire(`${ROOT}/apps/api/package.json`);
  const pg = req('pg');
  const { hash, Algorithm } = req('@node-rs/argon2');
  const db = new pg.Client({ connectionString: apiEnv.TEST_DATABASE_OWNER_URL });
  await db.connect();
  const tag = randomBytes(3).toString('hex');
  const password = `Visual-${randomBytes(6).toString('hex')}`;
  const ph = await hash(password, {
    algorithm: Algorithm.Argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
  const clinic = async (slug: string, name: string) =>
    (
      await db.query(
        'INSERT INTO clinics (slug, name, brand_colors, settings, updated_at) VALUES ($1, $2, \'{"primary":"#0b5fa5"}\', \'{"sessionIdleMinutes":30}\', now()) RETURNING id',
        [slug, name],
      )
    ).rows[0].id as string;
  const a = await clinic(`visual-${tag}`, 'Clínica Visual — Quito');
  const b = await clinic(`visual-b-${tag}`, 'Clínica Visual Valle');
  for (const c of [a, b]) {
    for (const m of ['BASE', 'COMMERCIAL', 'TRACE', 'FINANCE', 'LOYALTY'])
      await db.query(
        'INSERT INTO clinic_modules (clinic_id, module_code, enabled, updated_at) VALUES ($1, $2, true, now())',
        [c, m],
      );
  }
  const site = (
    await db.query(
      "INSERT INTO sites (clinic_id, name, address, updated_at) VALUES ($1, 'La Carolina', 'Av. Amazonas, Quito', now()) RETURNING id",
      [a],
    )
  ).rows[0].id;
  await db.query(
    "INSERT INTO chairs(clinic_id,site_id,name,updated_at) VALUES($1,$2,'Sillón 1',now())",
    [a, site],
  );
  const user = async (email: string, name: string) =>
    (
      await db.query(
        'INSERT INTO users (email, full_name, password_hash, updated_at) VALUES ($1, $2, $3, now()) RETURNING id',
        [email, name, ph],
      )
    ).rows[0].id as string;
  const member = (c: string, u: string, role: string) =>
    db.query(
      'INSERT INTO clinic_memberships (clinic_id, user_id, role, updated_at) VALUES ($1, $2, $3, now())',
      [c, u, role],
    );
  const emails = {
    owner: `duena-${tag}@visual.test`,
    reception: `recepcion-${tag}@visual.test`,
    specialist: `especialista-${tag}@visual.test`,
  };
  await member(a, await user(emails.owner, 'Dra. Valeria Dueña'), 'OWNER');
  await member(a, await user(emails.reception, 'Rosa Recepción'), 'RECEPTION');
  const esp = await user(emails.specialist, 'Dr. Iván Especialista');
  await member(a, esp, 'SPECIALIST');
  const second = (
    await db.query(
      "INSERT INTO sites(clinic_id,name,timezone,updated_at)VALUES($1,'Isabela','Pacific/Galapagos',now()) RETURNING id",
      [a],
    )
  ).rows[0].id;
  await db.query(
    "INSERT INTO chairs(clinic_id,site_id,name,updated_at)VALUES($1,$2,'Consultorio Isabela',now())",
    [a, second],
  );
  await db.query(
    'INSERT INTO member_sites SELECT clinic_id,id,$2 FROM clinic_memberships WHERE clinic_id=$1 AND user_id=$3',
    [a, second, esp],
  );
  const { encryptField } = req('./dist/common/security/tokens.js');
  const syntheticSettings = {
    GEMINI_VERTEX_PROJECT: 'demo-local',
    GEMINI_VERTEX_REGION: 'us',
    AI_IMAGE_DESTINATION_COUNTRY: 'Estados Unidos',
    AI_IMAGE_CLINICAL_AGREEMENT_REF: 'Prueba sintética',
    AI_IMAGE_REGION_NOTE: 'Entorno local de pruebas.',
  };
  await db.query(
    'INSERT INTO integration_settings(clinic_id,encrypted,updated_at)VALUES($1,$2,now())',
    [a, encryptField(JSON.stringify(syntheticSettings), apiEnv.FIELD_ENCRYPTION_KEY)],
  );
  await db.end();
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, JSON.stringify({ tag, password, emails, clinics: { a, b } }, null, 2), {
    mode: 0o600,
  });
}
