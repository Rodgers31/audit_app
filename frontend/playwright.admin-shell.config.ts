import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

for (const name of ['.env', '.env.local', '.env.production', '.env.production.local']) {
  if (existsSync(resolve(__dirname, name))) throw new Error(`Admin shell fixture refuses ${name}; use a clean checkout`);
}

const port = process.env.ADMIN_SHELL_PORT ?? '3137';
const api = `http://127.0.0.1:${process.env.ADMIN_SHELL_API_PORT ?? 8137}`;

// This suite builds the actual app, including RootLayout, middleware, providers,
// Navigation, /admin layout, /status and the unmodified production CSS pipeline.
// Run locally with npm run test:admin-shell; no hosted workflow is enabled here.
// ADMIN_SHELL_PORT and ADMIN_SHELL_API_PORT move it to other ports, ADMIN_BROWSER names a browser that
// is already on the computer, and ADMIN_SHELL_RUNNING=1 uses a build and fixture server already started.
export default defineConfig({
  testDir: './browser-fixtures/admin-shell',
  testMatch: '*.spec.ts',
  outputDir: './test-results/admin-shell',
  workers: 1,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 12_000 },
  reporter: [['list']],
  use: { baseURL: `http://127.0.0.1:${port}`, ...devices['Desktop Chrome'],
    launchOptions: process.env.ADMIN_BROWSER ? { executablePath: process.env.ADMIN_BROWSER } : {},
    screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  webServer: process.env.ADMIN_SHELL_RUNNING ? undefined : [
    { command: 'node browser-fixtures/admin-shell/service.cjs', url: `${api}/health`, reuseExistingServer: false },
    {
      command: `npm run build && npm start -- --hostname 127.0.0.1 --port ${port}`,
      url: `http://127.0.0.1:${port}`, timeout: 240_000, reuseExistingServer: false,
      env: { CIRCLE_NODE_TOTAL: '3', NEXT_TELEMETRY_DISABLED: '1', INTERNAL_API_URL: api, NEXT_PUBLIC_API_URL: api, NEXT_PUBLIC_SUPABASE_URL: api, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'inert-shell-anon-key' },
    },
  ],
});
