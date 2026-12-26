import { expect, test, type Page } from '@playwright/test';

/* The test server answers with the same published figures as the live one, but it has no list of loans. */

const LOANS = {
  total_outstanding: 1_840_540_000_000, total_loans: 2,
  loans: [
    { id: 1, lender: 'Multilateral (World Bank-IDA)', lender_type: 'external_multilateral', outstanding_numeric: 1_690_000_000_000, issue_date: '2025-12-31',
      annual_service_cost: 22_300_000_000, annual_service_basis: 'published', annual_service_label: 'Interest paid, 2025', annual_service_source: { url: 'https://api.worldbank.org/v2/interest' } },
    { id: 2, lender: 'Bilateral (Japan)', lender_type: 'external_bilateral', outstanding_numeric: 150_540_000_000, issue_date: '2025-12-31' },
  ],
};
const withLoans = (page: Page) => page.route('**/api/v1/debt/loans', route => route.fulfill({ json: LOANS }));

test('the debt, the share and the limit arrive before any script runs', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false, userAgent: 'Twitterbot/1.0' });
  const page = await context.newPage();
  try {
    await page.goto('/debt');
    await expect(page.getByText('KES 13.53 trillion on 30 September 2026. That is KES 235,000 for every person in Kenya.')).toBeVisible();
    await expect(page.getByText(/The legal limit is 55% of the size of the economy, or 60% at the very most\. Kenya is at 67%\./)).toBeVisible();
    await expect(page).toHaveTitle('How much does Kenya owe? The national debt | AuditGava');
    await expect(page.locator('meta[property="og:description"]')).toHaveAttribute('content', /KES 13\.53 trillion on 30 September 2026/);
  } finally {
    await context.close();
  }
});

test('each box opens its report at the page', async ({ page }) => {
  await page.goto('/debt');
  await expect(page.locator('#debt-limit').getByRole('link', { name: 'Treasury debt report, p. 22' })).toHaveAttribute('href', /#page=22$/);
  await expect(page.locator('#debt-limit').getByRole('link', { name: 'IMF and World Bank, p. 132, October 2024' })).toHaveAttribute('href', /#page=132$/);
  await expect(page.locator('#debt-lenders').getByRole('link', { name: /The National Treasury, p\. 4/ })).toHaveAttribute('href', /#page=4$/);
  await expect(page.locator('#pending-bills').getByRole('link', { name: /Controller of Budget, p\. 53/ })).toHaveAttribute('href', /#page=53$/);
});

test('sections keep their old addresses', async ({ page }) => {
  for (const id of ['debt-lenders', 'debt-cost', 'debt-maturity', 'debt-stock', 'pending-bills']) {
    await page.goto(`/debt#${id}`);
    await expect(page.locator(`#${id}`)).toBeInViewport();
  }
});

test('every loan opens from the keyboard, and typing keeps the cursor in the search box', async ({ page }) => {
  await withLoans(page);
  await page.goto('/debt');
  await page.locator('#debt-lenders').getByRole('button', { name: 'See every loan' }).press('Enter');
  const list = page.locator('#loan-register');
  await expect(list.getByRole('heading', { name: 'Every loan' })).toBeFocused();
  await expect(list.getByRole('row')).toHaveCount(3);
  const search = list.getByRole('searchbox', { name: 'Search for a lender' });
  await search.focus();
  await page.keyboard.type('japan');
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('japan');
  await expect(list.getByRole('row')).toHaveCount(2);
  await expect(page).toHaveURL(/\/debt\?lender=japan#loan-register$/);
  await page.keyboard.type(' zzz');
  await expect(list.getByText(/Nothing found/)).toBeVisible();
  await expect(search).toBeFocused();
  await list.getByRole('button', { name: /Clear/ }).click();
  await expect(list.getByRole('row')).toHaveCount(3);
});

test('a loan list that fails can be tried again, and the rest of the page stays', async ({ page }) => {
  await page.route('**/api/v1/debt/loans', route => route.fulfill({ status: 503, json: { detail: 'Synthetic outage' } }));
  await page.goto('/debt?lender=Bilateral+%28Japan%29#loan-register');
  const list = page.locator('#loan-register');
  await expect(list.getByText('Did not load')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/That is KES 235,000 for every person/)).toBeVisible();
  await withLoans(page);
  await list.getByRole('button', { name: 'Try again' }).click();
  await expect(list.getByRole('searchbox')).toHaveValue('Bilateral (Japan)');
  await expect(list.getByRole('row', { name: /Japan/ })).toContainText('KES 150.54B');
  await expect(list.getByRole('row', { name: /Japan/ })).toContainText('Not published');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });

  test('nothing runs off the side, with the loan list open', async ({ page }) => {
    await withLoans(page);
    await page.goto('/debt#loan-register');
    await expect(page.locator('#loan-register').getByText('World Bank-IDA')).toBeVisible();
    for (const width of [320, 360, 390, 768]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
  });
});
