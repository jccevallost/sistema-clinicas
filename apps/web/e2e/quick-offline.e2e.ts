import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { addDays, localDay } from '@dental/shared';
import { FIXTURE, ROOT } from './env';

test('consulta cifrada sin red, recarga, conflicto de agenda y sincronización sin duplicados', async ({
  page,
  context,
}) => {
  const fx = JSON.parse(readFileSync(FIXTURE, 'utf8'));
  const phrase = 'prueba-local-cifrada-2026';
  await page.goto('/login');
  await page.getByLabel('Correo electrónico').fill(fx.emails.owner);
  await page.getByLabel('Contraseña').fill(fx.password);
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Mi día', exact: true })).toBeVisible();
  const { accessToken } = await (await page.request.post('/api/v1/auth/refresh')).json();
  const headers = { Authorization: 'Bearer ' + accessToken };
  const server = await (
    await page.request.get('/api/v1/quick-consult/context', { headers })
  ).json();
  const original = await page.request.post('/api/v1/patients', {
    headers,
    data: {
      idType: 'PASAPORTE',
      idNumber: 'OC-' + fx.tag,
      firstName: 'Alejandra',
      lastName: 'Caché',
    },
  });
  expect(original.ok()).toBe(true);
  const patient = await original.json();
  const day = addDays(localDay(), 4);
  const date = day + 'T09:00:00-05:00';
  const chair = server.chairs[0].id;
  const occupied = await page.request.post('/api/v1/practice/records/APPOINTMENT', {
    headers,
    data: {
      memberId: server.memberId,
      patientId: patient.id,
      data: {
        chairId: chair,
        startsAt: date,
        minutes: 30,
        reason: 'Reservada antes del corte',
        status: 'PENDING',
      },
    },
  });
  expect(occupied.ok()).toBe(true);
  await page.goto('/consulta-rapida');
  await page
    .getByText('Preparar este dispositivo para atender sin conexión', { exact: true })
    .click();
  await page.getByLabel('Crear frase local').fill(phrase);
  await page.getByLabel('Contraseña de la cuenta').fill(fx.password);
  await page.getByRole('button', { name: 'Activar modo sin conexión' }).click();
  await expect(page.getByText('Guardado local cifrado', { exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Paciente', exact: true }).selectOption(patient.id);
  await page.getByRole('button', { name: 'Preparar ficha sin conexión' }).click();
  await expect(page.getByText('Ficha disponible en este dispositivo.')).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText('Sin conexión', { exact: true })).toBeVisible();
  await page.goto('/agenda');
  await expect(page).toHaveURL(/consulta-rapida/);
  await page.getByLabel('Frase de desbloqueo').fill(phrase);
  await page.getByRole('button', { name: 'Desbloquear', exact: true }).click();
  await page.getByRole('combobox', { name: 'Paciente', exact: true }).selectOption(patient.id);
  await expect(page.getByText('Sin alertas activas en esta ficha.')).toBeVisible();
  await page.getByRole('button', { name: 'Nuevo paciente', exact: true }).click();
  await page.getByLabel('Nombres', { exact: true }).fill('Ana');
  await page.getByLabel('Apellidos', { exact: true }).fill('Desconectada');
  await page.getByRole('combobox', { name: 'Tipo de identificación' }).selectOption('PASAPORTE');
  await page.getByLabel('Identificación', { exact: true }).fill('OF-' + fx.tag);
  await page
    .getByLabel('Evolución clínica')
    .fill('Control guardado con el dispositivo desconectado.');
  await page.getByLabel('Preparar presupuesto', { exact: true }).check();
  await page.getByLabel('Tratamiento presupuestado').fill('Profilaxis de control');
  await page.getByLabel('Precio unitario (USD)').fill('60');
  await page.getByLabel('Agendar próxima cita').check();
  await page
    .getByRole('combobox', { name: 'Profesional', exact: true })
    .selectOption(server.memberId);
  await page.getByRole('combobox', { name: 'Sillón', exact: true }).selectOption(chair);
  await page.getByLabel('Inicio (hora de Ecuador)').fill(day + 'T09:00');
  await page.getByLabel('Motivo de la cita').fill('Continuación del tratamiento');
  await page.getByRole('button', { name: 'Guardar consulta', exact: true }).click();
  await expect(page.getByText('1 pendientes')).toBeVisible();
  await page.getByRole('button', { name: 'Nuevo paciente', exact: true }).click();
  await page.getByLabel('Nombres', { exact: true }).fill('Luis');
  await page.getByLabel('Apellidos', { exact: true }).fill('Sin turno');
  await page.getByRole('combobox', { name: 'Tipo de identificación' }).selectOption('PASAPORTE');
  await page.getByLabel('Identificación', { exact: true }).fill('OF2-' + fx.tag);
  await page
    .getByLabel('Evolución clínica')
    .fill('Evolución que se enviará sin la cita en conflicto.');
  await page.getByLabel('Agendar próxima cita').check();
  await page
    .getByRole('combobox', { name: 'Profesional', exact: true })
    .selectOption(server.memberId);
  await page.getByRole('combobox', { name: 'Sillón', exact: true }).selectOption(chair);
  await page.getByLabel('Inicio (hora de Ecuador)').fill(day + 'T09:00');
  await page.getByLabel('Motivo de la cita').fill('Segundo borrador');
  await page.getByRole('button', { name: 'Guardar consulta', exact: true }).click();
  await expect(page.getByText('2 pendientes')).toBeVisible();
  await page.reload();
  await page.getByLabel('Frase de desbloqueo').fill('frase-de-prueba-erronea');
  await page.getByRole('button', { name: 'Desbloquear', exact: true }).click();
  await expect(page.getByText('No se pudo desbloquear con esa frase.')).toBeVisible();
  await page.getByLabel('Frase de desbloqueo').fill(phrase);
  await page.getByRole('button', { name: 'Desbloquear', exact: true }).click();
  await expect(page.getByText('Ana Desconectada', { exact: true })).toBeVisible();
  await context.setOffline(false);
  await expect(
    page.getByText('El profesional o sillón ya tiene una cita en ese horario.').first(),
  ).toBeVisible();
  await page.reload();
  await page.getByRole('link', { name: /2 consultas por enviar/ }).click();
  await page.getByRole('button', { name: 'Olvidé mi frase' }).click();
  await page.getByLabel('Nueva frase local').fill('nueva-frase-recuperada-2026');
  await page.getByLabel('Contraseña de la cuenta').fill('contraseña-incorrecta');
  await page.getByRole('button', { name: 'Recuperar consultas' }).click();
  await expect(page.getByText('La contraseña no coincide. Vuelva a intentarlo.')).toBeVisible();
  await page.getByLabel('Contraseña de la cuenta').fill(fx.password);
  await page.getByRole('button', { name: 'Recuperar consultas' }).click();
  await expect(page.getByText('Espacio recuperado. La nueva frase ya está activa.')).toBeVisible();
  await page.getByRole('button', { name: 'Salir', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Hay consultas pendientes' })).toBeVisible();
  await page.getByRole('button', { name: 'Seguir en el panel' }).click();
  await page.screenshot({ path: ROOT + '/.local/recorrido/consulta-pendientes-recuperados.png' });

  const second = page.locator('.quick-job').filter({ hasText: 'Luis Sin turno' });
  await second.getByRole('button', { name: 'Guardar sin cita' }).click();
  await expect(second).toHaveCount(0);
  const savedSecond = await (
    await page.request.get('/api/v1/patients?q=' + encodeURIComponent('Luis Sin turno'), {
      headers,
    })
  ).json();
  expect(savedSecond).toHaveLength(1);
  const secondNotes = await (
    await page.request.get('/api/v1/quick-consult/patients/' + savedSecond[0].id, { headers })
  ).json();
  expect(secondNotes.notes).toHaveLength(1);
  expect(
    await (
      await page.request.get(
        '/api/v1/practice/records/APPOINTMENT?patientId=' + savedSecond[0].id,
        { headers },
      )
    ).json(),
  ).toHaveLength(0);
  const query = () =>
    page.request
      .get('/api/v1/patients?q=' + encodeURIComponent('Ana Desconectada'), { headers })
      .then((r) => r.json());
  expect(await query()).toHaveLength(0);
  await page.getByRole('button', { name: 'Elegir otra hora' }).click();
  await page.getByLabel('Inicio (hora de Ecuador)').fill(day + 'T11:00');
  const sent = page.waitForRequest(
    (r) => r.url().endsWith('/quick-consult/sync') && r.method() === 'POST',
  );
  await page.getByRole('button', { name: 'Guardar corrección' }).click();
  const body = (await sent).postDataJSON();
  await expect(
    page.getByText('Consulta sincronizada. Los registros ya están disponibles en la clínica.'),
  ).toBeVisible();
  const receipt = await page.request.post('/api/v1/quick-consult/sync', { headers, data: body });
  expect(receipt.ok()).toBe(true);
  const { patientId } = await receipt.json();
  expect(await query()).toHaveLength(1);
  const confirmed = await (
    await page.request.get('/api/v1/quick-consult/patients/' + patientId, { headers })
  ).json();
  expect(confirmed.notes).toHaveLength(1);
  for (const kind of ['APPOINTMENT', 'QUOTE']) {
    const list = await (
      await page.request.get('/api/v1/practice/records/' + kind + '?patientId=' + patientId, {
        headers,
      })
    ).json();
    expect(list).toHaveLength(1);
  }
  const altered = await page.request.post('/api/v1/quick-consult/sync', {
    headers,
    data: { ...body, note: 'Nueva solicitud con misma clave' },
  });
  expect(altered.status()).toBe(409);
});
