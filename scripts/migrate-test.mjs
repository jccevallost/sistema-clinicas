// Aplica únicamente las migraciones pendientes a dental_test; nunca imprime credenciales.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const file = readFileSync('apps/api/.env', 'utf8');
const line = file.split('\n').find((l) => l.startsWith('TEST_DATABASE_OWNER_URL='));
if (!line) throw new Error('Falta TEST_DATABASE_OWNER_URL');
const url = line.slice(line.indexOf('=') + 1);
if (!new URL(url).pathname.endsWith('/dental_test'))
  throw new Error('La base de pruebas debe ser dental_test');
execFileSync('pnpm', ['--filter', '@dental/api', 'exec', 'prisma', 'migrate', 'deploy'], {
  env: { ...process.env, DATABASE_OWNER_URL: url },
  stdio: 'inherit',
});
