import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const apiEnv = Object.fromEntries(
  readFileSync(join(ROOT, 'apps/api/.env'), 'utf8')
    .split('\n')
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
export const FIXTURE = join(ROOT, '.local', 'e2e-fixture.json');
export const API_PORT = 3101;
export const WEB_PORT = 5180;
