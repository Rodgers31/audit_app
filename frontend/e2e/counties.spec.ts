import { expect, test, type Page } from '@playwright/test';
import { accessibilityFaults, openPage, wide, withFindings } from './utils/countyRecords';

/* The test server answers with the same published budget figures and verdicts as the live one. */

const title = (page: Page) => page.getByRole('heading', { level: 1, name: 'How is my county doing?' });
const list = (page: Page) => page.getByRole('list', { name: /first$/ });
const land = (page: Page, county: string) => page.getByRole('main').getByRole('button', { name: new RegExp(`^${county}\\.`) });

test('the figures are there before any script runs', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto('/counties?question=spent');
    await expect(page).toHaveTitle('How is my county doing? All 47 counties | AuditGava');
    await expect(page.getByRole('heading', { name: 'Ten counties spent less than 70 of every 100 shillings' })).toBeVisible();
    await expect(list(page).getByRole('listitem')).toHaveCount(47);
    await expect(list(page).getByRole('listitem').first()).toContainText('Siaya');
    await expect(page.getByRole('link', { name: /Controller of Budget, p\. 43 and 44/ }).first()).toHaveAttribute('href', /^https:\/\/cob\.go\.ke\/.*#page=43$/);
  } finally {
    await context.close();
  }
});

test('the question, the region and the county are in the address, and Back returns to them', async ({ page }) => {
  await openPage(page, '/counties');
  await page.getByRole('button', { name: 'Unpaid bills', exact: true }).first().click();
  await expect(page).toHaveURL(/\?question=bills$/);
  await expect(page.getByRole('heading', { name: 'Nairobi owes more than the other 46 counties put together' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Part of Kenya' }).selectOption('nyanza');
  await expect(list(page).getByRole('listitem')).toHaveCount(6);
  await list(page).getByRole('button', { name: /Homa Bay/ }).click();
  await expect(page).toHaveURL(/question=bills&region=nyanza&county=homa-bay$/);
  const shared = page.url();
  await page.getByRole('link', { name: 'Open its page' }).click();
  await expect(page).toHaveURL(/\/counties\/homa-bay$/);
  await page.goBack();
  await expect(page).toHaveURL(shared);
  await expect(page.getByRole('link', { name: 'Open its page' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('link', { name: 'Open its page' })).toBeVisible();
});

test('the map works by keyboard, and by mouse', async ({ page }) => {
  await openPage(page, '/counties?question=spent');
  await land(page, 'Turkana').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/county=turkana$/);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await expect(page).not.toHaveURL(/county=turkana$/);
  await land(page, 'Marsabit').click();
  await expect(page).toHaveURL(/county=marsabit$/);
});

test.describe('with a finger', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('one tap picks a county, and its page is one more away', async ({ page }) => {
    await openPage(page, '/counties?question=spent');
    await land(page, 'Marsabit').tap();
    await expect(page).toHaveURL(/county=marsabit$/);
    await page.getByRole('link', { name: 'Open its page' }).tap();
    await expect(page).toHaveURL(/\/counties\/marsabit$/);
  });
});

test('finds a county however its name is typed', async ({ page }) => {
  await openPage(page, '/counties');
  const find = page.getByRole('combobox', { name: 'Find your county' });
  await find.fill('muranga');
  await expect(page).toHaveURL(/county=muranga$/);
  await find.fill('NoSuchCounty');
  await expect(page.getByText('No county has that name.')).toBeVisible();
  await expect(page).toHaveURL(/county=muranga$/);
});

test('a county that reported no bills is never shown as owing nothing', async ({ page }) => {
  await openPage(page, '/counties?question=bills&county=nandi');
  await expect(page.getByText('Nandi did not report its unpaid bills for 30 June 2026.').first()).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText(/KES 0(?![.\d])|NaN/);
});

test('remembers the last county a reader opened, and works without storage', async ({ page, browser, baseURL }) => {
  await openPage(page, '/counties/001');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Nairobi');
  await openPage(page, '/counties');
  await expect(page.getByRole('link', { name: 'Your county: Nairobi' }).first()).toHaveAttribute('href', '/counties/nairobi');

  const context = await browser.newContext({ baseURL });
  await context.addInitScript(() => {
    for (const name of ['getItem', 'setItem'] as const) {
      const real = Storage.prototype[name] as (...asked: string[]) => string | null;
      Object.defineProperty(Storage.prototype, name, { value(this: Storage, ...asked: string[]) {
        if (asked[0] === 'auditgava:last-viewed-county') throw new DOMException('Blocked', 'SecurityError');
        return real.apply(this, asked);
      } });
    }
  });
  const blocked = await context.newPage();
  const errors: string[] = [];
  blocked.on('pageerror', error => errors.push(error.message));
  await openPage(blocked, '/counties/001');
  await openPage(blocked, '/counties');
  await expect(title(blocked)).toBeVisible();
  await expect(blocked.getByRole('link', { name: /^Your county/ })).toHaveCount(0);
  expect(errors).toEqual([]);
  await context.close();
});

test('the download holds every county with the pages its figures come from', async ({ page }) => {
  await withFindings(page);
  await openPage(page, '/counties');
  await expect(list(page).getByRole('listitem').first()).toContainText('of 203');
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download' }).first().click()]);
  expect(file.suggestedFilename()).toBe('auditgava-counties-2025-26.csv');
  const chunks: Buffer[] = [];
  for await (const chunk of (await file.createReadStream())!) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  for (const words of ['Nairobi', 'West Pokot', 'https://cob.go.ke/']) expect(text).toContain(words);
});

test('both counties beside each other can be changed, and opened as a page', async ({ page }) => {
  await withFindings(page);
  await openPage(page, '/counties');
  await page.getByRole('combobox', { name: 'Second county' }).selectOption('makueni');
  await expect(page.getByRole('heading', { name: 'Nairobi and Makueni, side by side' })).toBeVisible();
  await expect(page.locator('a[href="/counties/compare?ids=nairobi,makueni"]').first()).toBeVisible();
});

for (const [label, answer] of [['nothing', null], ['a list', []], ['words', 'garbage'], ['no counties', {}]] as const) {
  test(`a broken answer (${label}) leaves the good figures on the page`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    // Two hours on, what the server sent is stale and is asked for again.
    await page.clock.setFixedTime(new Date(Date.now() + 2 * 60 * 60 * 1000));
    let calls = 0;
    await page.route(url => url.pathname === '/api/v1/budget-records/counties', route => { calls++; return route.fulfill({ json: answer }); });
    await openPage(page, '/counties?question=spent');
    await expect.poll(() => calls).toBeGreaterThan(0);
    await expect(list(page).getByRole('listitem')).toHaveCount(47);
    await expect(page.getByRole('main')).not.toContainText(/NaN|undefined/);
    expect(errors).toEqual([]);
  });
}

for (const width of [320, 390, 768, 1024, 1280]) {
  test(`nothing runs off the side at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    for (const question of ['verdict', 'bills']) {
      await page.goto(`/counties?question=${question}&county=nairobi`);
      await expect(title(page)).toBeVisible();
      expect(await wide(page)).toBe(0);
    }
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`has no detected accessibility faults in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await withFindings(page);
    await openPage(page, '/counties');
    await expect(list(page).getByRole('listitem').first()).toContainText('of 203');
    expect(await accessibilityFaults(page)).toEqual([]);
  });
}
