import { defineConfig, devices } from '@playwright/test';

// Measures a build that is already running (see browser-fixtures/admin-speed/measure.spec.ts):
//   node browser-fixtures/admin-shell/service.cjs &
//   npm run build && npm start -- --hostname 127.0.0.1 --port 3137 &
// with the five settings playwright.admin-shell.config.ts gives its own build.
// ADMIN_SHELL_PORT and ADMIN_SHELL_API_PORT move both to other ports.
export default defineConfig({
  testDir: './browser-fixtures/admin-speed',
  testMatch: '*.spec.ts',
  outputDir: './test-results/admin-speed',
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: [['list']],
  use: { baseURL: `http://127.0.0.1:${process.env.ADMIN_SHELL_PORT ?? 3137}`, ...devices['Desktop Chrome'],
    // Use a browser that is already on the computer instead of Playwright's own download.
    launchOptions: process.env.ADMIN_BROWSER ? { executablePath: process.env.ADMIN_BROWSER } : {} },
});
