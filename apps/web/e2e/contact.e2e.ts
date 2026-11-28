import { mkdirSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { addDays, localDay } from '@dental/shared';
import { FIXTURE, ROOT } from './env';
const fx = JSON.parse(readFileSync(FIXTURE, 'utf8'));
test('reserva de campaña desde el portal, confirmación, cambio de hora y atribución', async ({
  page,
  browser,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/login');
  await page.getByLabel('Correo electrónico').fill(fx.emails.owner);
  await page.getByLabel('Contraseña').fill(fx.password);
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
  await page.getByRole('link', { name: 'Centro de contacto', exact: true }).click();
  await page.getByRole('button', { name: 'Configurar horario' }).first().click();
  const modal = page.getByRole('dialog');
  await modal.getByLabel('Sillón asignado').selectOption({ index: 1 });
  for (const name of ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'])
    await modal.getByRole('checkbox', { name, exact: true }).check();
  await modal.getByRole('button', { name: 'Guardar disponibilidad' }).click();
  await expect(modal).toBeHidden();
  const portal = await page
    .getByRole('link', { name: 'Abrir portal del paciente' })
    .getAttribute('href');
  const patient = await browser.newPage({ viewport: { width: 390, height: 844 } });
  patient.on('pageerror', (e) => errors.push(e.message));
  try {
    await patient.goto(
      portal +
        '?day=' +
        addDays(localDay(), 8) +
        '&utm_source=tiktok&utm_id=test-e2e&utm_campaign=Implantes',
    );
    await patient.locator('.slot').first().click();
    const screenshots = ROOT + '/.local/revision-seguridad';
    mkdirSync(screenshots, { recursive: true });
    await patient.screenshot({ path: screenshots + '/portal-despues.png', fullPage: true });
    await patient.getByLabel('Nombres', { exact: true }).fill('Contacto');
    await patient.getByLabel('Apellidos').fill('Prueba');
    await patient.getByLabel('Tipo de identificación').selectOption('PASAPORTE');
    await patient.getByLabel('N.º de identificación').fill('CHAT-' + fx.tag);
    await patient.getByLabel('Teléfono registrado').fill('0991234567');
    await patient.getByLabel('Autorizo a la clínica').check();
    await patient.getByLabel('Permito asociar').check();
    const issued = patient.waitForResponse(
      (r) => r.url().endsWith('/phone') && r.request().method() === 'POST',
    );
    await patient.getByRole('button', { name: 'Recibir código por WhatsApp' }).click();
    const { challengeId } = await (await issued).json();
    await patient
      .getByLabel('Código de seis dígitos')
      .fill(readFileSync(ROOT + '/.local/e2e-codes/' + challengeId, 'utf8'));
    await patient.getByRole('button', { name: 'Verificar código' }).click();
    await expect(patient.getByText('Celular verificado', { exact: false })).toBeVisible();
    await patient.getByRole('button', { name: 'Reservar este horario' }).click();
    await patient.getByRole('button', { name: 'Confirmar asistencia' }).click();
    await expect(patient.getByText('Confirmada', { exact: true })).toBeVisible();
    await patient.getByText('Entregar un documento firmado', { exact: true }).click();
    await patient.getByLabel('Nombre del documento').fill('Autorización de prueba');
    await patient.getByLabel('Nombre del firmante').fill('Contacto Prueba');
    await patient.getByLabel('Fecha de firma').fill(localDay());
    await patient.getByLabel('PDF firmado (hasta 8 MB)').setInputFiles({
      name: 'consentimiento.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\nDocumento de prueba\n%%EOF'),
    });
    await patient.getByRole('button', { name: 'Entregar PDF a la clínica' }).click();
    await expect(patient.getByText('Documento recibido en tu ficha.')).toBeVisible();
    await patient.getByRole('button', { name: 'Buscar otra hora' }).click();
    await patient.getByLabel('Fecha de atención').fill(addDays(localDay(), 9));
    await patient.locator('.slot').last().click();
    await patient.getByRole('button', { name: 'Confirmar nuevo horario' }).click();
    await expect(patient.getByRole('button', { name: 'Buscar otra hora' })).toBeVisible();
    await page.getByRole('button', { name: 'Canales y prueba' }).click();
    await page.getByLabel('Mensaje recibido').fill('Tengo una urgencia');
    await page.getByRole('button', { name: 'Probar mensaje local' }).click();
    await expect(page.getByRole('status')).toContainText('prioritario');
    await page.getByRole('link', { name: 'Marketing y campañas' }).click();
    const row = page.getByRole('row').filter({ hasText: 'test-e2e' });
    await expect(row).toContainText('TikTok');
    expect(
      await patient.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBeTruthy();
    expect(errors).toEqual([]);
  } finally {
    await patient.close();
  }
});
