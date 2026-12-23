import { expect, test } from '@playwright/test';
import { openPage } from './utils/countyRecords';

for (const path of ['/counties', '/counties/001', '/transparency', '/sources', '/accountability/unaccounted-funds', '/debt', '/budget']) {
  test(`${path} — handles failed browser reads without certifying unavailable data`, async ({ page }) => {
    const errors: string[] = []; page.on('pageerror', err => errors.push(err.message));
    let calls = 0;
    // Two hours on, the figures the server sent to these pages are read again.
    const sent = { '/counties': 'Only 1 of 47 counties got a clean report', '/counties/001': 'Nairobi County', '/transparency': 'Where did the counties’ money go?' }[path];
    if (sent) await page.clock.setFixedTime(new Date(Date.now() + 2 * 60 * 60 * 1000));
    const budgetFreshness = path === '/budget' ? page.waitForResponse('**/api/v1/data/freshness') : undefined;
    await page.route('**/api/v1/**', route => {
      calls++;
      return route.fulfill({ status: 500, json: { detail: 'Synthetic failed read' } });
    });
    await page.goto(path);
    await expect.poll(() => calls).toBeGreaterThan(0);
    if (path === '/budget') {
      // Browser routing cannot replace the successful SSR fiscal record. A
      // failed freshness read must leave the verdict absent.
      await expect(page.getByRole('heading', { name: 'KES 180B approved for FY 2025/26' })).toBeVisible();
      expect((await budgetFreshness)?.status()).toBe(500);
      await expect(page.getByText(/^(?:Up to date|May be stale|Out of date|Freshness unknown)(?: ·|$)/)).toHaveCount(0);
    } else if (sent) {
      // A failed read must not replace a good figure, nor turn one into a zero.
      await expect(page.getByRole('heading', { name: sent }).first()).toBeVisible();
      await expect(page.getByRole('main')).not.toContainText(/KES 0(?![.\d])|NaN/);
    } else {
      await expect(page.locator('body')).toContainText(/Failed to load|unavailable|could not|error|Something went wrong|try again|retry|No data/i);
      // The server already sent these two pages their figures. Two hours on, the browser asks again.
      const money = path === '/budget' ? /plans to spend KES 4\.79 trillion/ : path === '/debt' ? /KES 13\.53 trillion on 30 September 2026/ : null;
      if (money) await page.clock.setFixedTime(Date.now() + 2 * 60 * 60 * 1000);
      if (money) {
        // A failed read must not replace a good figure, nor turn one into a zero.
        await expect(page.getByText(money)).toBeVisible();
        await expect(page.getByRole('main')).not.toContainText(/KES 0(?!\.)\b|NaN/);
    }
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.getByRole('contentinfo')).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test('/transparency shows a loading state before a new year arrives', async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await openPage(page, '/transparency');
  await page.route(url => url.pathname === '/api/v1/budget-records/counties', async route => { await pending; await route.continue(); });
  await page.getByRole('combobox', { name: 'Year' }).selectOption('2024-25');
  await expect(page.getByText('Loading the counties’ figures')).toBeAttached();
  await expect(page.getByRole('main')).not.toContainText(/KES|Did not load/);
  release();
  await expect(page.getByText('Counties were given KES 602 billion in 2024/25, and spent 471 billion.')).toBeVisible();
});
