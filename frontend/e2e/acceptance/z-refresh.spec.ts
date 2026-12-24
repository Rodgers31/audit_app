import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const exec = promisify(execFile);

const api = 'http://127.0.0.1:8125';
async function refresh(secret = 'browser-test-only-secret') {
  return (await exec(process.env.BROWSER_TEST_PYTHON || 'python', ['../backend/tests/run_browser_refresh.py'], {
    encoding: 'utf8', env: { ...process.env, REVALIDATE_SECRET: secret },
  })).stdout;
}

// The county pages read the published figures that ship with the server, so this
// change shows in the API. That a change also reaches a rendered page is checked
// by debt.spec.ts, on a page that follows a changing figure.
test('accepted fixture change passes the signed workflow, and the county page is drawn again', async ({ page, request }) => {
  const before = await request.get(`${api}/api/v1/counties`);
  expect(before.status()).toBe(200);
  expect((await before.json()).find((c: any) => c.code === '047').total_budget).toBe(100000000000);
  await page.goto('/counties');
  await expect(page.getByRole('heading', { level: 1, name: 'How is my county doing?' })).toBeVisible();

  expect((await request.post(`${api}/__fixture/budget/125000000000`)).ok()).toBeTruthy();
  // Positive control: the real backend cache still serves the old value.
  const stale = await request.get(`${api}/api/v1/counties`);
  expect((await stale.json()).find((c: any) => c.code === '047').total_budget).toBe(100000000000);
  expect(stale.headers()['cache-control']).toBe('no-store');

  // Missing config and denied invalidation must stop BEFORE frontend revalidation.
  for (const secret of ['', 'wrong-test-key']) {
    await refresh(secret).then(
      () => { throw new Error('refresh unexpectedly succeeded'); },
      (error) => {
        expect(error.code).toBe(1);
        const stdout = String(error.stdout);
        expect(stdout).not.toContain('Revalidate the prerendered pages');
        expect(stdout).toContain(secret ? 'HTTP Error 401' : 'REVALIDATE_SECRET');
      },
    );
  }
  const receipt = await refresh();
  expect(receipt).toMatch(/backend signed acknowledgment verified[\s\S]*pages signed acknowledgment verified/);
  const changed = await request.get(`${api}/api/v1/counties`);
  expect((await changed.json()).find((c: any) => c.code === '047').total_budget).toBe(125000000000);

  await page.route('**/api/v1/**', route => route.abort());
  await page.reload();
  // The browser reads nothing here: what is on the page came from the server.
  await expect(page.getByRole('heading', { level: 1, name: 'How is my county doing?' })).toBeVisible();
  await expect(page.getByRole('list', { name: /first$/ }).getByRole('listitem')).toHaveCount(47);
});
