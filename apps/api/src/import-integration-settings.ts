import { parseEnv, isDeepStrictEqual } from 'node:util';
import { readFile, writeFile, rename, unlink, stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { decryptField, encryptField } from './common/security/tokens';
import { integrationKeys, integrationFields } from './common/config/integration-fields';

// Run with the services stopped. Commit ciphertext before removing the original entries.
async function main() {
  const slug = process.argv[2];
  if (!slug) throw new Error('Indique el identificador de la clínica.');
  const path = '.env';
  const raw = await readFile(path, 'utf8'),
    env = parseEnv(raw);
  const names = new Set([...integrationKeys, 'CHANNEL_CLINIC_ID']);
  if (!Object.keys(env).some((key) => names.has(key))) {
    console.log('No hay parámetros antiguos pendientes.');
    return;
  }
  const values = Object.fromEntries(
    Object.entries(env).filter(([key, value]) => integrationKeys.includes(key) && value !== ''),
  );
  const validated = integrationFields.safeParse(values);
  if (!validated.success)
    throw new Error(
      'Revise estos parámetros antes de importar: ' +
        validated.error.issues.map((i) => i.path.join('.')).join(', '),
    );
  const clean = raw.replace(
    /^[ \t]*(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_]*)[ \t]*=[ \t]*(?:"(?:[^"\\]|\\.)*"|'[^']*'|[^\r\n]*)(?:[ \t]*#[^\r\n]*)?[ \t]*\r?\n?/gm,
    (line, key: string) => (names.has(key) ? '' : line),
  );
  const remaining = Object.fromEntries(Object.entries(env).filter(([key]) => !names.has(key)));
  if (!isDeepStrictEqual({ ...parseEnv(clean) }, remaining))
    throw new Error('El formato del archivo requiere migración manual.');
  const key = env.FIELD_ENCRYPTION_KEY;
  if (!key || !/^[a-f0-9]{64}$/i.test(key)) throw new Error('Falta la clave maestra.');
  const db = new Client({ connectionString: env.DATABASE_OWNER_URL });
  await db.connect();
  try {
    await db.query('BEGIN');
    const clinic = (
      await db.query("SELECT id FROM clinics WHERE slug=$1 AND status='ACTIVE' FOR UPDATE", [slug])
    ).rows[0];
    if (!clinic || (env.CHANNEL_CLINIC_ID && clinic.id !== env.CHANNEL_CLINIC_ID))
      throw new Error('El destino no coincide con la clínica configurada.');
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('integrations:' || $1,0))", [
      clinic.id,
    ]);
    const old = (
      await db.query('SELECT encrypted FROM integration_settings WHERE clinic_id=$1', [clinic.id])
    ).rows[0];
    if (old) {
      const stored = JSON.parse(decryptField(old.encrypted, key));
      if (!Object.entries(values).every(([name, value]) => stored[name] === value))
        throw new Error(
          'La clínica ya tiene parámetros distintos. Revise las dos configuraciones.',
        );
    } else {
      await db.query(
        'INSERT INTO integration_settings(clinic_id,encrypted,updated_at) VALUES($1,$2,now())',
        [clinic.id, encryptField(JSON.stringify(values), key)],
      );
    }
    await db.query('COMMIT');
    if ((await readFile(path, 'utf8')) !== raw)
      throw new Error('El archivo cambió durante la importación. Revíselo y repita la operación.');
    const tmp = path + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(tmp, clean, { flag: 'wx', mode: (await stat(path)).mode & 0o600 });
      await rename(tmp, path);
    } finally {
      await unlink(tmp).catch(() => undefined);
    }
    console.log('Integraciones cifradas en la clínica y retiradas del archivo de entorno.');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    await db.end();
  }
}
void main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Error durante la migración.');
  process.exitCode = 1;
});
