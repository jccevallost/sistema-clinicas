// Rehearse upgrade and downgrade from either schema, including existing records.
// PostgreSQL rolls back both DDL and data before the connection closes.
import { readFile } from 'node:fs/promises';
import { Client } from 'pg';
const legacyRows = `SELECT id,clinic_id,site_id,kind,patient_id,member_id,version,created_at,updated_at,created_by,updated_by,deleted_at,
 CASE WHEN kind='APPOINTMENT' THEN (data-'startsAt') || jsonb_build_object('startsAt',(data->>'startsAt')::timestamptz) ELSE data END AS data
 FROM practice_records WHERE kind IN ('APPOINTMENT','QUOTE','LEAVE')`;
const client = new Client({ connectionString: process.env.DATABASE_OWNER_URL });
await client.connect();
try {
  await client.query('BEGIN');
  const {
    rows: [{ applied }],
  } = await client.query("SELECT to_regclass('appointments') IS NOT NULL AS applied");
  const oldRows = applied
    ? legacyRows.replace('FROM practice_records', 'FROM practice_timeline')
    : legacyRows;
  await client.query(
    applied
      ? 'LOCK TABLE practice_records,appointments,quotes,quote_lines,leaves IN ACCESS EXCLUSIVE MODE'
      : 'LOCK TABLE practice_records IN ACCESS EXCLUSIVE MODE',
  );
  await client.query('CREATE TEMP TABLE original ON COMMIT DROP AS ' + oldRows);
  const files = [
    '../migrations/20261128003000_typed_schedule/migration.sql',
    './20261128003000_typed_schedule.sql',
  ];
  for (const file of applied ? files.reverse() : files) {
    const sql = await readFile(new URL(file, import.meta.url), 'utf8');
    await client.query(sql.replace(/^BEGIN;\s*/, '').replace(/COMMIT;\s*$/, ''));
  }
  const count = await client.query('SELECT count(*)::int AS total FROM original');
  const result = await client.query(
    `SELECT EXISTS((TABLE original EXCEPT ${oldRows}) UNION ALL (${oldRows} EXCEPT TABLE original)) AS differs`,
  );
  if (result.rows[0].differs) throw new Error('Los datos recuperados difieren del original.');
  console.log('Ida y vuelta verificada para ' + count.rows[0].total + ' registros.');
} finally {
  await client.query('ROLLBACK');
  await client.end();
}
