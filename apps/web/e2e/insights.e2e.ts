import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';
import { FIXTURE, ROOT } from './env';
test('el dueño registra un comprobante y obtiene gráficos de facturación y presupuestos', async ({
  page,
}) => {
  const fx = JSON.parse(readFileSync(FIXTURE, 'utf8'));
  await page.goto('/login');
  await page.getByLabel('Correo electrónico').fill(fx.emails.owner);
  await page.getByLabel('Contraseña').fill(fx.password);
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
  await page.getByRole('link', { name: 'Operación y resultados' }).click();
  await page.getByRole('button', { name: 'Comprobantes', exact: true }).click();
  await page.getByLabel('Número de comprobante').fill('COM-' + fx.tag);
  await page.getByLabel('Tratamiento 1').fill('Implantes');
  await page.getByLabel('Importe USD 1').fill('3200');
  await page.getByLabel('Verifiqué la emisión').check();
  await page.getByRole('button', { name: 'Registrar comprobante' }).click();
  await expect(page.getByText('Comprobante registrado.')).toBeVisible();
  await page.getByRole('button', { name: 'Reportes IA', exact: true }).click();
  await page.getByRole('button', { name: 'Comparar implantes y presupuestos abiertos' }).click();
  await page.getByRole('button', { name: 'Consultar y graficar' }).click();
  const answer = page.locator('.report-answer');
  await expect(answer.locator('figure')).toHaveCount(2);
  await expect(answer.locator('figure').first()).toContainText('Facturación emitida');
  await expect(answer.locator('figure').last()).toContainText('Presupuestos sin cerrar');
  const out = join(ROOT, '.local', 'revision-clinica');
  mkdirSync(out, { recursive: true });
  await page.screenshot({ path: join(out, 'reportes-por-pregunta.png'), fullPage: true });
});
