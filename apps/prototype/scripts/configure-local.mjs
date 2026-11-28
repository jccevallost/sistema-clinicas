import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const configPath = 'apps/prototype/.env.local';
if (existsSync(configPath)) {
  console.log('La configuración ya existe. No se sobrescribieron secretos ni accesos.');
  process.exit(0);
}
const secret = () => randomBytes(24).toString('hex');
// La contraseña del superusuario es la del .env raíz (pnpm config); solo se crea si no existe.
const rootEnv = existsSync('.env') ? readFileSync('.env', 'utf8') : '';
let owner = rootEnv.match(/^POSTGRES_PASSWORD=(.*)$/m)?.[1];
if (!owner) {
  owner = secret();
  appendFileSync('.env', `POSTGRES_PASSWORD=${owner}\n`, { mode: 0o600 });
}
const app = secret(),
  patient = secret().slice(0, 18),
  admin = secret().slice(0, 18);
mkdirSync('.local', { recursive: true });
writeFileSync(
  configPath,
  `DATABASE_URL=postgresql://prototipo_app:${app}@127.0.0.1:55432/prototipo\nDATABASE_OWNER_URL=postgresql://dental_admin:${owner}@127.0.0.1:55432/prototipo\nAPP_ORIGIN=http://127.0.0.1:3000\nSESSION_SECURE=false\nNEXT_PUBLIC_CLINIC_NAME=Clínica dental\nNEXT_PUBLIC_CLINIC_ADDRESS=Sede principal\n`,
  { mode: 0o600 },
);
writeFileSync(
  '.local/access.json',
  JSON.stringify(
    {
      patient: { email: 'lucia.perez@demo.test', password: patient },
      admin: { email: 'recepcion@demo.test', password: admin },
    },
    null,
    2,
  ),
  { mode: 0o600 },
);
writeFileSync(
  '.local/ACCESOS.md',
  `# Accesos locales del prototipo\n\nSolo para este equipo. No publicar este archivo.\n\nPaciente: http://127.0.0.1:3000/ingresar\nCorreo: lucia.perez@demo.test\nContraseña: ${patient}\n\nRecepción: http://127.0.0.1:3000/admin/ingresar\nCorreo: recepcion@demo.test\nContraseña: ${admin}\n`,
  { mode: 0o600 },
);
console.log(
  'Configuración creada. Accesos guardados en .local/ACCESOS.md (no se imprimen contraseñas).',
);
