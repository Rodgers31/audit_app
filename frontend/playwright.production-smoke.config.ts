import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './browser-fixtures/production-smoke',
  outputDir: 'test-results/production-ui',
  reporter: [
    ['list'],
    ['json', { outputFile: 'test-results/production-ui/results.json' }],
  ],
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: 2,
  retries: 1,
  forbidOnly: true,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'https://www.auditgava.com',
    locale: 'en-KE',
    serviceWorkers: 'block',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
});
