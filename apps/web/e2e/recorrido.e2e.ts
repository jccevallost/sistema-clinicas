/**
 * Recorrido visual de TODO lo que tiene el sistema en la Fase 0, como lo haría una persona:
 * Dueña con acceso total, pacientes, alertas clínicas auditadas, equipo, clínica y módulos, cobro Deuna,
 * escáner de lotes, validadores, auditoría, recepción sin acceso clínico y especialista en 2 clínicas.
 * Guarda una captura por paso en .local/recorrido/.  Ver: pnpm test:visual
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FIXTURE, ROOT } from './env';

const fx = JSON.parse(readFileSync(FIXTURE, 'utf8')) as {
  tag: string;
  password: string;
  emails: { owner: string; reception: string; specialist: string };
};
const SHOTS = join(ROOT, '.local', 'recorrido');
mkdirSync(SHOTS, { recursive: true });
let n = 0;
const shot = (page: Page, name: string) =>
  page.screenshot({
    path: join(SHOTS, `${String(++n).padStart(2, '0')}-${name}.png`),
    fullPage: true,
  });

async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña').fill(fx.password);
  await page.getByRole('button', { name: 'Ingresar' }).click();
}

const nav = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Menú principal' }).getByRole('link', { name });

test('recorrido completo del sistema (Fase 0)', async ({ page }) => {
  await test.step('1. Login: la marca New Era solo aparece aquí y en "Acerca de"', async () => {
    await page.goto('/login');
    await expect(page.getByText('New Era Software Ecuador')).toBeVisible();
    await shot(page, 'login');
  });

  await test.step('2. La Dueña entra directo (2FA opcional por ahora) y ve todo el menú', async () => {
    await login(page, fx.emails.owner);
    await expect(page.getByRole('heading', { name: 'Mi día' })).toBeVisible();
    for (const item of [
      'Pacientes',
      'Usuarios y roles',
      'Clínica y sucursales',
      'Cobros',
      'Auditoría',
    ])
      await expect(nav(page, item)).toBeVisible();
    await shot(page, 'dueña-acceso-total');
  });

  await test.step('3. Seguridad: la verificación en dos pasos queda disponible como opción', async () => {
    await nav(page, 'Seguridad').click();
    await expect(page.getByText('Opcional; recomendada para el Dueño')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Activar verificación en dos pasos' }),
    ).toBeVisible();
    await shot(page, 'seguridad-2fa-opcional');
  });

  await test.step('4. Mi día: resumen con todo el menú disponible para la Dueña', async () => {
    await nav(page, 'Mi día').click();
    await expect(page.getByRole('heading', { name: 'Mi día' })).toBeVisible();
    await expect(page.getByText('Auditoría íntegra')).toBeVisible();
    await shot(page, 'mi-dia');
  });

  await test.step('5. Pacientes: la cédula y el teléfono se validan mientras se escribe', async () => {
    await nav(page, 'Pacientes').click();
    await page.getByRole('button', { name: 'Nuevo paciente' }).click();
    await page.getByLabel('Número', { exact: true }).fill('1712345670');
    await expect(page.getByText('Dígito verificador de la cédula inválido')).toBeVisible();
    await page.getByLabel('Teléfono (WhatsApp)').fill('099 123 4567');
    await expect(page.getByText('Se guardará como +593991234567 (móvil)')).toBeVisible();
    await shot(page, 'paciente-validaciones');
    await page.getByLabel('Número', { exact: true }).fill('1712345675');
    await expect(page.getByText('Cédula válida')).toBeVisible();
    await page.getByLabel('Nombres').fill('Camila');
    await page.getByLabel('Apellidos').fill('Andrade Ruiz');
    await page.getByLabel(/Acepta recibir mensajes por WhatsApp/).check();
    await page.getByRole('button', { name: 'Guardar paciente' }).click();
    await expect(page.getByRole('status')).toContainText('Paciente Camila Andrade Ruiz creado');
  });

  await test.step('6. Búsqueda difusa: encuentra aunque esté mal escrito', async () => {
    await page.getByLabel('Buscar', { exact: true }).fill('kamila andrade');
    await expect(page.getByRole('link', { name: 'Andrade Ruiz, Camila' })).toBeVisible();
    await shot(page, 'pacientes-busqueda');
  });

  await test.step('7. Ficha: alerta clínica (anticoagulante); cada lectura queda auditada', async () => {
    await page.getByRole('link', { name: 'Andrade Ruiz, Camila' }).click();
    await page.getByText('Nueva alerta', { exact: true }).click();
    await page.getByLabel('Tipo').selectOption('MEDICATION');
    await page.getByLabel('Descripción').fill('Toma warfarina (anticoagulante)');
    await page.getByLabel('Código').fill('ANTICOAGULANT');
    await page.getByLabel('Severidad').selectOption('HIGH');
    await page.getByRole('button', { name: 'Agregar alerta' }).click();
    await expect(page.getByText('Toma warfarina (anticoagulante)').first()).toBeVisible();
    await expect(page.getByText('la lectura queda registrada en la auditoría')).toBeVisible();
    await shot(page, 'ficha-alertas');
  });

  await test.step('8. Equipo: roles, 2FA y alta de una persona (usuarios ilimitados)', async () => {
    await nav(page, 'Usuarios y roles').click();
    await expect(page.getByText('Rosa Recepción')).toBeVisible();
    await page.getByRole('button', { name: 'Agregar persona' }).click();
    const form = page.getByRole('form', { name: 'Agregar persona' });
    await form.getByLabel('Nombre completo').fill('Dra. Lucía Endodoncia');
    await form.getByLabel('Correo').fill(`endo-${fx.tag}@visual.test`);
    await form.getByLabel('Rol').selectOption('DENTIST');
    await form.getByLabel('Especialidad').fill('Endodoncia');
    await form.getByLabel('Contraseña inicial (mín. 12)').fill('Clave-segura-2026');
    await form.getByRole('button', { name: 'Agregar' }).click();
    await expect(page.getByText('Dra. Lucía Endodoncia')).toBeVisible();
    await shot(page, 'equipo');
  });

  await test.step('9. Clínica: marca propia y módulos; sin Financiero, el cobro queda bloqueado', async () => {
    await nav(page, 'Clínica y sucursales').click();
    await page.getByLabel('Color de la marca').fill('#0f7b6c');
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByRole('status')).toContainText('guardados');
    await page.getByLabel('Módulo Financiero').uncheck();
    await expect(page.getByRole('status')).toContainText('Financiero desactivado');
    await shot(page, 'clinica-modulos');
    await nav(page, 'Cobros').click();
    await page.getByRole('button', { name: 'Generar QR de cobro' }).click();
    await expect(page.getByRole('alert')).toContainText('no está activo');
    await shot(page, 'cobro-bloqueado-sin-modulo');
    await nav(page, 'Clínica y sucursales').click();
    await page.getByLabel('Módulo Financiero').check();
    await expect(page.getByRole('status')).toContainText('Financiero activado');
  });

  await test.step('10. Cobros: QR, pago del paciente y aviso firmado', async () => {
    await nav(page, 'Cobros').click();
    await page.getByLabel('Monto (USD)').fill('120.50');
    await page.getByRole('button', { name: 'Generar QR de cobro' }).click();
    await expect(page.getByAltText('Código QR de pago Deuna')).toBeVisible();
    await expect(page.getByTestId('estado-cobro')).toHaveText('Pendiente de pago');
    await shot(page, 'cobro-qr-pendiente');
    await page.getByRole('button', { name: 'Simular: el paciente pagó' }).click();
    await expect(page.getByTestId('estado-cobro')).toHaveText('Pagado');
    await expect(page.getByText('firma verificada (HMAC-SHA256)')).toBeVisible();
    await shot(page, 'cobro-pagado');
  });

  await test.step('11. Escáner de lotes GS1/HIBC y validadores de Ecuador', async () => {
    await nav(page, 'Escáner y validadores').click();
    await page.getByRole('button', { name: 'Implante GS1 (paréntesis)' }).click();
    await expect(page.getByTestId('lectura')).toContainText('LOTE-A77');
    await expect(page.getByTestId('lectura')).toContainText('2028-12-31');
    await shot(page, 'escaner-gs1');
    await page.getByRole('button', { name: 'Lote vencido' }).click();
    await expect(page.getByText('VENCIDO · uso bloqueado')).toBeVisible();
    await page.getByRole('button', { name: 'Injerto HIBC' }).click();
    await expect(page.getByTestId('lectura')).toContainText('LOT55');
    await page.getByLabel('Cédula (10) o RUC (13)').fill('1790000001001');
    await expect(page.getByTestId('validacion-id')).toContainText('RUC válido · sociedad');
    await shot(page, 'escaner-hibc-validadores');
  });

  await test.step('12. Recepción: ve pacientes pero NO sus datos clínicos (y queda registrado)', async () => {
    await page.getByRole('button', { name: 'Salir' }).click();
    await login(page, fx.emails.reception);
    await expect(nav(page, 'Auditoría')).toHaveCount(0);
    await nav(page, 'Pacientes').click();
    await page.getByRole('link', { name: 'Andrade Ruiz, Camila' }).click();
    await expect(page.getByText('Su rol no tiene acceso a datos clínicos')).toBeVisible();
    await shot(page, 'recepcion-sin-acceso-clinico');
    // Intento de saltarse la pantalla: pedir las alertas directo a la API con la sesión de recepción.
    const patientId = page.url().split('/').pop()!;
    const { accessToken } = await (await page.request.post('/api/v1/auth/refresh')).json();
    const denied = await page.request.get(`/api/v1/patients/${patientId}/alerts`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(denied.status()).toBe(403);
    expect((await denied.json()).code).toBe('FORBIDDEN');
  });

  await test.step('13. Especialista itinerante en dos sucursales de la misma clínica', async () => {
    await page.getByRole('button', { name: 'Salir' }).click();
    await login(page, fx.emails.specialist);
    const selector = page.getByLabel('Sucursal activa');
    await expect(selector.locator('option')).toHaveCount(2);
    await shot(page, 'especialista-dos-sucursales');
    await selector.selectOption({ label: 'Isabela' });
    await expect(page.locator('.desktop-side .clinic-brand strong')).toHaveText('Clínica Visual');
    await nav(page, 'Pacientes').click();
    await expect(
      page.getByText('solo verá los pacientes con citas o interconsultas asignadas'),
    ).toBeVisible();
    await shot(page, 'especialista-sucursal-isabela');
  });

  await test.step('14. La Dueña vuelve y la auditoría muestra todo lo que pasó', async () => {
    await page.getByRole('button', { name: 'Salir' }).click();
    await login(page, fx.emails.owner);
    await nav(page, 'Auditoría').click();
    await expect(page.getByTestId('cadena')).toContainText('Cadena íntegra');
    await expect(page.getByText('Acceso denegado').first()).toBeVisible();
    await expect(page.getByText('Lectura').first()).toBeVisible();
    await shot(page, 'auditoria');
  });

  await test.step('15. Acerca de (la otra pantalla con la marca del proveedor)', async () => {
    await nav(page, 'Acerca de').click();
    await expect(page.getByText('desarrollada por New Era Software Ecuador')).toBeVisible();
    await shot(page, 'acerca-de');
  });
});
