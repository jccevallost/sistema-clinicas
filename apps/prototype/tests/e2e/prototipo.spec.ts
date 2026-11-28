import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
const access = JSON.parse(readFileSync('.local/access.json', 'utf8'));
const origin = 'http://127.0.0.1:3001';
test.beforeEach(() => {
  execFileSync(process.execPath, ['apps/prototype/scripts/init-database.mjs'], {
    env: { ...process.env, PROTOTIPO_TEST: '1', PROTOTIPO_RESET: '1' },
    stdio: 'pipe',
  });
});
async function login(page: Page, admin = false) {
  await page.goto(admin ? '/admin/ingresar' : '/ingresar');
  await page.getByLabel('Correo electrónico').fill(access[admin ? 'admin' : 'patient'].email);
  await page
    .getByLabel('Contraseña', { exact: true })
    .fill(access[admin ? 'admin' : 'patient'].password);
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await expect(page).toHaveURL(admin ? '/admin' : '/mis-citas');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}
async function apiLogin(page: Page, admin = false) {
  const response = await page.request.post(admin ? '/api/admin/session' : '/api/session', {
    headers: { Origin: origin },
    data: access[admin ? 'admin' : 'patient'],
  });
  expect(response.status()).toBe(200);
}

test('seleccionar y volver no reserva; solicitar, confirmar, mover y cancelar persiste con trazabilidad', async ({
  page,
}) => {
  const crashes: string[] = [];
  page.on('pageerror', (e) => crashes.push(e.message));
  const initial = await (await page.request.get('/api/availability')).json();
  await page.goto('/agendar');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await page.getByRole('radio', { name: '09:00 Disponible' }).check();
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await page.getByRole('button', { name: 'Volver', exact: true }).click();
  expect(await (await page.request.get('/api/availability')).json()).toEqual(initial);
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await page.getByLabel('Correo electrónico').fill(access.patient.email);
  await page.getByLabel('Contraseña', { exact: true }).fill(access.patient.password);
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await page.getByRole('button', { name: 'Solicitar cita', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Ya recibimos');
  await page.getByRole('link', { name: 'Ver mis citas', exact: true }).click();
  await expect(page).toHaveURL('/mis-citas');
  await page.reload();
  const card = page.getByRole('article').filter({ hasText: 'CT-1015' });
  await expect(card).toContainText('Pendiente de confirmación');
  await page.goto('/admin');
  await expect(page).toHaveURL('/admin/ingresar');
  await login(page, true);
  await page.getByRole('button', { name: 'Confirmar cita CT-1015 de Lucía Pérez' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'CT-1015' })).toBeVisible();
  await page.goto('/mis-citas');
  await expect(card).toContainText('Confirmada');
  await card.getByRole('link', { name: 'Cambiar horario' }).click();
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await page.getByRole('radio', { name: '14:00 Disponible' }).check();
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await page
    .getByLabel('Motivo del cambio', { exact: true })
    .fill('El paciente solicita mover la cita a la tarde.');
  await page.getByRole('button', { name: 'Solicitar cambio', exact: true }).click();
  await page.getByRole('link', { name: 'Ver mis citas', exact: true }).click();
  await expect(card).toContainText('14:00');
  await expect(card).toContainText('Pendiente de confirmación');
  await card.getByRole('button', { name: 'Cancelar cita', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(card.getByRole('button', { name: 'Cancelar cita', exact: true })).toBeFocused();
  await card.getByRole('button', { name: 'Cancelar cita', exact: true }).click();
  await page.getByLabel('Motivo de cancelación').fill('El paciente solicita cancelar por viaje.');
  await page.getByRole('button', { name: 'Sí, cancelar cita' }).click();
  await page.getByRole('button', { name: 'Canceladas', exact: true }).click();
  await expect(card).toContainText('Cancelada');
  await card.getByRole('button', { name: 'Ver historial' }).click();
  await expect(card).toContainText('cancelar por viaje');
  await expect(card).toContainText('Anterior:');
  expect(crashes).toEqual([]);
});

test('recepción mueve y cancela con motivos y registros persistentes', async ({ page }) => {
  await login(page, true);
  await page.getByRole('button', { name: 'Mover cita CT-1002', exact: true }).click();
  await page.getByLabel('Nueva fecha').selectOption('2026-10-26');
  await page.getByLabel('Nueva hora').selectOption('14:00');
  await page
    .getByLabel('Motivo del cambio', { exact: true })
    .fill('El paciente solicita mover la cita al lunes.');
  await page.getByRole('button', { name: 'Guardar nuevo horario' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Cancelar cita CT-1002 de Mateo Pérez' }).click();
  await page.getByLabel('Motivo de cancelación').fill('El paciente no podrá asistir el lunes.');
  await page.getByRole('button', { name: 'Sí, cancelar cita' }).click();
  await page.reload();
  await page.getByRole('button', { name: /Canceladas/ }).click();
  const card = page.getByRole('article').filter({ hasText: 'CT-1002' });
  await card.getByRole('button', { name: 'Historial de CT-1002' }).click();
  await expect(card).toContainText('no podrá asistir');
  await expect(card).toContainText('María Fernanda Ruiz');
  await expect(card).toContainText('Anterior:');
});

test('respuesta perdida después de guardar: reintentar no duplica la cita', async ({ page }) => {
  await apiLogin(page);
  await page.goto('/agendar');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await page.getByRole('radio', { name: '09:00 Disponible' }).check();
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  let dropped = false;
  await page.route('**/api/appointments', async (route) => {
    if (route.request().method() === 'POST' && !dropped) {
      dropped = true;
      await route.fetch();
      await route.abort('failed');
    } else await route.continue();
  });
  await page.getByRole('button', { name: 'Solicitar cita', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'No pudimos conectar' })).toBeVisible();
  await page.getByRole('button', { name: 'Solicitar cita', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Ya recibimos');
  const data = await (await page.request.get('/api/appointments')).json();
  expect(data.appointments).toHaveLength(2);
  expect(
    data.events.filter(
      (event: any) => event.appointment === 'CT-1015' && event.action === 'create',
    ),
  ).toHaveLength(1);
});

test('separación de cuentas, métodos, CSRF y datos privados', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Recepción', exact: true })).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(/prototipo|simulad|fictici|Dentalia|demo/i);
  expect((await page.request.get('/api/admin/appointments')).status()).toBe(401);
  await apiLogin(page);
  expect((await page.request.get('/api/admin/appointments')).status()).toBe(401);
  const mine = await (await page.request.get('/api/appointments')).json();
  expect(mine.appointments).toHaveLength(1);
  expect(mine.appointments[0].name).toBe('Lucía Pérez');
  expect(
    (
      await page.request.post('/api/appointments', {
        headers: { Origin: origin, 'Idempotency-Key': randomUUID() },
        data: { action: 'cancel', id: 'CT-1002', version: 1, reason: 'Acceso a otra persona' },
      })
    ).status(),
  ).toBe(404);
  expect(
    (
      await page.request.post('/api/appointments', {
        headers: { Origin: 'https://otro.example', 'Idempotency-Key': randomUUID() },
        data: { action: 'create' },
      })
    ).status(),
  ).toBe(403);
  expect((await page.request.put('/api/appointments', { data: {} })).status()).toBe(405);
  const publicData = await (await page.request.get('/api/availability')).json();
  expect(JSON.stringify(publicData)).not.toMatch(/Lucía|Mateo|patientId|CT-100/);
});

test('ocho reservas HTTP simultáneas para el mismo horario dejan una sola cita', async ({
  page,
}) => {
  await apiLogin(page);
  const responses = await Promise.all(
    Array.from({ length: 8 }, () =>
      page.request.post('/api/appointments', {
        headers: { Origin: origin, 'Idempotency-Key': randomUUID() },
        data: {
          action: 'create',
          doctor: 'valeria',
          service: 'valoracion',
          date: '2026-10-30',
          time: '16:00',
        },
      }),
    ),
  );
  expect(responses.filter((r) => r.status() === 200)).toHaveLength(1);
  expect(responses.filter((r) => r.status() === 409)).toHaveLength(7);
});

test('teclado, nombres accesibles y contraste en el formulario', async ({ page, browserName }) => {
  await page.goto('/agendar');
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
  await expect(page.getByRole('link', { name: 'Saltar al contenido' })).toBeFocused();
  await page.keyboard.press('Enter');
  for (let step = 1; step <= 3; step++) {
    await expect(
      page.getByRole('heading', {
        name:
          step === 1
            ? '¿Qué necesitas hoy?'
            : step === 2
              ? 'Encuentra tu mejor momento'
              : 'Todo listo para solicitar',
      }),
    ).toBeVisible();
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
          .analyze()
      ).violations,
    ).toEqual([]);
    if (step === 2) await page.getByRole('radio', { name: '09:00 Disponible' }).check();
    if (step < 3) {
      await page.getByRole('button', { name: 'Continuar', exact: true }).focus();
      await page.keyboard.press('Enter');
    }
  }
});

for (const width of [320, 375, 768, 1024, 1440])
  test(`disposición y accesibilidad a ${width}px`, async ({ page }) => {
    await apiLogin(page);
    await apiLogin(page, true);
    await page.setViewportSize({ width, height: 900 });
    for (const route of ['/', '/agendar', '/mis-citas', '/admin']) {
      expect((await page.goto(route))?.status()).toBe(200);
      await expect(page.locator('h1')).toHaveCount(1);
      if (route === '/agendar')
        await expect(page.getByRole('heading', { name: '¿Qué necesitas hoy?' })).toBeVisible();
      if (route === '/admin')
        await expect(
          page.getByRole('heading', { name: 'Solicitudes por confirmar' }),
        ).toBeVisible();
      if (route === '/mis-citas') await expect(page.getByRole('article')).toHaveCount(1);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
        route,
      ).toBe(false);
      expect(
        (
          await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
            .analyze()
        ).violations,
        route,
      ).toEqual([]);
      if (width === 375 || width === 1440)
        await page.screenshot({
          path: `artifacts/${test.info().project.name}-${width}-${route.slice(1) || 'inicio'}.png`,
          fullPage: true,
        });
    }
  });

test('carga inicial y LCP local por debajo de tres segundos', async ({ page, browserName }) => {
  await page.addInitScript(() => {
    (window as any).__lcp = 0;
    try {
      new PerformanceObserver((list) => {
        const entries = list.getEntries();
        (window as any).__lcp = entries[entries.length - 1].startTime;
      }).observe({ type: 'largest-contentful-paint', buffered: true });
    } catch {}
  });
  await page.goto('/', { waitUntil: 'networkidle' });
  const metrics = await page.evaluate(async () => {
    await document.fonts.ready;
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
    return {
      load: Math.round(navigation.loadEventEnd),
      fcp: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0),
      lcp: Math.round((window as any).__lcp),
    };
  });
  expect(metrics.load).toBeLessThan(3000);
  if (browserName === 'chromium') {
    expect(metrics.lcp).toBeGreaterThan(0);
    expect(metrics.lcp).toBeLessThan(3000);
  }
  mkdirSync('artifacts', { recursive: true });
  writeFileSync(`artifacts/performance-${browserName}.json`, JSON.stringify(metrics, null, 2));
  console.log(`Rendimiento ${browserName}: ${JSON.stringify(metrics)}`);
  if (browserName === 'chromium') {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 150,
      downloadThroughput: 500000,
      uploadThroughput: 250000,
    });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.reload({ waitUntil: 'networkidle' });
    const limited = await page.evaluate(async () => {
      await document.fonts.ready;
      const n = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
      return { load: Math.round(n.loadEventEnd), lcp: Math.round((window as any).__lcp) };
    });
    expect(limited.load).toBeLessThan(3000);
    expect(limited.lcp).toBeGreaterThan(0);
    expect(limited.lcp).toBeLessThan(3000);
    writeFileSync(
      'artifacts/performance-4g.json',
      JSON.stringify(
        { conditions: '4 Mbps download, 150 ms latency, CPU x4, cache disabled', ...limited },
        null,
        2,
      ),
    );
    console.log(`Rendimiento 4G limitado: ${JSON.stringify(limited)}`);
  }
});
