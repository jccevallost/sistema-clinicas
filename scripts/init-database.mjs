// pnpm db:init — crea roles y bases de la plataforma en el PostgreSQL de infra/docker y aplica migraciones.
// Usa el superusuario del contenedor (dental_admin) SOLO para crear roles y bases. No toca la base `prototipo`.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const pg = require('pg');
const parse = (f) =>
  Object.fromEntries(
    readFileSync(f, 'utf8')
      .split('\n')
      .filter((l) => l && !l.startsWith('#') && l.includes('='))
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
  );
const root = parse('.env');
const api = parse('apps/api/.env');

const admin = new pg.Client({
  connectionString: `postgresql://dental_admin:${encodeURIComponent(root.POSTGRES_PASSWORD)}@127.0.0.1:55432/postgres`,
});
await admin.connect();
const q = (sql, params) => admin.query(sql, params);
const ident = (s) => '"' + s.replace(/"/g, '""') + '"';
const lit = (s) => "'" + s.replace(/'/g, "''") + "'";
async function role(name, password, extra) {
  const exists = (await q('SELECT 1 FROM pg_roles WHERE rolname=$1', [name])).rowCount;
  await q(
    `${exists ? 'ALTER' : 'CREATE'} ROLE ${ident(name)} LOGIN PASSWORD ${lit(password)} NOSUPERUSER NOBYPASSRLS ${extra}`,
  );
}
await role('dental_owner', root.DENTAL_OWNER_PASSWORD, 'CREATEDB'); // dueño de tablas y migraciones
await role('dental_app', root.DENTAL_APP_PASSWORD, 'NOCREATEDB'); // API y worker: sujeto a RLS
for (const db of ['dental', 'dental_test', 'dental_shadow']) {
  if (!(await q('SELECT 1 FROM pg_database WHERE datname=$1', [db])).rowCount) {
    await q(`CREATE DATABASE ${ident(db)} OWNER dental_owner`);
    console.log(`Base ${db} creada.`);
  }
}
await admin.end();

for (const [label, url] of [
  ['dental', api.DATABASE_OWNER_URL],
  ['dental_test', api.TEST_DATABASE_OWNER_URL],
]) {
  execFileSync('pnpm', ['--filter', '@dental/api', 'exec', 'prisma', 'migrate', 'deploy'], {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_OWNER_URL: url },
  });
  console.log(`Migraciones aplicadas en ${label}.`);
}
