import { expect, test, type Page } from '@playwright/test';
import { accessibilityFaults, openPage, wide, withFindings } from './utils/countyRecords';

/* The test server answers with the same published budget figures as the live one. */

const counties = (page: Page) => page.locator('#county-spending-heading');
const title = (page: Page) => page.getByRole('heading', { level: 1, name: 'Where did the counties’ money go?' });

test('the figures and their sources are there before any script runs', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto('/transparency');
    await expect(page).toHaveTitle('Where did the counties’ money go? | AuditGava');
    await expect(page.getByText('Counties were given KES 648 billion in 2025/26, and spent 497 billion.')).toBeVisible();
    await expect(page.getByText('Only Makueni’s accounts got a clean report for 2024/25.')).toBeVisible();
    await expect(page.getByRole('heading', { name: '189 building projects have stopped' })).toBeVisible();
    await expect(page.locator('#transparency-flow').getByRole('link', { name: /Controller of Budget, p\. 42 and 44/ })).toHaveAttribute('href', /^https:\/\/cob\.go\.ke\/.*#page=42$/);
    await expect(page.locator('#transparency-flow').getByRole('link', { name: /Auditor-General, p\. 685 to 687/ })).toHaveAttribute('href', /#page=685$/);
  } finally {
    await context.close();
  }
});

test('a whole row opens its county, and the list grows with the keyboard', async ({ page }) => {
  await openPage(page, '/transparency');
  const rows = counties(page).getByRole('list').first().getByRole('listitem');
  await expect(rows).toHaveCount(6);
  await expect(rows.first()).toContainText('Siaya');
  const more = counties(page).getByRole('button', { name: 'Show 10 more' }).filter({ visible: true });
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(rows).toHaveCount(16);
  await expect(rows.nth(6).getByRole('link')).toBeFocused();
  // Away from the name, on the note itself.
  await rows.first().click();
  await expect(page).toHaveURL(/\/counties\/siaya$/);
  await page.goBack();
  await expect(title(page)).toBeVisible();
});

test('a reader can look for a county, and turn the order around', async ({ page }) => {
  await openPage(page, '/transparency');
  await counties(page).getByRole('searchbox', { name: 'Find a county' }).fill('muranga');
  await expect(counties(page).getByRole('link', { name: 'Murang’a' })).toHaveAttribute('href', /^\/counties\/Murang/);
  await counties(page).getByRole('searchbox', { name: 'Find a county' }).fill('');
  await counties(page).getByRole('combobox', { name: 'Order' }).selectOption('highest');
  await expect(counties(page).getByRole('heading', { name: 'Every county, highest first' })).toBeVisible();
  await expect(counties(page).getByRole('link', { name: 'Siaya' })).toHaveCount(0);
});

test('a year is in the address, and three months are never judged as a year', async ({ page }) => {
  await openPage(page, '/transparency');
  await page.getByRole('combobox', { name: 'Year' }).selectOption('2026-27');
  await expect(page).toHaveURL(/\/transparency\?year=2026-27$/);
  await expect(page.getByText('Counties were given KES 652 billion for the year, and spent 79 billion. 2026/27, first 3 months.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: '3. Not spent yet' })).toBeVisible();
  await expect(page.getByRole('main').locator('[data-wrong], [data-tone="red"], [data-tone="amber"]')).toHaveCount(0);
  await openPage(page, '/transparency?year=2019-20');
  await expect(page.getByRole('combobox', { name: 'Year' })).toHaveValue('2025-26');
});

test('a failed read never replaces a good figure or becomes a zero, and a new year can be tried again', async ({ page }) => {
  await openPage(page, '/transparency');
  let down = true;
  await page.route(url => url.pathname.endsWith('/budget-records/counties'), route => down ? route.fulfill({ status: 500, json: { detail: 'down' } }) : route.continue());
  await page.getByRole('combobox', { name: 'Year' }).selectOption('2024-25');
  await expect(page.getByText('Did not load')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('main')).not.toContainText(/KES|NaN/);
  down = false;
  await page.getByRole('button', { name: 'Try again' }).press('Enter');
  await expect(page.getByText('Counties were given KES 602 billion in 2024/25, and spent 471 billion.')).toBeVisible();
});

test('the number of audit findings is in each row when it is known', async ({ page }) => {
  await withFindings(page);
  await openPage(page, '/transparency');
  await expect(counties(page).getByRole('listitem').first()).toContainText(/Audit findings\s*195/);
});

for (const width of [320, 390, 768, 1280]) {
  test(`nothing runs off the side at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await openPage(page, '/transparency');
    await expect(title(page)).toBeVisible();
    expect(await wide(page)).toBe(0);
    if (width < 700) await expect(counties(page).getByRole('listitem').filter({ visible: true })).toHaveCount(4);
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`has no detected accessibility faults in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await openPage(page, '/transparency');
    await expect(title(page)).toBeVisible();
    expect(await accessibilityFaults(page)).toEqual([]);
  });
}
