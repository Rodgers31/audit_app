import { expect, test, type Page } from '@playwright/test';
import { auditRecords } from '../test/fixtures/auditPageRecords';

const noSidewaysScroll = async (page: Page, width: number) =>
  expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
const finder = (page: Page) => page.getByRole('combobox', { name: 'Find a ministry or a county' });
const list = (page: Page) => page.locator('#findings');

test.beforeEach(async ({ page }) => { await auditRecords(page); });

test('the keyboard alone finds a county from the top of the page', async ({ page }) => {
  await page.goto('/audits');
  await finder(page).fill('muranga');
  await expect(page.getByRole('listbox').getByRole('option').first()).toContainText('Murang’a');
  await finder(page).press('ArrowDown');
  await finder(page).press('Enter');
  await expect(page).toHaveURL(/\/counties\/Murang%27a\?tab=audit$/);
});

test('words typed before the page is ready are kept', async ({ page }) => {
  let release: () => void = () => {};
  const scripts = new Promise<void>(resolve => { release = resolve; });
  await page.route(/\/_next\/static\/chunks\/app\/audits\/page.*\.js/, async route => { await scripts; await route.continue(); });
  try {
    await page.goto('/audits', { waitUntil: 'commit' });
    await finder(page).fill('Kisumu');
  } finally { release(); }
  await expect(page.getByRole('listbox').getByRole('option').first()).toContainText('Kisumu');
  await finder(page).press('Enter');
  await expect(page).toHaveURL(/\/counties\/kisumu\?tab=audit$/);
});

test('a ministry group is one press away, and a word nobody has as a name searches every finding', async ({ page }) => {
  await page.goto('/audits');
  for (const slug of ['education', 'public-administration', 'national-security', 'trade-economy']) {
    await expect(page.locator(`a[href="/audits/ministries/${slug}"]`).first()).toBeVisible();
  }
  await finder(page).fill('enrolment');
  await page.getByRole('option', { name: /every finding/i }).click();
  await expect(page).toHaveURL(/\?q=enrolment$/);
  await expect(page.locator('#findings-title, #findings h2').first()).toBeFocused();
  await expect(list(page).getByRole('searchbox')).toHaveValue('enrolment');
});

test('filters, more findings and an open finding stay in the address, so a shared link shows the same', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', request => { if (request.url().includes('/audit-records/findings')) asked.push(request.url()); });
  await page.goto('/audits');
  await list(page).getByRole('combobox', { name: 'County or ministry' }).selectOption('nairobi');
  await list(page).getByRole('combobox', { name: 'How serious' }).selectOption('warning');
  await expect(list(page).getByRole('article')).toHaveCount(20);
  await expect.poll(() => asked.map(url => new URL(url).searchParams).some(q => q.get('county') === 'nairobi' && q.get('level') === 'warning')).toBe(true);
  await list(page).getByRole('button', { name: 'Show 20 more' }).click();
  await expect(list(page).getByRole('article')).toHaveCount(40);
  await list(page).getByRole('button', { name: /^Read the whole finding/ }).first().click();
  await expect(page).toHaveURL(/place=nairobi/);
  await expect(page).toHaveURL(/more=1/);
  await expect(page).toHaveURL(/finding=oag/);
  await page.reload();
  await expect(list(page).getByRole('button', { name: 'Close' })).toBeVisible();
  await expect(list(page).getByRole('combobox', { name: 'How serious' })).toHaveValue('warning');
  await list(page).getByRole('button', { name: 'Clear' }).click();
  await expect(page).toHaveURL(/\/audits$/);
});

test('a search with no match says so, and a failed one can be tried again', async ({ page }) => {
  await page.goto('/audits?q=zzzz');
  await expect(list(page).getByRole('status').first()).toHaveText(/no finding/i);
  let down = true;
  await page.route(/audit-records\/findings/, route => (down ? route.fulfill({ status: 503, json: { detail: 'Fixture outage' } }) : route.fallback()));
  await page.goto('/audits?q=fuel');
  const again = list(page).getByRole('button', { name: 'Try again' });
  await expect(again).toBeVisible({ timeout: 20_000 });
  down = false;
  await again.click();
  await expect(list(page).getByRole('article').first()).toBeVisible();
});

test('the download holds the findings on the list', async ({ page }) => {
  await page.goto('/audits?place=nairobi');
  const file = page.waitForEvent('download');
  await list(page).getByRole('button', { name: 'Download' }).click();
  expect((await file).suggestedFilename()).toBe('auditgava-audit-findings.csv');
  await expect(list(page).getByText(/45 findings/).last()).toBeVisible();
});

test('a ministry group opens on its offices, and a chosen office is in the address', async ({ page }) => {
  await page.goto('/audits/ministries/health');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Health');
  const offices = page.getByRole('region', { name: /offices/i });
  await expect(offices.getByRole('listitem')).toHaveCount(2);
  await offices.getByRole('link').last().press('Enter');
  await expect(page).toHaveURL(/\/audits\/ministries\/health\?office=1083$/);
  await expect(offices.locator('[aria-current="true"]')).toContainText('Public health');
  await page.goBack();
  await expect(page).toHaveURL(/\/audits\/ministries\/health$/);
});

test('a group that doesn’t exist is a missing page', async ({ page }) => {
  const response = await page.goto('/audits/ministries/nothing');
  expect(response?.status()).toBe(404);
});

for (const path of ['/audits', '/audits/ministries', '/audits/ministries/health', '/accountability/unaccounted-funds']) {
  test(`${path} fits every width, and its controls are big enough to tap`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 360, height: 820 });
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    for (const width of [360, 390, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await noSidewaysScroll(page, width);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const small = await page.getByRole('main').locator('button:visible, select:visible, input:visible').evaluateAll(nodes => nodes
      .filter(node => { const box = node.getBoundingClientRect(); return box.width > 1 && box.height > 1 && box.height < 43.5; })
      .map(node => `${node.tagName} ${node.textContent?.slice(0, 40)}`));
    expect(small).toEqual([]);
  });
}
