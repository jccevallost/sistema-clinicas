import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildOpenApi, createApp } from './bootstrap';

/** Genera docs/openapi.json sin levantar el servidor (se versiona junto con el código). */
async function main() {
  const app = await createApp({ logger: false });
  const doc = buildOpenApi(app);
  const out = join(__dirname, '..', '..', '..', 'docs', 'openapi.json');
  mkdirSync(join(out, '..'), { recursive: true });
  writeFileSync(out, JSON.stringify(doc, null, 2) + '\n');
  await app.close();
  console.log(`OpenAPI escrito en ${out} (${Object.keys(doc.paths).length} rutas)`);
}
void main();
