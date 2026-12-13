import { expect, test } from '@playwright/test';
import { stockRow } from '../test/fixtures/debtStock';
import { registerApiMocks } from './utils/mockApi';

const early = stockRow(2013, '12', 2_111_551_740_000);
const prior = stockRow(2024, '12', 12_300_629_600_000);
const latest = stockRow(2025, '06', 11_097_471_100_001.25);
const timeline = [latest, early, prior];

test.beforeEach(async ({ page }) => {
  await registerApiMocks(page);
  await page.route('**/api/v1/debt/timeline', route => route.fulfill({ json: { status: 'success', timeline } }));
});

test('reads dates and exact stock through the keyboard without mixing GDP or unequal months', async ({ page }) => {
  await page.goto('/debt');
  const history = page.getByRole('region', { name: 'Public debt over time' });
  await expect(history).toContainText('KES 2.11T in December 2013 · KES 11.10T in June 2025');
  await expect(history).not.toContainText(/10-year|Debt rose|Debt fell|GDP/);
  await expect(history.locator('[data-debt-line-segment]')).toHaveCount(2);
  const readout = history.locator('[aria-live=polite]');
  await expect(readout).toHaveText('June 2025 · KES 11.10T');
  const chooser = history.getByRole('combobox', { name: 'Choose a year' });
  await chooser.focus();
  await chooser.press('ArrowUp');
  await expect(readout).toHaveText('December 2024 · KES 12.30T');
  await expect(chooser).toBeFocused();
  await history.getByText('Read chart data', { exact: true }).press('Enter');
  const table = history.getByRole('table', { name: 'Debt figures by year' });
  const current = table.getByRole('rowheader', { name: 'June 2025' }).locator('..');
  await expect(current).toContainText('KES 11,097,471,100,001.25');
  await expect(current.getByRole('link')).toHaveAttribute('href', 'https://www.centralbank.go.ke/synthetic-stock-2025.pdf#page=56');
  await expect(table.getByRole('rowheader', { name: '2014', exact: true }).locator('..')).toContainText('Unavailable');
});

test('the debt chart and section navigation work without Array.findLast or Array.findLastIndex', async ({ page }) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(Array.prototype, 'findLast');
    Reflect.deleteProperty(Array.prototype, 'findLastIndex');
  });
  await page.goto('/debt');
  const history = page.getByRole('region', { name: 'Public debt over time' });
  await expect(history.locator('[aria-live=polite]')).toHaveText('June 2025 · KES 11.10T');
  const sections = page.getByRole('navigation', { name: 'On this page', exact: true });
  const cost = sections.getByRole('link', { name: /Cost over time/ });
  await cost.click();
  await expect(page.getByRole('heading', { name: 'The cost of debt over time' })).toBeVisible();
  await expect(cost).toHaveAttribute('aria-current', 'location');
});

test.describe('on a phone', () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 820 }, reducedMotion: 'reduce' });

  test('taps the plot and keeps the current date readable above it at phone widths', async ({ page }) => {
    await page.goto('/debt');
    const history = page.getByRole('region', { name: 'Public debt over time' });
    const plot = history.locator('[data-debt-plot-target]');
    const readout = history.locator('[aria-live=polite]');
    await expect(readout).toHaveText('June 2025 · KES 11.10T');
    const bounds = (await plot.boundingBox())!;
    await plot.tap({ position: { x: Math.round(bounds.width * 0.05), y: Math.round(bounds.height / 2) } });
    await expect(readout).toHaveText('December 2013 · KES 2.11T');
    await expect(history.getByRole('link')).toHaveAttribute('href', 'https://www.centralbank.go.ke/synthetic-stock-2013.pdf#page=56');
    expect((await readout.boundingBox())!.y).toBeLessThan((await plot.boundingBox())!.y);
    expect((await history.getByRole('combobox').boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const table = history.getByRole('table', { name: 'Debt figures by year' });
    await history.getByText('Read chart data', { exact: true }).tap();
    // Let the native disclosure receive its touch activation before resizing.
    await expect(table).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 820 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await expect(table).toBeVisible();
    }
  });

  test('updates the chart readout while scrubbing across a missing year', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'This test uses Chromium’s raw touch input');
    await page.goto('/debt');
    const history = page.getByRole('region', { name: 'Public debt over time' });
    const plot = history.locator('[data-debt-plot-target]');
    const readout = history.locator('[aria-live=polite]');
    await expect(readout).toHaveText('June 2025 · KES 11.10T');
    await plot.scrollIntoViewIfNeeded();
    const box = (await plot.boundingBox())!;
    const y = box.y + box.height / 2;
    const touch = await page.context().newCDPSession(page);
    try {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width * 0.05, y }] });
      try {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + box.width * 0.5, y }] });
        await expect(readout).toHaveText('2019 · Unavailable');
      } finally {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      }
    } finally {
      await touch.detach();
    }
  });
});
