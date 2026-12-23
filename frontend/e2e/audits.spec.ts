import { expect, test, type Page } from '@playwright/test';
import malariaBill from '../__tests__/fixtures/records/s2-finding-malaria-bill.json';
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
  await expect(page).toHaveURL(/\/counties\/Murang%27a\?tab=auditor$/);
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
  await expect(page).toHaveURL(/\/counties\/kisumu\?tab=auditor$/);
});

for (const [menu, path, choice, address] of [
  ['Choose a ministry group', '/audits/ministries/health', 'education', /\/audits\/ministries\/education$/],
  ['Year', '/audits/ministries', '2023/24', /[?&]year=2023/],
  ['How serious', '/audits', 'warning', /[?&]level=warning/],
] as const) {
  test(`a choice made in "${menu}" before the page is ready is kept`, async ({ page }) => {
    let release: () => void = () => {};
    const scripts = new Promise<void>(resolve => { release = resolve; });
    await page.route(/\/_next\/static\/chunks\/.*\.js/, async route => { await scripts; await route.continue(); });
    try {
      await page.goto(path, { waitUntil: 'commit' });
      await page.getByRole('main').getByRole('combobox', { name: menu, exact: true }).first().selectOption(choice);
    } finally { release(); }
    await expect(page).toHaveURL(address);
  });
}

test('words typed in the search box before the page is ready are kept', async ({ page }) => {
  let release: () => void = () => {};
  const scripts = new Promise<void>(resolve => { release = resolve; });
  await page.route(/\/_next\/static\/chunks\/.*\.js/, async route => { await scripts; await route.continue(); });
  try {
    await page.goto('/audits/ministries', { waitUntil: 'commit' });
    await page.getByRole('main').getByRole('searchbox').fill('water');
  } finally { release(); }
  await expect(page).toHaveURL(/[?&]q=water/);
  await expect(page.getByRole('main').getByRole('searchbox')).toHaveValue('water');
});

test('two filters chosen in the same moment both count, and the menu’s Audits link takes them off', async ({ page }) => {
  await page.goto('/audits');
  await list(page).getByRole('combobox', { name: 'How serious' }).selectOption('note');
  await expect(page).toHaveURL(/level=note/);
  await page.evaluate(() => {
    const [place, , level] = Array.from(document.querySelectorAll<HTMLSelectElement>('#findings select'));
    const pick = (menu: HTMLSelectElement, value: string) => setTimeout(() => { menu.value = value; menu.dispatchEvent(new Event('change', { bubbles: true })); });
    pick(place, 'nairobi');
    pick(level, 'warning');
  });
  await expect(page).toHaveURL(/place=nairobi/);
  await expect(list(page).getByRole('combobox', { name: 'How serious' })).toHaveValue('warning');
  await expect(list(page).getByRole('combobox', { name: 'County or ministry' })).toHaveValue('nairobi');
  await page.getByRole('navigation').getByRole('link', { name: 'Audits', exact: true }).first().click();
  await expect(page).toHaveURL(/\/audits$/);
  await expect(list(page).getByRole('combobox', { name: 'How serious' })).toHaveValue('');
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

test('a phone shows the marked sentence, and opens the whole paragraph in place', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // The saved list has no marked words, so this one finding stands in for it.
  await page.route(/\/audit-records\/findings\?/, route => route.fulfill({ json: {
    scope: 'national', county: null, group: 'health', office: null, year: '2024/25', level: null, q: null, sort: 'amount', page: 1, limit: 100,
    total: 1, pages: 1, counts: { serious: 0, warning: 0, note: 1, total: 1 }, findings: [malariaBill], absent_reason: null,
  } }));
  await page.goto('/audits/ministries/health');
  const words = page.locator('blockquote');
  const whole = page.getByRole('button', { name: 'Show the whole paragraph' });
  await expect(whole).toBeVisible();
  const short = (await words.boundingBox())!.height;
  // Nothing is taken out for a screen reader: the paragraph is there once, in order.
  const text = await words.textContent();
  await whole.click();
  const less = page.getByRole('button', { name: 'Show less' });
  await expect(less).toBeFocused();
  expect((await words.boundingBox())!.height).toBeGreaterThan(short + 40);
  expect(await words.textContent()).toBe(text);
  await less.click();
  expect((await words.boundingBox())!.height).toBe(short);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(whole).toBeHidden();
  expect((await words.locator('span').last().boundingBox())!.width).toBeGreaterThan(1);
});

for (const width of [390, 1280]) test(`a very long paragraph opens on the page itself, never in a box that scrolls, at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  const marked = 'The amount had escalated to Kshs.15,250,000,000 as at 30 June, 2025 due to accrued interest.';
  const long = { ...malariaBill, text: `${malariaBill.text} `.repeat(6).trim(), plain: { ...malariaBill.plain, quote: marked } };
  await page.route(/\/audit-records\/findings\?/, route => route.fulfill({ json: {
    scope: 'national', county: null, group: 'health', office: null, year: '2024/25', level: null, q: null, sort: 'amount', page: 1, limit: 100,
    total: 1, pages: 1, counts: { serious: 0, warning: 0, note: 1, total: 1 }, findings: [long], absent_reason: null,
  } }));
  await page.goto('/audits/ministries/health');
  const paper = page.locator('[data-brief="always"]');
  const dots = () => paper.locator('blockquote span:has(> mark)').evaluate(words => ['::before', '::after'].map(side => getComputedStyle(words, side).content.includes('…')));
  await expect(paper.locator('mark')).toHaveText(marked);
  await expect.poll(dots).toEqual([true, true]);
  const height = async () => (await paper.boundingBox())!.height;
  const short = await height();
  expect(short).toBeLessThan(420);
  const button = paper.getByRole('button');
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(button).toHaveText('Show less');
  await expect(button).toBeFocused();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  expect(await dots()).toEqual([false, false]);
  expect(await height()).toBeGreaterThan(short * 3);
  expect(await paper.evaluate(box => box.scrollHeight - box.clientHeight)).toBe(0);
  await button.scrollIntoViewIfNeeded();
  await page.keyboard.press('Enter');
  // Closing leaves the reader at the marked words, not far below them.
  await expect(button).toBeFocused();
  await expect(paper.locator('mark')).toBeInViewport({ ratio: 1 });
  await expect(button).toBeInViewport({ ratio: 1 });
  expect(await height()).toBe(short);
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
    // An iPhone zooms the page into any field smaller than 16px.
    const zooms = await page.getByRole('main').locator('input:visible, select:visible').evaluateAll(nodes => nodes
      .filter(node => parseFloat(getComputedStyle(node).fontSize) < 16).map(node => node.getAttribute('aria-label') ?? node.tagName));
    expect(zooms).toEqual([]);
  });
}
