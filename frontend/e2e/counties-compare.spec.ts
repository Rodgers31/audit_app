import { expect, test, type Page } from '@playwright/test';
import { accessibilityFaults, openPage, wide, withFindings } from './utils/countyRecords';

const title = (page: Page) => page.getByRole('heading', { level: 1 });

test('the counties are in the address, older numbers included, and the figures need no script', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto('/counties/compare?ids=047,001');
    await expect(title(page)).toHaveText('Mombasa and Nairobi, side by side');
    await expect(page).toHaveTitle('Mombasa and Nairobi, side by side | AuditGava');
    await expect(page.getByRole('main')).toContainText(/Budget spent/);
    await expect(page.getByRole('main').getByRole('link', { name: /Controller of Budget, p\. 43/ }).first()).toBeVisible();
  } finally {
    await context.close();
  }
});

test('changes, adds and removes a county with the keyboard, and a reload keeps them', async ({ page }) => {
  await withFindings(page);
  await openPage(page, '/counties/compare');
  await expect(title(page)).toHaveText('Nairobi and Kiambu, side by side');
  await page.getByRole('button', { name: 'Add a third' }).press('Enter');
  await page.getByRole('combobox', { name: 'Third county' }).selectOption('makueni');
  await expect(page).toHaveURL(/ids=nairobi,kiambu,makueni$/);
  await page.reload();
  await expect(title(page)).toHaveText('Nairobi, Kiambu and Makueni, side by side');
  await expect(page.getByRole('combobox', { name: 'Third county' }).getByRole('option')).toHaveCount(47);
  await page.getByRole('button', { name: 'Remove the third' }).press('Enter');
  await expect(page).toHaveURL(/ids=nairobi,kiambu$/);
  // The one already there changes places instead of showing twice.
  await page.getByRole('combobox', { name: 'First county' }).selectOption('kiambu');
  await expect(title(page)).toHaveText('Kiambu and Nairobi, side by side');
});

test('a level opens that county’s list, which leads back here', async ({ page }) => {
  await withFindings(page);
  await openPage(page, '/counties/compare?ids=nairobi,kiambu');
  await page.getByRole('link', { name: 'Serious 12 in Kiambu' }).click();
  await expect(page).toHaveURL(/\/counties\/kiambu\?tab=auditor&year=all&level=serious&with=nairobi/);
  await page.getByRole('link', { name: 'Back to side by side' }).click();
  await expect(page).toHaveURL(/\/counties\/compare\?ids=kiambu,nairobi$/);
});

test('subjects can be stopped and turned by hand', async ({ page }) => {
  await withFindings(page);
  await openPage(page, '/counties/compare?ids=nairobi,kiambu');
  const chosen = page.getByRole('button', { pressed: true });
  await page.getByRole('button', { name: 'Staff pay' }).press('Enter');
  await expect(chosen).toHaveText('Staff pay');
  await page.getByRole('button', { name: 'Next subject' }).press('Enter');
  await expect(chosen).toHaveText('Unpaid bills');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
});

for (const width of [390, 1280]) {
  test(`figures that do not load can be asked for again by keyboard at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    let down = true;
    await withFindings(page);
    // Only the findings of the newest audit are read in the browser alone.
    await page.route(url => url.pathname === '/api/v1/audit-records/findings', route => down ? route.fulfill({ status: 500, json: { detail: 'down' } }) : route.fallback());
    await openPage(page, '/counties/compare?ids=nairobi,kiambu');
    await page.getByRole('combobox', { name: 'Second county' }).selectOption('makueni');
    const again = page.getByRole('button', { name: 'Try again' }).first();
    await expect(again).toBeVisible({ timeout: 25_000 });
    expect(await wide(page)).toBe(0);
    down = false;
    await again.press('Enter');
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

for (const width of [320, 360, 390, 768, 1280]) {
  test(`three counties fit at ${width}px`, async ({ page }) => {
    await withFindings(page);
    await page.setViewportSize({ width, height: 844 });
    await openPage(page, '/counties/compare?ids=nandi,tana-river,elgeyo-marakwet');
    await expect(title(page)).toBeVisible();
    await expect(page.getByText('Nandi did not report its unpaid bills for 30 June 2026.')).toBeVisible();
    expect(await wide(page)).toBe(0);
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`has no detected accessibility faults in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await withFindings(page);
    await openPage(page, '/counties/compare?ids=nairobi,kiambu');
    await expect(page.getByRole('button', { name: 'Staff pay' })).toBeVisible();
    expect(await accessibilityFaults(page)).toEqual([]);
  });
}
