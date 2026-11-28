// Test-only capture of the server simulator. The portal never returns codes over HTTP.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
const dir = fileURLToPath(new URL('../../../.local/e2e-codes/', import.meta.url));
mkdirSync(dir, { recursive: true, mode: 0o700 });
const child = spawn(process.execPath, ['dist/main.js'], {
  stdio: ['ignore', 'pipe', 'inherit'],
  env: {
    ...process.env,
    WHATSAPP_PROVIDER: 'simulator',
    NODE_ENV: 'development',
    GEMINI_VERTEX_PROJECT: 'demo-local',
    GEMINI_VERTEX_REGION: 'us',
    AI_IMAGE_DESTINATION_COUNTRY: 'Estados Unidos',
    AI_IMAGE_CLINICAL_AGREEMENT_REF: 'Prueba local con datos sintéticos',
    AI_IMAGE_REGION_NOTE: 'Entorno de prueba con datos sintéticos.',
  },
});
createInterface({ input: child.stdout }).on('line', (line) => {
  const match = line.match(/^\[Portal OTP local\] ([a-f0-9-]{36}) (\d{6})$/);
  if (match) writeFileSync(dir + match[1], match[2], { mode: 0o600 });
  else console.log(line);
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', (code) => process.exit(code ?? 0));
