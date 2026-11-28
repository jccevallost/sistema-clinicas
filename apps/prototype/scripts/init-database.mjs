import { readFileSync } from 'node:fs';
import { randomBytes, scryptSync, randomUUID } from 'node:crypto';
import pg from 'pg';
const env = Object.fromEntries(
  readFileSync('apps/prototype/.env.local', 'utf8')
    .trim()
    .split('\n')
    .map((line) => {
      const i = line.indexOf('=');
      return [line.slice(0, i), line.slice(i + 1)];
    }),
);
const { Pool } = pg;
if (process.env.PROTOTIPO_TEST === '1') {
  const bootstrap = new Pool({ connectionString: env.DATABASE_OWNER_URL });
  if (!(await bootstrap.query("SELECT 1 FROM pg_database WHERE datname='prototipo_test'")).rowCount)
    await bootstrap.query('CREATE DATABASE prototipo_test');
  await bootstrap.end();
  for (const key of ['DATABASE_URL', 'DATABASE_OWNER_URL']) {
    const url = new URL(env[key]);
    url.pathname = '/prototipo_test';
    env[key] = url.toString();
  }
}
const pool = new Pool({ connectionString: env.DATABASE_OWNER_URL });
const access = JSON.parse(readFileSync('.local/access.json', 'utf8'));
const hash = (password) => {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
};
const quote = (value) => `'${value.replaceAll("'", "''")}'`;
const client = await pool.connect();
try {
  await client.query('BEGIN');
  if (
    process.env.PROTOTIPO_TEST === '1' &&
    process.env.PROTOTIPO_RESET === '1' &&
    (await client.query("SELECT to_regclass('public.users') AS table_name")).rows[0].table_name
  ) {
    await client.query(
      'TRUNCATE appointment_events,idempotency_keys,appointments,staff_requests,sessions,patients,users,rate_limits RESTART IDENTITY CASCADE',
    );
    await client.query('ALTER SEQUENCE appointment_numbers RESTART WITH 1015');
  }
  await client.query(
    `DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prototipo_app') THEN CREATE ROLE prototipo_app LOGIN NOSUPERUSER NOBYPASSRLS; END IF; END $$`,
  );
  await client.query(
    `ALTER ROLE prototipo_app PASSWORD ${quote(decodeURIComponent(new URL(env.DATABASE_URL).password))}`,
  );
  await client.query(readFileSync('apps/prototype/database/schema.sql', 'utf8'));
  for (const [id, email, name, role, password] of [
    ['patient-lucia', access.patient.email, 'Lucía Pérez', 'patient', access.patient.password],
    [
      'staff-reception',
      access.admin.email,
      'María Fernanda Ruiz',
      'reception',
      access.admin.password,
    ],
  ]) {
    await client.query(
      'INSERT INTO users(id,email,name,role,password_hash) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO NOTHING',
      [id, email, name, role, hash(password)],
    );
  }
  for (const [id, duration] of [
    ['valoracion', 30],
    ['limpieza', 60],
    ['ortodoncia', 45],
  ])
    await client.query('INSERT INTO services VALUES($1,$2) ON CONFLICT DO NOTHING', [id, duration]);
  for (const id of ['valeria', 'andres', 'camila'])
    await client.query('INSERT INTO practitioners VALUES($1) ON CONFLICT DO NOTHING', [id]);
  for (const [doctor, service] of [
    ['valeria', 'valoracion'],
    ['valeria', 'limpieza'],
    ['andres', 'valoracion'],
    ['andres', 'limpieza'],
    ['camila', 'ortodoncia'],
  ])
    await client.query('INSERT INTO practitioner_services VALUES($1,$2) ON CONFLICT DO NOTHING', [
      doctor,
      service,
    ]);
  const names = [
    'Lucía Pérez',
    'Mateo Pérez',
    'José López',
    'Sofía Andrade',
    'Daniela Vargas',
    'Carlos Mendoza',
    'Ana Torres',
    'Diego Romero',
    'Valentina Castro',
    'Jorge Salazar',
    'Gabriela Flores',
    'Luis Herrera',
    'Camila Morales',
    'Andrés Paredes',
  ];
  for (let i = 0; i < names.length; i++) {
    const patient = i === 0 ? 'patient-lucia' : `patient-${i + 1}`;
    await client.query(
      'INSERT INTO patients(id,name,user_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
      [patient, names[i], i === 0 ? 'patient-lucia' : null],
    );
    const doctor = ['valeria', 'andres', 'camila'][i % 3];
    const service = doctor === 'camila' ? 'ortodoncia' : i % 2 ? 'limpieza' : 'valoracion';
    const duration = service === 'ortodoncia' ? 45 : service === 'limpieza' ? 60 : 30;
    const date = ['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30'][
      Math.floor(i / 3)
    ];
    const time = ['09:00', '10:00', '11:00', '14:00', '15:00'][Math.floor(i / 3)];
    const start = `${date}T${time}:00-05:00`;
    const id = `CT-${1001 + i}`;
    const status = i % 5 === 0 ? 'confirmed' : i === 13 ? 'cancelled' : 'pending';
    const inserted = await client.query(
      `INSERT INTO appointments(id,patient_id,doctor,service,starts_at,ends_at,duration_minutes,status,channel) VALUES($1,$2,$3,$4,$5,$5::timestamptz+$6*interval '1 minute',$6,$7,$8) ON CONFLICT(id) DO NOTHING RETURNING *`,
      [id, patient, doctor, service, start, duration, status, i % 2 ? 'Teléfono' : 'Web'],
    );
    if (inserted.rowCount)
      await client.query(
        'INSERT INTO appointment_events(id,appointment_id,actor_id,action,reason,after_data) VALUES($1,$2,$3,$4,$5,$6)',
        [
          randomUUID(),
          id,
          'staff-reception',
          'created',
          status === 'cancelled'
            ? 'Paciente solicita atención en otra fecha.'
            : 'Cita registrada en agenda.',
          JSON.stringify(inserted.rows[0]),
        ],
      );
  }
  await client.query(
    "INSERT INTO staff_requests(id,doctor,starts_on,ends_on,reason,status) VALUES('PER-001','valeria','2026-11-09','2026-11-13','Solicitud de vacaciones anuales.','pending') ON CONFLICT DO NOTHING",
  );
  await client.query('COMMIT');
  console.log(
    'PostgreSQL inicializado: 14 citas, cuentas, RLS, auditoría y restricción contra solapamientos.',
  );
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  client.release();
  await pool.end();
}
