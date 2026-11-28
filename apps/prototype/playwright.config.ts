import { defineConfig, devices } from '@playwright/test';
import { readFileSync } from 'node:fs';
const local = Object.fromEntries(
  readFileSync('apps/prototype/.env.local', 'utf8')
    .trim()
    .split('\n')
    .map((line) => {
      const i = line.indexOf('=');
      return [line.slice(0, i), line.slice(i + 1)];
    }),
);
const database = new URL(local.DATABASE_URL);
database.pathname = '/prototipo_test';
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:3001',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], channel: 'chrome' } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: 'pnpm --filter @dental/prototype start --port 3001',
    url: 'http://127.0.0.1:3001',
    reuseExistingServer: false,
    env: {
      DATABASE_URL: database.toString(),
      APP_ORIGIN: 'http://127.0.0.1:3001',
      SESSION_SECURE: 'false',
      APP_LOG_DIR: process.cwd() + '/.local/test-logs',
    },
  },
});
