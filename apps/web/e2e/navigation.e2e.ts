import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { addDays, localDay, siteInstant } from '@dental/shared';
import { FIXTURE, ROOT } from './env';

const out = join(ROOT, '.local', 'bloque-e');
mkdirSync(out, { recursive: true });
const fx = JSON.parse(readFileSync(FIXTURE, 'utf8'));

test('navegación por rol, búsqueda con teclado, modo oscuro y menú móvil', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Correo electrónico').fill(fx.emails.reception);
  await page.getByLabel('Contraseña').fill(fx.password);
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Mi día', exact: true })).toBeVisible();
  await page.getByRole('link', { name: /Pacientes en directorio/ }).click();
  await expect(page).toHaveURL(/\/pacientes$/);
  await page
    .getByRole('navigation', { name: 'Menú principal' })
    .getByRole('link', { name: 'Mi día', exact: true })
    .click();
  const desktop = page.getByRole('navigation', { name: 'Menú principal' });
  expect((await desktop.getByRole('link').allTextContents()).slice(2, 6)).toEqual([
    'Agenda',
    'Pacientes',
    'Bandeja',
    'Cobros',
  ]);
  const { accessToken } = await (await page.request.post('/api/v1/auth/refresh')).json();
  const headers = { Authorization: 'Bearer ' + accessToken };
  const person = await (
    await page.request.post('/api/v1/patients', {
      headers,
      data: {
        firstName: 'Marcela',
        lastName: 'Buscador',
        idType: 'PASAPORTE',
        idNumber: 'BUS-' + fx.tag,
      },
    })
  ).json();
  await page.keyboard.press('Control+k');
  const search = page.getByRole('dialog', { name: 'Buscar en la clínica' });
  await expect(search.getByRole('searchbox')).toBeFocused();
  await search.getByRole('searchbox').fill('Marcela Buscador');
  await search.getByRole('link', { name: 'Marcela Buscador' }).click();
  await expect(page).toHaveURL(new RegExp('/pacientes/' + person.id));
  await expect(page.getByRole('navigation', { name: 'Ruta de navegación' })).toContainText(
    'Ficha del paciente',
  );
  await page.keyboard.press('Control+k');
  await search.getByRole('searchbox').fill('Agenda');
  await search.getByRole('link', { name: 'Agenda', exact: true }).click();
  await expect(page).toHaveURL(/\/agenda$/);
  const resources = await (
    await page.request.get('/api/v1/practice/resources', { headers })
  ).json();
  const day = addDays(localDay(), 21);
  const response = await page.request.post('/api/v1/practice/records/APPOINTMENT', {
    headers,
    data: {
      patientId: person.id,
      memberId: resources.doctors[0].id,
      data: {
        chairId: resources.chairs[0].id,
        startsAt: siteInstant(day, '09:00'),
        minutes: 30,
        status: 'SCHEDULED',
        reason: 'Control buscable de ortodoncia',
      },
    },
  });
  expect(response.ok()).toBe(true);
  await page.keyboard.press('Control+k');
  await search.getByRole('searchbox').fill('Control buscable');
  await search.getByRole('link', { name: /Control buscable de ortodoncia/ }).click();
  await expect(page.getByRole('dialog', { name: 'Detalle de la cita' })).toContainText(
    'Control buscable de ortodoncia',
  );
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Contraer menú' }).click();
  await expect(page.getByRole('button', { name: 'Expandir menú' })).toBeVisible();
  await page.getByRole('button', { name: 'Modo oscuro' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.screenshot({ path: join(out, 'agenda-modo-oscuro.png'), animations: 'disabled' });
  await page.getByRole('button', { name: 'Modo claro' }).click();
  await page.getByRole('button', { name: 'Expandir menú' }).click();

  await page.setViewportSize({ width: 390, height: 844 });
  const bar = page.getByRole('navigation', { name: 'Accesos rápidos' });
  await expect(bar.getByRole('link')).toHaveText(['Agenda', 'Pacientes', 'Bandeja', 'Cobros']);
  const menu = page.getByRole('button', { name: 'Abrir menú' });
  const drawer = page.getByRole('dialog', { name: 'Menú de navegación' });
  await menu.click();
  await expect(drawer.getByRole('link', { name: 'Seguridad', exact: true })).toBeVisible();
  await expect(drawer.getByRole('link', { name: 'Usuarios y roles' })).toHaveCount(0);
  await page.screenshot({ path: join(out, 'menu-movil-recepcion.png'), animations: 'disabled' });
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await menu.click();
  await page.mouse.click(365, 300);
  await expect(drawer).toHaveCount(0);
  await bar.getByRole('link', { name: 'Bandeja' }).click();
  await expect(page).toHaveURL(/contacto\?view=inbox/);
  await expect(page.getByRole('navigation', { name: 'Ruta de navegación' })).toContainText(
    'Bandeja',
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const audit = await new AxeBuilder({ page })
    .include('.bottom-nav')
    .include('.top')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(audit.violations).toEqual([]);

  await page.setViewportSize({ width: 1366, height: 900 });
  await page.getByRole('button', { name: 'Salir', exact: true }).click();
  await page.getByLabel('Correo electrónico').fill(fx.emails.specialist);
  await page.getByLabel('Contraseña').fill(fx.password);
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'Menú principal' })
    .getByRole('link', { name: 'Agenda', exact: true })
    .click();
  await page.getByRole('button', { name: 'Nueva cita', exact: true }).click();
  const appointment = page.getByRole('dialog', { name: 'Nueva cita' });
  const professional = appointment.getByRole('combobox', { name: 'Profesional', exact: true });
  await expect(professional).toBeDisabled();
  await expect(professional.locator('option')).toHaveText(['Dr. Iván Especialista']);
  await expect(appointment.locator('input[type="date"],input[type="time"]')).toHaveCount(0);
});
