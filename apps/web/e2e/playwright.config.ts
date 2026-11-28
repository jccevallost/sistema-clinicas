import { defineConfig, devices } from '@playwright/test';
import { apiEnv, API_PORT, WEB_PORT, ROOT } from './env';

/**
 * Prueba visual de punta a punta del panel. Levanta su propia API (puerto 3101, base dental_test)
 * y su propio panel (5180): no toca la clínica demo. Con `pnpm test:visual` se ve el navegador.
 */
export default defineConfig({
  testDir: '.',
  testMatch: /.*\.e2e\.ts$/,
  globalSetup: './fixture.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 180_000,
  reporter: [['list'], ['html', { open: 'never', outputFolder: `${ROOT}/.local/e2e-reporte` }]],
  outputDir: `${ROOT}/.local/e2e-resultados`,
  use: {
    actionTimeout: 15_000,
    navigationTimeout: 20_000,
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { slowMo: Number(process.env.SLOWMO ?? 0) },
    viewport: { width: 1366, height: 860 },
    locale: 'es-EC',
    timezoneId: 'America/Guayaquil',
  },
  projects: [
    {
      name: 'chrome',
      use: {
        ...devices['Desktop Chrome'],
        channel: 'chrome',
        viewport: { width: 1366, height: 860 },
      },
    },
  ],
  webServer: [
    {
      command: 'node ../web/e2e/api-with-simulator.mjs',
      cwd: `${ROOT}/apps/api`,
      url: `http://127.0.0.1:${API_PORT}/health`,
      reuseExistingServer: false,
      env: { DATABASE_URL: apiEnv.TEST_DATABASE_URL!, PORT: String(API_PORT) },
    },
    {
      command: `npx vite ${process.env.E2E_PREVIEW === '1' ? 'preview' : ''} --port ${WEB_PORT} --host 127.0.0.1 --strictPort`,
      cwd: `${ROOT}/apps/web`,
      url: `http://127.0.0.1:${WEB_PORT}`,
      reuseExistingServer: false,
      env: { API_PROXY_TARGET: `http://127.0.0.1:${API_PORT}` },
    },
  ],
});
