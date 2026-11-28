// Read-only visual review of the local demo. Credentials remain in the ignored access file.
import { readFileSync, mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
const access = readFileSync('.local/ACCESOS-PLATAFORMA.md', 'utf8');
const row = access
  .split('\n')
  .find((line) => line.includes('| OWNER |') && line.includes('duena@demo.test'));
const password = row?.match(/`([^`]+)`/)?.[1];
if (!password) throw new Error('No se encontró el acceso local de la demo.');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    locale: 'es-EC',
    timezoneId: 'America/Guayaquil',
  });
  await page.goto('http://127.0.0.1:5173', { timeout: 20000 });
  await page.getByLabel('Correo electrónico').fill('duena@demo.test');
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
  await page.getByRole('heading', { name: 'Mi día', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'La agenda de hoy', exact: false }).waitFor();
  await page.getByText('Interconsultas abiertas', { exact: true }).waitFor();
  mkdirSync('.local/revision-clinica', { recursive: true });
  await page.screenshot({ path: '.local/revision-clinica/demo-panel.png', fullPage: true });
  await page
    .getByRole('navigation', { name: 'Menú principal' })
    .getByRole('link', { name: 'Agenda', exact: true })
    .click();
  await page.getByRole('button', { name: 'Ver lista' }).waitFor();
  await page.screenshot({ path: '.local/revision-clinica/demo-agenda.png', fullPage: true });
  await page.getByRole('link', { name: 'Marketing y campañas' }).click();
  await page.getByRole('row').filter({ hasText: 'DEMO-IMP' }).waitFor();
  await page.screenshot({ path: '.local/revision-clinica/demo-marketing.png', fullPage: true });
  await page.getByRole('link', { name: 'Operación y resultados' }).click();
  await page.getByRole('button', { name: 'Reportes IA', exact: true }).click();
  await page.getByRole('button', { name: 'Comparar implantes y presupuestos abiertos' }).click();
  await page.getByRole('button', { name: 'Consultar y graficar' }).click();
  await page.locator('.report-answer figure').nth(1).waitFor();
  await page.screenshot({ path: '.local/revision-clinica/demo-reportes.png', fullPage: true });
  console.log(
    'Demo disponible en http://127.0.0.1:5173. Capturas guardadas en .local/revision-clinica.',
  );
} finally {
  await browser.close();
}
