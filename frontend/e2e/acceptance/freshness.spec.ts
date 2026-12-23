import { expect, test, type Page } from '@playwright/test';

const publication = (source: string, last_updated: string, status = 'fresh') => ({
  source, label: source, status, last_updated,
  covers_through: 'FY2025/26 9M', update_frequency: 'Quarterly',
});
const cob = publication('COB', '2025-10-10');
const freshnessURL = '**/api/v1/data/freshness';
const freshnessVerdict = /^(?:Up to date|May be stale|Out of date|Freshness unknown)(?: ·|$)/;

async function openCounties(page: Page, sources: readonly ReturnType<typeof publication>[]) {
  await page.route(freshnessURL, route => route.fulfill({ json: { sources } }));
  const response = page.waitForResponse(freshnessURL);
  await page.goto('/counties');
  expect((await response).ok()).toBe(true);
  await expect(page.getByRole('heading', { name: 'County Explorer', level: 1 })).toBeVisible();
}

for (const [name, sources, label] of [
  ['complete', [cob], 'Up to date'],
  ['stale', [{ ...cob, status: 'stale' }], 'May be stale'],
] as const) {
  test(`county freshness is ${name}`, async ({ page }) => {
    await openCounties(page, sources);
    const verdict = page.getByText(label, { exact: true });
    await expect(verdict).toBeVisible();
    await expect(verdict.locator('..')).toHaveText(`${label} · Data as of 10 Oct 2025 · COB`);
    await expect(page.getByText(freshnessVerdict)).toHaveCount(1);
  });
}

test('unavailable freshness evidence leaves the verdict absent', async ({ page }) => {
  await openCounties(page, []);
  await expect(page.getByText(freshnessVerdict)).toHaveCount(0);
  await expect(page.getByText(/^Checked .* · COB/)).toHaveCount(0);
});

test('no JavaScript readers receive the counties without a freshness verdict', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto('/counties');
    await expect(page.getByRole('heading', { name: 'County Explorer', level: 1 })).toBeVisible();
    await expect(page.getByText(freshnessVerdict)).toHaveCount(0);
    await expect(page.getByText('Checking data freshness…', { exact: true })).toHaveCount(0);
  } finally {
    await context.close();
  }
});
