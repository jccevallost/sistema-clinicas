import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { addDays, localDay, siteInstant } from '@dental/shared';
import { FIXTURE, ROOT } from './env';
const fx = JSON.parse(readFileSync(FIXTURE, 'utf8'));
const out = join(ROOT, '.local', 'revision-clinica');
mkdirSync(out, { recursive: true });
test('recorrido clínico: gráficos, documentos, controles, interconsultas y personal', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/login');
  await page.getByLabel('Correo electrónico').fill(fx.emails.owner);
  await page.getByLabel('Contraseña').fill(fx.password);
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Mi día', exact: true })).toBeVisible();
  const { accessToken } = await (await page.request.post('/api/v1/auth/refresh')).json();
  const headers = { Authorization: `Bearer ${accessToken}` };
  const res = await page.request.post('/api/v1/patients', {
    headers,
    data: {
      idType: 'PASAPORTE',
      idNumber: `UX-${fx.tag}`,
      firstName: 'Elena',
      lastName: 'Mendoza',
      phone: '0991234567',
      email: 'elena@example.test',
      address: 'Av. de prueba',
      emergencyContact: { name: 'Juan Mendoza', relationship: 'Hermano', phone: '0987654321' },
    },
  });
  expect(res.ok()).toBeTruthy();
  const patient = await res.json();
  const resources = await (
    await page.request.get('/api/v1/practice/resources', { headers })
  ).json();
  const doctor = resources.doctors.find(
    (d: { user: { fullName: string } }) => d.user.fullName === 'Dra. Valeria Dueña',
  );
  await page.goto(`/pacientes/${patient.id}`);
  await page.getByRole('button', { name: 'Odontograma', exact: true }).click();
  await page.getByRole('button', { name: 'Pieza 16', exact: true }).click();
  await page
    .getByRole('group', { name: 'Hallazgo' })
    .getByRole('button', { name: 'Caries' })
    .click();
  await page
    .getByRole('group', { name: 'Estado clínico' })
    .getByRole('button', { name: 'Por tratar' })
    .click();
  await page.getByLabel('Observación', { exact: true }).fill('Hallazgo por superficie oclusal');
  await page.getByRole('button', { name: /^Registrar caries/ }).click();
  await expect(page.getByRole('status')).toContainText('Marca guardada');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(out, 'odontograma.png'), fullPage: true });
  await page.getByRole('button', { name: 'Endodograma', exact: true }).click();
  await page
    .getByLabel('Diagnóstico registrado por el profesional')
    .fill('Diagnóstico registrado para la prueba');
  await page.getByLabel('Longitud (mm)').first().fill('21.5');
  await page.getByRole('checkbox', { name: 'Obturado', exact: true }).first().check();
  await page.getByRole('button', { name: 'Guardar endodograma' }).click();
  await expect(page.getByRole('status')).toContainText('Endodograma guardado');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(out, 'endodograma.png'), fullPage: true });
  await page.getByRole('button', { name: 'Estética y archivos' }).click();
  await page.getByRole('button', { name: 'Nueva valoración' }).click();
  await page.getByLabel('Observación de la región').fill('Registro estético de prueba');
  await page.getByLabel('Objetivo y plan propuesto').fill('Documentar los cambios entre consultas');
  await page.getByRole('button', { name: 'Guardar valoración' }).click();
  await page.getByRole('button', { name: 'Ver valoración' }).click();
  await expect(page.getByRole('dialog').getByText('Registro estético de prueba')).toBeVisible();
  await page.screenshot({ path: join(out, 'estetica-facial.png') });
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await page.getByRole('button', { name: 'Cargar archivo' }).click();
  await page.getByLabel('Título del archivo').fill('Imagen de evolución de prueba');
  const syntheticPhoto = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 400;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#d8a68b';
    ctx.fillRect(0, 0, 640, 400);
    ctx.fillStyle = '#ad5a55';
    ctx.beginPath();
    ctx.ellipse(320, 255, 145, 49, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#593335';
    ctx.beginPath();
    ctx.ellipse(320, 251, 131, 32, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.clip();
    ctx.fillStyle = '#f3e9d7';
    for (let index = 0; index < 10; index++) {
      ctx.beginPath();
      ctx.roundRect(191 + index * 26, 219, 25, 34, 6);
      ctx.fill();
    }
    return canvas.toDataURL('image/png').split(',')[1]!;
  });
  await page.getByLabel('Fotografía o radiografía').setInputFiles({
    name: 'prueba.png',
    mimeType: 'image/png',
    buffer: Buffer.from(syntheticPhoto, 'base64'),
  });
  await page.getByRole('button', { name: 'Guardar archivo' }).click();
  await page.getByRole('button', { name: 'Revisar imagen' }).click();
  await expect(page.getByText(/640 × 400 px/)).toBeVisible();
  await page.getByRole('button', { name: 'Probar ajuste local sin coste' }).click();
  await expect(page.getByRole('button', { name: 'Descargar ilustración' })).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar vista local' }).click();
  const prepare = page.getByRole('button', { name: 'Preparar simulación' });
  await expect(prepare).toBeDisabled();
  await page.getByRole('checkbox', { name: /El paciente autorizó/ }).check();
  await page.getByRole('button', { name: 'Registrar consentimiento específico' }).click();
  await prepare.click();
  await expect(
    page.getByRole('img', { name: 'Fotografía para ajustar la zona de la boca' }),
  ).toBeVisible();
  const generate = page.getByRole('button', { name: 'Generar ilustración' });
  await expect(generate).toBeDisabled();
  await page.getByLabel('Ancho', { exact: true }).press('ArrowLeft');
  await page.getByRole('checkbox', { name: /Revisé que el recorte/ }).check();
  await expect(generate).toBeEnabled();
  const securityScreens = join(ROOT, '.local', 'revision-seguridad');
  mkdirSync(securityScreens, { recursive: true });
  await page.screenshot({ path: join(securityScreens, 'estetica-despues.png') });
  await page.getByRole('button', { name: 'Revocar autorización' }).click();
  await expect(prepare).toBeDisabled();
  await page.getByLabel('Análisis del profesional').fill('Comparación de evolución registrada');
  await page.getByRole('button', { name: 'Guardar revisión' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Presupuestos', exact: true }).click();
  await page.getByRole('button', { name: 'Nuevo presupuesto' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Traer del odontograma con precios' }).click();
  await expect(dialog.getByRole('combobox', { name: 'Tratamiento', exact: true })).toHaveValue(
    'RES-S',
  );
  await expect(dialog.getByRole('combobox', { name: 'Pieza FDI' })).toHaveValue('16');
  await dialog.getByRole('button', { name: 'Agregar tratamiento' }).click();
  await dialog
    .getByRole('combobox', { name: 'Tratamiento', exact: true })
    .last()
    .selectOption('LIM-F');
  await expect(dialog.getByRole('combobox', { name: 'Pieza FDI' }).last()).toBeDisabled();
  await expect(dialog.locator('.quote-total')).toContainText('65');
  await page.screenshot({ path: join(out, 'presupuesto-catalogo.png') });
  await dialog
    .getByRole('combobox', { name: /Valoración facial adjunta/ })
    .selectOption({ index: 1 });
  await dialog.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Plan de tratamiento integral')).toBeVisible();
  const pdfPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'PDF', exact: true }).click();
  const pdf = await pdfPromise;
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);
  await pdf.saveAs(join(out, 'presupuesto.pdf'));
  expect(readFileSync(join(out, 'presupuesto.pdf')).subarray(0, 8).toString()).toBe('%PDF-1.4');
  expect(readFileSync(join(out, 'presupuesto.pdf'), 'latin1')).toContain(
    'Registro estético de prueba',
  );
  const docPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Word', exact: true }).click();
  const doc = await docPromise;
  expect(doc.suggestedFilename()).toMatch(/\.docx$/);
  await doc.saveAs(join(out, 'presupuesto.docx'));
  expect(readFileSync(join(out, 'presupuesto.docx'), 'utf8')).toContain('Elena Mendoza');
  expect(readFileSync(join(out, 'presupuesto.docx'), 'utf8')).toContain('word/media/cara.png');
  await page.getByRole('link', { name: 'Agendar cita', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Profesional', exact: true }).selectOption(doctor.id);
  await dialog.getByLabel('Sillón y sede').selectOption(resources.chairs[0].id);
  const dayAfter = addDays(localDay(), 1);
  const dayLabel = new Intl.DateTimeFormat('es-EC', { dateStyle: 'full', timeZone: 'UTC' }).format(
    new Date(dayAfter + 'T12:00:00Z'),
  );
  if (dayAfter.slice(0, 7) !== localDay().slice(0, 7))
    await dialog.getByRole('button', { name: 'Mes siguiente' }).click();
  await dialog.getByRole('button', { name: dayLabel, exact: true }).click();
  await expect(dialog.locator('input[type="time"], input[type="date"]')).toHaveCount(0);
  await dialog.getByRole('button', { name: '09:00 disponible', exact: true }).click();
  await dialog.getByLabel('Motivo de atención').selectOption('Control');
  await page.screenshot({ path: join(out, 'agenda-horarios.png') });
  await dialog.getByRole('button', { name: 'Agendar cita', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const prior = await page.request.post('/api/v1/practice/records/APPOINTMENT', {
    headers,
    data: {
      patientId: (
        await (await page.request.get('/api/v1/patients?q=Elena%20Mendoza', { headers })).json()
      )[0].id,
      memberId: doctor.id,
      data: {
        chairId: resources.chairs[0].id,
        startsAt: siteInstant(localDay(), '00:01'),
        status: 'SCHEDULED',
        minutes: 30,
        reason: 'Control de prueba',
        recallDays: 30,
      },
    },
  });
  expect(prior.ok()).toBe(true);
  await page.reload();
  await page.getByRole('button', { name: 'Hoy', exact: true }).click();
  await page.getByRole('button', { name: 'Ver lista' }).click();
  await page.getByRole('button', { name: 'Abrir cita de Elena Mendoza' }).click();
  await page.getByRole('button', { name: 'Registrar llegada' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Abrir cita de Elena Mendoza' }).click();
  await page.getByRole('button', { name: 'Pasar a sillón' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Abrir cita de Elena Mendoza' }).click();
  await expect(page.getByRole('dialog')).toContainText('En sillón');
  await page.screenshot({ path: ROOT + '/.local/recorrido/agenda-en-sillon.png' });
  await page.getByRole('button', { name: 'Completar atención' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goto('/asistente');
  await expect(page.getByRole('heading', { name: 'Elena Mendoza', exact: true })).toBeVisible();
  await expect(page.getByText('Control de Control de prueba', { exact: true })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(out, 'asistente.png'), fullPage: true });
  await page.goto('/interconsultas');
  await page.getByRole('button', { name: 'Nueva interconsulta' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Paciente', exact: true }).selectOption(patient.id);
  await dialog.getByLabel('Profesional responsable').selectOption(doctor.id);
  await dialog.getByLabel('Especialidad solicitada').fill('Endodoncia');
  await dialog.getByLabel('Motivo de interconsulta').fill('Valorar pieza 16');
  await dialog.getByRole('button', { name: 'Crear solicitud' }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Revisar', exact: true }).click();
  await page.getByRole('button', { name: 'Aceptar interconsulta' }).click();
  await page
    .getByLabel('Respuesta y recomendaciones del especialista')
    .fill('Valoración registrada, continuar seguimiento');
  await page.getByRole('button', { name: 'Registrar respuesta y cerrar' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Completada', { exact: true })).toBeVisible();
  await page.goto('/trazabilidad');
  await page.getByRole('button', { name: 'Registrar uso' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Paciente', exact: true }).selectOption(patient.id);
  await dialog.getByLabel('Procedimiento', { exact: true }).fill('Restauración');
  await dialog.getByLabel('Material / producto').fill('Resina A2');
  await dialog.getByLabel('Lote / número de serie').fill('LOTE-E2E');
  await dialog.getByLabel('Ciclo de esterilización').fill('CICLO-E2E');
  await dialog.getByLabel('Caducidad del material').fill(addDays(localDay(), 30));
  await dialog.getByRole('button', { name: 'Guardar trazabilidad' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('LOTE-E2E', { exact: true })).toBeVisible();
  await page.goto('/personal');
  const card = page
    .locator('.staff-card')
    .filter({ has: page.getByRole('heading', { name: 'Dra. Valeria Dueña' }) });
  await card.getByRole('button', { name: 'Configurar perfil' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Sueldo / honorario base USD').fill('1200');
  await dialog.getByLabel('Comisión sobre producción %').fill('10');
  await dialog.getByLabel('Cupo anual de vacaciones (días)').fill('15');
  await dialog.getByRole('button', { name: 'Guardar perfil' }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Solicitar vacaciones' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Persona', exact: true }).selectOption(doctor.id);
  await dialog.getByLabel('Desde', { exact: true }).fill(addDays(localDay(), 10));
  await dialog.getByLabel('Hasta', { exact: true }).fill(addDays(localDay(), 12));
  await dialog.getByRole('button', { name: 'Crear solicitud' }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Aprobar', exact: true }).click();
  await expect(page.getByText('Aprobado', { exact: true })).toBeVisible();
  await page.goto('/nomina');
  await page.getByRole('button', { name: 'Generar rol de pagos', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Persona', exact: true }).selectOption(doctor.id);
  await dialog.getByLabel('Producción declarada USD').fill('1000');
  await dialog
    .getByLabel('Detalle de deducciones y observaciones')
    .fill('Producción declarada y revisada para demostración');
  await dialog.getByRole('button', { name: 'Generar borrador' }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Aprobar', exact: true }).click();
  await expect(page.getByText('Aprobado', { exact: true })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(out, 'nomina.png'), fullPage: true });
  await page.goto('/');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(out, 'panel.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/pacientes/${patient.id}`);
  await page.getByRole('button', { name: 'Odontograma', exact: true }).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(out, 'odontograma-movil.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  expect(errors).toEqual([]);
});
