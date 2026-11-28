import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { changeAppointment, listAppointments } from '../../src/server/appointments';
import { pool, transaction, type Actor } from '../../src/server/db';
const env = Object.fromEntries(
  readFileSync('apps/prototype/.env.local', 'utf8')
    .trim()
    .split('\n')
    .map((line) => {
      const i = line.indexOf('=');
      return [line.slice(0, i), line.slice(i + 1)];
    }),
);
for (const key of ['DATABASE_URL', 'DATABASE_OWNER_URL']) {
  const url = new URL(env[key]);
  url.pathname = '/prototipo_test';
  process.env[key] = url.toString();
}
process.env.APP_LOG_DIR = '.local/test-logs';
const owner = new pg.Pool({ connectionString: process.env.DATABASE_OWNER_URL });
const patient: Actor = { id: 'patient-lucia', name: 'Lucía Pérez', role: 'patient' };
const staff: Actor = { id: 'staff-reception', name: 'María Fernanda Ruiz', role: 'reception' };
const input = {
  action: 'create',
  doctor: 'valeria',
  service: 'valoracion',
  date: '2026-10-30',
  time: '16:00',
};
before(() => {
  execFileSync(process.execPath, ['apps/prototype/scripts/init-database.mjs'], {
    env: { ...process.env, PROTOTIPO_TEST: '1', PROTOTIPO_RESET: '1' },
    stdio: 'pipe',
  });
});
beforeEach(async () => {
  await owner.query(
    "DELETE FROM idempotency_keys WHERE appointment_id IN(SELECT id FROM appointments WHERE id NOT IN(SELECT 'CT-'||generate_series(1001,1014)))",
  );
  await owner.query(
    "DELETE FROM appointment_events WHERE appointment_id NOT IN(SELECT 'CT-'||generate_series(1001,1014))",
  );
  await owner.query(
    "DELETE FROM appointments WHERE id NOT IN(SELECT 'CT-'||generate_series(1001,1014))",
  );
});
after(async () => {
  await pool().end();
  await owner.end();
});
test('12 envíos concurrentes: solo uno reserva y los demás reciben conflicto', async () => {
  const results = await Promise.allSettled(
    Array.from({ length: 12 }, () => changeAppointment(patient, input, randomUUID())),
  );
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  for (const result of results)
    if (result.status === 'rejected') assert.equal(result.reason.status, 409);
  const records = await owner.query(
    "SELECT id FROM appointments WHERE doctor='valeria' AND starts_at='2026-10-30T16:00:00-05:00'",
  );
  assert.equal(records.rowCount, 1);
  const events = await owner.query('SELECT id FROM appointment_events WHERE appointment_id=$1', [
    records.rows[0].id,
  ]);
  assert.equal(events.rowCount, 1);
});
test('reintentos concurrentes idempotentes producen una cita y un evento', async () => {
  const key = randomUUID();
  const results = await Promise.all(
    Array.from({ length: 6 }, () => changeAppointment(patient, input, key)),
  );
  assert.equal(new Set(results.map((r) => r.id)).size, 1);
  assert.equal(results.filter((r) => !r.replayed).length, 1);
  assert.equal(
    (await owner.query('SELECT * FROM appointment_events WHERE appointment_id=$1', [results[0].id]))
      .rowCount,
    1,
  );
  await assert.rejects(
    () => changeAppointment(patient, { ...input, time: '15:00' }, key),
    (error: any) => error.status === 409,
  );
});
test('RLS oculta otras citas y no concede acceso sin contexto', async () => {
  const records = await listAppointments(patient);
  assert.equal(records.appointments.length, 1);
  assert.equal(records.appointments[0].id, 'CT-1001');
  assert.equal((await pool().query('SELECT * FROM appointments')).rowCount, 0);
  const role = await pool().query(
    'SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user',
  );
  assert.equal(role.rows[0].rolsuper, false);
  assert.equal(role.rows[0].rolbypassrls, false);
  await assert.rejects(
    () =>
      changeAppointment(
        patient,
        { action: 'cancel', id: 'CT-1002', version: 1, reason: 'No autorizado' },
        randomUUID(),
      ),
    (error: any) => error.status === 404,
  );
  await assert.rejects(
    () =>
      changeAppointment(patient, { action: 'confirm', id: 'CT-1001', version: 1 }, randomUUID()),
    (error: any) => error.status === 403,
  );
});
test('fallo al escribir auditoría revierte también la reprogramación', async () => {
  const created = await changeAppointment(patient, input, randomUUID());
  const before = (await owner.query('SELECT * FROM appointments WHERE id=$1', [created.id]))
    .rows[0];
  await owner.query(
    "ALTER TABLE appointment_events ADD CONSTRAINT test_audit_failure CHECK(reason <> 'force audit failure') NOT VALID",
  );
  try {
    await assert.rejects(() =>
      changeAppointment(
        patient,
        {
          ...input,
          action: 'reschedule',
          id: created.id,
          version: 1,
          date: '2026-10-29',
          reason: 'force audit failure',
        },
        randomUUID(),
      ),
    );
  } finally {
    await owner.query('ALTER TABLE appointment_events DROP CONSTRAINT test_audit_failure');
  }
  const after = (await owner.query('SELECT * FROM appointments WHERE id=$1', [created.id])).rows[0];
  assert.equal(after.starts_at.toISOString(), before.starts_at.toISOString());
  assert.equal(after.version, before.version);
  assert.equal(
    (await owner.query('SELECT * FROM appointment_events WHERE appointment_id=$1', [created.id]))
      .rowCount,
    1,
  );
});
test('conflicto al mover conserva la reserva anterior y control de versión rechaza cambios antiguos', async () => {
  const created = await changeAppointment(patient, input, randomUUID());
  await assert.rejects(
    () =>
      changeAppointment(
        patient,
        {
          ...input,
          action: 'reschedule',
          id: created.id,
          version: 1,
          date: '2026-10-27',
          time: '10:00',
          reason: 'Mover al martes',
        },
        randomUUID(),
      ),
    (error: any) => error.status === 409,
  );
  const current = (await owner.query('SELECT * FROM appointments WHERE id=$1', [created.id]))
    .rows[0];
  assert.equal(current.version, 1);
  await changeAppointment(staff, { action: 'confirm', id: created.id, version: 1 }, randomUUID());
  await assert.rejects(
    () =>
      changeAppointment(
        patient,
        { action: 'cancel', id: created.id, version: 1, reason: 'Solicitud antigua' },
        randomUUID(),
      ),
    (error: any) => error.status === 409,
  );
});
test('la BD protege intervalos solapados y cancelar libera el horario', async () => {
  const created = await changeAppointment(patient, { ...input, service: 'limpieza' }, randomUUID());
  await assert.rejects(
    () =>
      transaction(patient, (client) =>
        client.query(
          "INSERT INTO appointments(patient_id,doctor,service,starts_at,ends_at,duration_minutes,status,channel) VALUES('patient-lucia','valeria','valoracion','2026-10-30T16:15:00-05:00','2026-10-30T16:45:00-05:00',30,'pending','Web')",
        ),
      ),
    (error: any) => error.code === '23P01',
  );
  await changeAppointment(
    patient,
    { action: 'cancel', id: created.id, version: 1, reason: 'Paciente solicita otra fecha' },
    randomUUID(),
  );
  const again = await changeAppointment(patient, input, randomUUID());
  assert.notEqual(again.id, created.id);
});
