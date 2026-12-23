import { expect, test } from '@playwright/test';

/* The test server answers with the same published figures as the live one. */

const year = 'Budget year';

test('a past year opens from its address and Back returns to it', async ({ page }) => {
  await page.goto('/budget');
  await expect(page.getByRole('heading', { name: 'Where do my taxes go?', level: 1 })).toBeVisible();
  await expect(page.getByText(/plans to spend KES 4\.79 trillion this year/)).toBeVisible();
  await page.getByRole('combobox', { name: year }).selectOption('2024-25');
  await expect(page).toHaveURL(/\/budget\?year=2024-25$/);
  await expect(page.getByText(/The government spent KES 3\.98 trillion in 2024\/25/)).toBeVisible();
  await expect(page).toHaveTitle('Where did my taxes go? Kenya’s 2024/25 budget | AuditGava');
  await page.goBack();
  await expect(page.getByRole('combobox', { name: year })).toHaveValue('2026-27');
  await expect(page.getByText(/plans to spend KES 4\.79 trillion this year/)).toBeVisible();
});

for (const [address, spent] of [['2025-26', /The government spent KES 4\.\d\d trillion in 2025\/26/], ['2023-24', /The government spent KES 3\.61 trillion in 2023\/24/]] as const) {
  test(`${address} arrives with its figures and title before any script runs`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, javaScriptEnabled: false, userAgent: 'Twitterbot/1.0' });
    const page = await context.newPage();
    try {
      await page.goto(`/budget?year=${address}`);
      await expect(page.getByText(spent)).toBeVisible();
      await expect(page).toHaveTitle(new RegExp(address.replace('-', '/')));
      await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', new RegExp(address.replace('-', '/')));
    } finally {
      await context.close();
    }
  });
}

test('a group of ministries shows who got the money, what was promised and what the auditor questioned', async ({ page }) => {
  await page.goto('/budget?year=2025-26&group=health');
  const group = page.locator('#budget-execution');
  await expect(group.getByRole('heading', { name: 'Health', exact: true })).toBeVisible();
  await expect(group.getByRole('link', { name: /Auditor-General/ })).toHaveAttribute('href', /^https:\/\/oagkenya\.go\.ke\/.*#page=266$/);
  await group.getByRole('button', { name: /^Education/ }).press('Enter');
  await expect(page).toHaveURL(/group=education/);
  await expect(group.getByRole('heading', { name: 'Education', exact: true })).toBeVisible();
});

test('a year with no ministry report says so instead of showing zeros', async ({ page }) => {
  await page.goto('/budget?year=2023-24');
  await expect(page.getByText('What each ministry spent in 2023/24')).toBeVisible();
  await expect(page.locator('#budget-execution')).toHaveCount(0);
  await expect(page.getByRole('main')).not.toContainText(/KES 0(?!\.)\b/);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });

  test('a group opens under its own row, closes again, and nothing runs off the side', async ({ page }) => {
    await page.goto('/budget');
    const health = page.getByRole('button', { name: /^Health/ });
    await health.scrollIntoViewIfNeeded();
    const before = (await health.boundingBox())!.y;
    await health.tap();
    await expect(health).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('heading', { name: 'Health', exact: true })).toBeVisible();
    await expect.poll(async () => Math.abs((await health.boundingBox())!.y - before)).toBeLessThan(3);
    await health.tap();
    await expect(health).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('button', { name: /^Trade/ })).toBeHidden();
    await page.getByRole('button', { name: 'Show 4 more' }).tap();
    await expect(page.getByRole('button', { name: /^Trade/ })).toBeVisible();
    for (const width of [360, 390, 768]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
  });
});
