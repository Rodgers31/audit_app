import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const frontend = resolve(__dirname, '../..');
for (const name of ['.env', '.env.local', '.env.development', '.env.development.local']) {
  if (existsSync(resolve(frontend, name))) throw new Error('Use a clean checkout for the corrections fixture.');
}

// npx playwright test --config browser-fixtures/corrections/playwright.config.ts
export default defineConfig({
  testDir: __dirname,
  testMatch: '*.spec.ts',
  outputDir: '../../test-results/corrections',
  workers: 1,
  timeout: 60_000,
  use: { baseURL: 'http://127.0.0.1:3264', browserName: 'chromium', trace: 'retain-on-failure' },
  webServer: [
    {
      command: 'node browser-fixtures/corrections/auth.cjs',
      cwd: frontend, url: 'http://127.0.0.1:8264/health', reuseExistingServer: false,
    },
    {
      command: 'env -i PATH="$PATH" HOME="$HOME" TMPDIR="$TMPDIR" NEXT_TELEMETRY_DISABLED=1 CIRCLE_NODE_TOTAL=3 AUDITGAVA_CORRECTIONS_FIXTURE=1 NEXT_PUBLIC_AUDITGAVA_CORRECTIONS_ENABLED=true NEXT_PUBLIC_API_URL=http://127.0.0.1:8264 NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:8264 NEXT_PUBLIC_SUPABASE_ANON_KEY=corrections-synthetic-key node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port 3264',
      cwd: frontend, url: 'http://127.0.0.1:3264/corrections', reuseExistingServer: false, timeout: 120_000,
    },
  ],
});
