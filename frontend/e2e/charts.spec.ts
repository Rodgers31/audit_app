import { expect, test } from '@playwright/test';
import { session } from '../browser-fixtures/admin-shell/service.cjs';

// These cases name the original contracts. Financial assertions use the shared
// synthetic API rather than conditionally accepting absent charts or SVG icons.
test.describe('Chart Data Validation - Counties Page', () => {
  test('budget chart displays correct data', async ({ page }) => {
    await page.goto('/counties?layout=table');
    await page.getByPlaceholder('Type to search…').fill('Nairobi');
    await expect(page.locator('table tbody tr')).toHaveCount(1);
    await expect(page.locator('table tbody tr')).toContainText('10.0B');
    await expect(page.getByRole('cell', { name: 'No published rate' })).toBeVisible();
  });
  test('budget values match API response', async ({ page, request }) => {
    const response = await request.get('/api/v1/counties/001');
    expect(response.ok()).toBe(true);
    const county = await response.json();
    expect(county.financial_summary.total_allocation).toBe(10_000_000_000);
    await page.goto('/counties?layout=table');
    await page.getByPlaceholder('Type to search…').fill('Nairobi');
    await expect(page.locator('table tbody tr')).toContainText(`${(county.financial_summary.total_allocation / 1e9).toFixed(1)}B`);
  });
  // Counties now has a rankings table/map, not a togglable chart legend. #291.
  test.fixme('chart legend is interactive', async () => {});
});

test.describe('Chart Data Validation - County Details', () => {
  test('county budget shows exact totals and preserves the missing breakdown', async ({ page }) => {
    await page.goto('/counties/001?tab=budget');
    const budget = page.getByRole('tabpanel', { name: 'Budget', exact: true });
    await expect(budget.getByText('KES 10.00B', { exact: true })).toBeVisible();
    await expect(budget.getByText('KES 6.00B', { exact: true })).toBeVisible();
    await expect(budget.getByText('60.0% execution', { exact: true })).toBeVisible();

    // The fixture publishes totals only.
    await expect(budget.getByText('Not classified in source data', { exact: true })).toHaveCount(2);
    await expect(budget.getByRole('heading', { name: 'Sector Spending', exact: true })).toHaveCount(0);
  });
  // No sector data is supplied; inventing a split to display a tooltip would
  // hide the missing-source behavior. Current totals are checked above. #291.
  test.fixme('county chart tooltips show category details', async () => {});
  test('audit status chart matches data', async ({ page }) => {
    await page.goto('/counties/001');
    await page.getByRole('tab', { name: 'Audit', exact: true }).click();
    await expect(page.locator('main')).toContainText('Synthetic browser finding');
    await expect(page.locator('main')).toContainText('Kshs.1,000,000.');
    await expect(page.getByRole('link', { name: 'Source report, p. 2' }).first()).toHaveAttribute('href', /example\.invalid.*#page=2$/);
  });
});

test.describe('Chart Interactivity', () => {
  // Named quarantines of controls that do not exist in the shipped charts.
  // Tracking #291; preserve follow-up ownership before closing its parent.
  test.fixme('chart zoom controls work', async () => {});
  test('Download on the debt page asks anonymous readers to sign in', async ({ page }) => {
    await page.goto('/debt');
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const button = page.getByRole('button', { name: 'Download. You need to sign in first.', exact: true });
      const box = (await button.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    await page.getByRole('button', { name: 'Download. You need to sign in first.', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Sign in to follow counties' })).toBeVisible();
  });

  test('Download prints the debt page for a signed-in reader', async ({ page, baseURL }) => {
    const fixtureSession = session('editor');
    await page.context().addCookies([{
      name: 'sb-127-auth-token', domain: new URL(baseURL!).hostname, path: '/',
      value: 'base64-' + Buffer.from(JSON.stringify(fixtureSession)).toString('base64url'),
    }]);
    await page.route('**/rest/v1/profiles?**', route => route.fulfill({ json: {
      id: fixtureSession.user.id, email: fixtureSession.user.email, display_name: 'Synthetic reviewer', roles: ['editor'],
    } }));
    await page.addInitScript(() => {
      window.print = () => {
        document.documentElement.dataset.printedTitle = document.title;
        document.documentElement.dataset.printedScope = String(document.body.classList.contains('pdf-export-active'));
      };
    });
    await page.goto('/debt');
    const title = await page.title();
    await page.getByRole('button', { name: 'Download', exact: true }).click();
    const root = page.locator('html');
    await expect(root).toHaveAttribute('data-printed-title', 'AuditGava, Kenya national debt');
    await expect(root).toHaveAttribute('data-printed-scope', 'true');
    await expect(page.locator('body')).not.toHaveClass(/pdf-export-active/);
    await expect(page).toHaveTitle(title);
  });

  test('chart comparison mode works', async ({ page }) => {
    await page.goto('/counties/compare?ids=001,047');
    const comparison = page.getByRole('table', { name: 'County comparison', exact: true });
    await expect(comparison.getByRole('columnheader', { name: /Nairobi/ })).toBeVisible();
    await expect(comparison.getByRole('columnheader', { name: /Mombasa/ })).toBeVisible();
    await expect(comparison).toContainText('10.0B');
    await expect(comparison).toContainText('60.0%');
  });
});

test.describe('Chart Responsiveness', () => {
  for (const [name, width, height] of [['mobile', 375, 667], ['tablet', 768, 1024]] as const) {
    test(`charts resize on ${name} viewport`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/budget');
      const chart = page.locator('#budget-flow').getByRole('img').filter({ visible: true }).first();
      await expect(chart).toBeVisible();
      const box = await chart.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.width).toBeGreaterThan(100);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    });
  }
  test('charts maintain bounds on resize', async ({ page }) => {
    await page.goto('/budget');
    const chart = page.locator('#budget-flow').getByRole('img').filter({ visible: true }).first();
    await expect(chart).toBeVisible();
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect.poll(async () => (await chart.boundingBox())!.width).toBeLessThanOrEqual(768);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(768);
  });
});

test.describe('Chart Accessibility', () => {
  test('every picture on Budget and Debt says what it shows', async ({ page }) => {
    for (const path of ['/budget', '/debt']) {
      await page.goto(path);
      const pictures = page.getByRole('main').getByRole('img');
      expect(await pictures.count()).toBeGreaterThan(5);
      for (const picture of await pictures.all()) expect((await picture.getAttribute('aria-label') ?? '').length).toBeGreaterThan(3);
    }
    await expect(page.getByRole('img', { name: '2025/26: KES 1.87T went to debt. 28 of every 100 shillings raised were left.' }).filter({ visible: true })).toBeVisible();
  });
});
