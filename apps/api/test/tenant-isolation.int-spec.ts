/**
 * Regla 23.3: aislamiento total entre clínicas, garantizado por la base (RLS) y verificado en CI.
 * Contra PostgreSQL real (dental_test) con dental_app, el mismo rol que usan la API y el worker.
 * Los datos se crean con el rol dueño y se limpian al final.
 */
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';

const ownerUrl = process.env.TEST_DATABASE_OWNER_URL!;
const appUrl = process.env.TEST_DATABASE_URL!;

const A = randomUUID();
const B = randomUUID();
const userA = randomUUID();
let owner: Client;
let app: Client;
let patientA: string;
let patientB: string;

async function asClinic<T>(
  clinicId: string | null,
  run: () => Promise<T>,
  userId: string | null = null,
): Promise<T> {
  await app.query('BEGIN');
  try {
    await app.query(
      "SELECT set_config('app.clinic_id', $1, true), set_config('app.user_id', $2, true)",
      [clinicId ?? '', userId ?? ''],
    );
    const result = await run();
    await app.query('COMMIT');
    return result;
  } catch (error) {
    await app.query('ROLLBACK');
    throw error;
  }
}

const insertPatient = (clinicId: string, idNumber: string, name: string) =>
  owner.query(
    "INSERT INTO patients (clinic_id, id_type, id_number, first_name, last_name, updated_at) VALUES ($1, 'PASAPORTE', $2, $3, 'Prueba', now()) RETURNING id",
    [clinicId, idNumber, name],
  );

beforeAll(async () => {
  if (!ownerUrl || !appUrl)
    throw new Error('Faltan TEST_DATABASE_URL / TEST_DATABASE_OWNER_URL (pnpm run configure).');
  owner = new Client({ connectionString: ownerUrl });
  app = new Client({ connectionString: appUrl });
  await owner.connect();
  await app.connect();
  for (const [id, slug] of [
    [A, `a-${A.slice(0, 8)}`],
    [B, `b-${B.slice(0, 8)}`],
  ]) {
    await owner.query(
      'INSERT INTO clinics (id, slug, name, updated_at) VALUES ($1, $2, $3, now())',
      [id, slug, `Clínica ${slug}`],
    );
  }
  await owner.query(
    "INSERT INTO users (id, email, full_name, updated_at) VALUES ($1, $2, 'Dra. Prueba', now())",
    [userA, `t-${userA}@test.local`],
  );
  await owner.query(
    "INSERT INTO clinic_memberships (clinic_id, user_id, role, updated_at) VALUES ($1, $2, 'DENTIST', now())",
    [A, userA],
  );
  patientA = (await insertPatient(A, `PA-${A.slice(0, 6)}`, 'Ana')).rows[0].id;
  patientB = (await insertPatient(B, `PB-${B.slice(0, 6)}`, 'Bruno')).rows[0].id;
});

afterAll(async () => {
  for (const t of [
    'clinical_alerts',
    'data_consents',
    'patients',
    'clinic_memberships',
    'clinic_modules',
  ])
    await owner.query(`DELETE FROM ${t} WHERE clinic_id = ANY($1)`, [[A, B]]);
  await owner.query('DELETE FROM outbox_events WHERE clinic_id = ANY($1)', [[A, B]]);
  await owner.query('DELETE FROM users WHERE id = $1', [userA]);
  await owner.query('DELETE FROM clinics WHERE id = ANY($1)', [[A, B]]);
  await owner.end();
  await app.end();
});

describe('aislamiento por clínica (RLS)', () => {
  it('sin contexto de clínica no se ve ninguna fila (falla cerrada)', async () => {
    const rows = await asClinic(
      null,
      async () =>
        (await app.query('SELECT id FROM patients WHERE id = ANY($1)', [[patientA, patientB]]))
          .rows,
    );
    expect(rows).toHaveLength(0);
  });

  it('la clínica A solo ve sus pacientes, aunque pida el UUID de B', async () => {
    const rows = await asClinic(
      A,
      async () =>
        (await app.query('SELECT id FROM patients WHERE id = ANY($1)', [[patientA, patientB]]))
          .rows,
    );
    expect(rows.map((r) => r.id)).toEqual([patientA]);
  });

  it('la clínica A no puede insertar filas a nombre de B', async () => {
    await expect(
      asClinic(A, () =>
        app.query(
          "INSERT INTO patients (clinic_id, id_type, id_number, first_name, last_name, updated_at) VALUES ($1, 'PASAPORTE', 'X1', 'X', 'Y', now())",
          [B],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('la clínica A no puede modificar pacientes de B (0 filas afectadas)', async () => {
    const res = await asClinic(A, () =>
      app.query("UPDATE patients SET first_name = 'Hack' WHERE id = $1", [patientB]),
    );
    expect(res.rowCount).toBe(0);
  });

  it('la FK compuesta impide enlazar una alerta de A con un paciente de B', async () => {
    await expect(
      asClinic(A, () =>
        app.query(
          "INSERT INTO clinical_alerts (clinic_id, patient_id, type, description, updated_at) VALUES ($1, $2, 'ALLERGY', 'Látex', now())",
          [A, patientB],
        ),
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it('el usuario ve sus propias membresías en otras clínicas, no las de otros', async () => {
    const own = await asClinic(
      B,
      async () =>
        (await app.query('SELECT clinic_id FROM clinic_memberships WHERE clinic_id = $1', [A]))
          .rows,
      userA,
    );
    expect(own).toHaveLength(1);
    const others = await asClinic(
      B,
      async () =>
        (await app.query('SELECT clinic_id FROM clinic_memberships WHERE clinic_id = $1', [A]))
          .rows,
      randomUUID(),
    );
    expect(others).toHaveLength(0);
  });

  it('el rol de la aplicación no crea clínicas, no borra fichas ni lee el outbox directamente', async () => {
    await expect(
      asClinic(A, () =>
        app.query("INSERT INTO clinics (slug, name, updated_at) VALUES ('x-x', 'x', now())"),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asClinic(A, () => app.query('DELETE FROM patients WHERE id = $1', [patientA])),
    ).rejects.toThrow(/permission denied/);
    await expect(asClinic(A, () => app.query('SELECT * FROM outbox_events'))).rejects.toThrow(
      /permission denied/,
    );
  });

  it('BASE no se puede desactivar', async () => {
    await expect(
      asClinic(A, () =>
        app.query(
          "INSERT INTO clinic_modules (clinic_id, module_code, enabled, updated_at) VALUES ($1, 'BASE', false, now())",
          [A],
        ),
      ),
    ).rejects.toThrow(/clinic_modules_base_required/);
  });

  it('toda tabla de negocio con clinic_id tiene RLS activo', async () => {
    const { rows } = await owner.query(`
      SELECT DISTINCT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN information_schema.columns col ON col.table_name = c.relname AND col.table_schema = n.nspname AND col.column_name = 'clinic_id'
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity`);
    // Excepciones revisadas: tablas globales que se consultan solo por clave (hash del token, provider+external_id).
    const GLOBAL_TABLES = ['refresh_tokens', 'webhook_events'];
    expect(rows.map((r) => r.relname).filter((t) => !GLOBAL_TABLES.includes(t))).toEqual([]);
  });
});

describe('outbox', () => {
  it('el worker reclama, publica y marca eventos de cualquier clínica mediante funciones acotadas', async () => {
    await asClinic(A, () =>
      app.query(
        "INSERT INTO outbox_events (clinic_id, type, payload) VALUES ($1, 'patient.created', '{}')",
        [A],
      ),
    );
    const claimed = (
      await app.query('SELECT id, clinic_id FROM outbox_claim(500, 60)')
    ).rows.filter((r) => r.clinic_id === A);
    expect(claimed).toHaveLength(1);
    // Arrendado: un segundo reclamo inmediato no lo vuelve a entregar.
    expect(
      (await app.query('SELECT id FROM outbox_claim(500, 60)')).rows.map((r) => r.id),
    ).not.toContain(claimed[0].id);
    await app.query('SELECT outbox_mark_processed($1::uuid[])', [[claimed[0].id]]);
    expect(
      (await owner.query('SELECT processed_at FROM outbox_events WHERE id = $1', [claimed[0].id]))
        .rows[0].processed_at,
    ).not.toBeNull();
  });
});

describe('auditoría inmutable', () => {
  it('encadena hashes, verifica la cadena y bloquea UPDATE/DELETE incluso al dueño', async () => {
    await app.query('BEGIN');
    try {
      await app.query("SELECT set_config('app.clinic_id', $1, true)", [A]);
      for (const action of ['READ', 'UPDATE']) {
        await app.query(
          "INSERT INTO audit_logs (clinic_id, action, entity, entity_id) VALUES ($1, $2, 'patient', $3)",
          [A, action, patientA],
        );
      }
      const { rows } = await app.query(
        'SELECT prev_hash, hash FROM audit_logs WHERE clinic_id = $1 ORDER BY id',
        [A],
      );
      expect(rows[0].prev_hash).toBeNull();
      expect(rows[1].prev_hash).toBe(rows[0].hash);
      expect((await app.query('SELECT * FROM audit_verify_chain()')).rows).toEqual([]);
      await app.query('SAVEPOINT s');
      await expect(
        app.query("UPDATE audit_logs SET entity = 'x' WHERE clinic_id = $1", [A]),
      ).rejects.toThrow(/permission denied/);
      await app.query('ROLLBACK TO SAVEPOINT s');
    } finally {
      await app.query('ROLLBACK');
    }
    await owner.query('BEGIN');
    try {
      await owner.query(
        "INSERT INTO audit_logs (clinic_id, action, entity) VALUES (NULL, 'LOGIN', 'user')",
      );
      await expect(
        owner.query("UPDATE audit_logs SET entity = 'x' WHERE clinic_id IS NULL"),
      ).rejects.toThrow(/inmutable/);
    } finally {
      await owner.query('ROLLBACK');
    }
  });
});
