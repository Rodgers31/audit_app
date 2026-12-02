import { expect, test, type Locator } from '@playwright/test';
import { fetchBrowserFixture } from './utils/browserFixtureResponse';

async function expectUnclippedText(locator: Locator) {
  await expect(locator).toBeVisible();
  expect(await locator.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
}

test.use({ hasTouch: true, reducedMotion: 'reduce' });

test('sector execution keeps the complete label and percentage readable and exposes the row details', async ({ page }) => {
  const sector = 'Environment Protection, Water, and Natural Resources';
  // Age the SSR fixture in this browser so the execution panel reads the rows below.
  await page.clock.setFixedTime(Date.now() + 2 * 60 * 60 * 1000);
  await page.route('**/api/v1/budget/enhanced', async route => {
    const response = await fetchBrowserFixture(() => route.fetch());
    await route.fulfill({ response, json: {
      ...await response.json(),
      execution_fiscal_year: 'FY2025/26',
      execution_by_sector: [
        { sector, allocated: 12e9, spent: 9.36e9, unspent: 2.64e9, execution_rate: 78 },
        { sector: 'Education', allocated: 140e9, spent: 139.5e9, unspent: 500e6, execution_rate: 99.6 },
        { sector: 'Health', allocated: 10e9, spent: 11e9, unspent: -1e9, execution_rate: 110 },
      ],
    } });
  });

  await page.setViewportSize({ width: 360, height: 820 });
  await page.goto('/budget');
  const row = page.getByRole('button', { name: new RegExp(`^${sector} `) });
  for (const width of [320, 360, 390, 768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 820 });
    await expectUnclippedText(row);
    await expectUnclippedText(row.getByText(sector, { exact: true }));
    await expectUnclippedText(row.getByText('78% spent', { exact: true }));
  }
  await expect(page.getByRole('button', { name: /^Education / })).toContainText('KES 500.0M');
  await expect(row.getByText('KES 2.6B', { exact: true })).toHaveClass(/text-signal-caution/);
  await expect(page.getByRole('button', { name: /^Health / })).toHaveAccessibleName(/KES 1\.0B above revised allocation/);

  await page.setViewportSize({ width: 360, height: 820 });
  await expect(row).toHaveAttribute('aria-expanded', 'false');
  await row.tap();
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  const details = page.locator(`[id="${await row.getAttribute('aria-controls')}"]`);
  await expect(details).toBeVisible();
  await expect(details).toHaveText('The spending percentage divides actual expenditure by the revised gross estimate for this sector.');
  await row.tap();
  await expect(details).toBeHidden();

  await row.focus();
  await row.press('Enter');
  await expect(details).toBeVisible();
  await row.press('Escape');
  await expect(details).toBeHidden();
  await expect(row).toBeFocused();
});
