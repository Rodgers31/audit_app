import { test, expect, type Page } from '@playwright/test';
import { session } from './service.cjs';
import { DECEMBER, DELETED, NEEDS_A_LOOK } from '../admin-redesign/data';
import { GET as operations } from '../admin-redesign/operations';

/** The Data pages, held against the real nights of 18 to 31 December 2026. */
const nights = { nights: DECEMBER, next_due_at: '2027-01-02T02:00:00Z', github: 'ok', github_asked_at: '2027-01-01T13:00:00Z' };
test.use({ timezoneId: 'America/Chicago' });

test.beforeEach(async ({ page, context }) => {
  await context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session('admin'))).toString('base64url'), domain: '127.0.0.1', path: '/' }]);
  await page.clock.setFixedTime(new Date('2027-01-01T14:00:00Z'));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') return route.abort('blockedbyclient');
    if (!url.pathname.startsWith('/api/v1/')) return route.continue();
    if (route.request().method() !== 'GET') return route.fulfill({ status: 403, json: { detail: 'All writes held' } });
    const path = url.pathname.replace('/api/v1', ''), night = DECEMBER.find(one => path === `/admin/nights/${one.night}`);
    const response = path === '/admin/nights' ? Response.json(nights)
      : path.startsWith('/admin/nights/') ? Response.json(night ?? {}, { status: night ? 200 : 404 }) : await operations(new Request(url));
    await route.fulfill({ status: response.status, contentType: 'application/json', body: await response.text(), headers: { 'Access-Control-Allow-Origin': '*' } });
  });
});

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
/** The whole page in one picture, with the phone's bottom bar at the end of it. */
async function pictures(page: Page, name: string) {
  if (!process.env.DATA_PICTURES) return;
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width, height: await page.evaluate(() => document.documentElement.scrollHeight) });
  await page.screenshot({ path: `${process.env.DATA_PICTURES}/${name}.png` });
  await page.setViewportSize(size);
}

for (const width of [1280, 390]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: width === 390 ? 844 : 900 } });

    for (const scheme of ['light', 'dark'] as const) {
      test(`every Data page fits, in ${scheme}`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        await page.addInitScript(theme => localStorage.setItem('theme', theme), scheme);
        for (const [name, address, ready] of [
          ['Sources', '/admin/data', 'The last 14 nights'], ['Source', '/admin/data/sources/counties_budget', 'Why it missed'],
          ['Night', '/admin/data/nights/2026-12-30', 'What happened next'], ['NeedsLook', '/admin/data/needs-a-look', 'Findings held back'],
          ['NightNotStarted', '/admin/data/nights/2027-01-01', 'The load didn’t start'], ['SourceNotNightly', '/admin/data/sources/opendata', 'The last time it was read'],
        ]) {
          await page.goto(address);
          await expect(page.getByRole('heading', { name: ready })).toBeVisible();
          if (name === 'Sources') await expect(page.getByText('Yearly national report, 2025/26')).toBeVisible();
          if (name === 'Night') await expect(page.getByRole('link', { name: '30 Dec' })).toBeVisible();
          expect(await fits(page), address).toBe(true);
          await pictures(page, `${name}-${width}-${scheme}`);
        }
      });
    }

    test('a mark opens its night, and a name opens its source', async ({ page }) => {
      await page.goto('/admin/data');
      const mark = page.getByRole('link', { name: 'County budgets, 29 December: failed' });
      const size = (await mark.boundingBox())!;
      expect(size.height).toBeGreaterThanOrEqual(44);
      await mark.click();
      await expect(page).toHaveURL(/\/admin\/data\/nights\/2026-12-30$/);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('The night of 29 December');
      await page.goBack();
      await page.getByRole('link', { name: 'Unpaid bills', exact: true }).click();
      await expect(page).toHaveURL(/\/admin\/data\/sources\/pending_bills$/);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Unpaid bills');
    });

    test('a source that missed can be opened from its night', async ({ page }) => {
      await page.goto('/admin/data/nights/2026-12-30');
      const open = page.getByRole('link', { name: /County budgets$/ });
      await expect(open).toHaveCount(1);
      await open.click();
      await expect(page).toHaveURL(/\/admin\/data\/sources\/counties_budget$/);
    });

    test('nothing moves while a page loads', async ({ page }) => {
      await page.addInitScript(() => {
        (window as any).moved = 0;
        new PerformanceObserver(list => { for (const entry of list.getEntries() as any[]) if (!entry.hadRecentInput) (window as any).moved += entry.value; }).observe({ type: 'layout-shift', buffered: true });
      });
      await page.route('**/api/v1/**', async route => { await new Promise(done => setTimeout(done, 300)); await route.fallback(); });
      for (const address of ['/admin/data', '/admin/data/sources/counties_budget', '/admin/data/nights/2026-12-30', '/admin/data/needs-a-look']) {
        await page.goto(address);
        await expect(page.getByRole('status', { name: 'Loading' })).toHaveCount(0);
        await page.waitForTimeout(900);
        const moved = await page.evaluate(() => (window as any).moved as number);
        console.log(`${address} at ${width}: moved ${moved.toFixed(4)}`);
        expect(moved, address).toBeLessThanOrEqual(0.01);
      }
    });
  });
}

test('the keyboard reaches every source and every night, and not every mark', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin/data');
  const table = page.getByRole('table', { name: 'The last 14 nights' });
  await expect(table).toBeVisible();
  const stops = await table.locator('a').evaluateAll(links => links.filter(link => (link as HTMLElement).tabIndex >= 0).length);
  expect(stops).toBe(14 + 15);
  const night = table.getByRole('link', { name: 'The night of 29 December' });
  await night.focus();
  expect((await night.boundingBox())!.height).toBeGreaterThan(20);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/2026-12-30$/);
});

test('an old link opens the page that took its place', async ({ page }) => {
  const read = DECEMBER[2].sources.find(row => row.source === 'pending_bills')!.job_id;
  for (const [from, to] of [
    ['/admin/ingestion', '/admin/data'], ['/admin/ingestion?status=failed&page=2', '/admin/data'],
    [`/admin/ingestion/${read}`, '/admin/data/nights/2026-12-30'], ['/admin/ingestion/999999', '/admin/data'], ['/admin/ingestion/invalid', '/admin/data'],
  ]) {
    await page.goto(from);
    await expect(page, from).toHaveURL(new RegExp(`${to}$`));
  }
});

test('the record and the list of files open on their page', async ({ page }) => {
  await page.goto('/admin/data/nights/2026-12-30');
  await page.getByRole('button', { name: 'Show the record' }).click();
  const read = page.locator('details', { has: page.locator('summary', { hasText: 'Unpaid bills' }) });
  await read.locator('summary').first().click();
  await expect(read.getByText('How it ended')).toBeVisible();
  expect(await fits(page)).toBe(true);
  await pictures(page, 'NightRecord-1280-light');
  await page.goto('/admin/data/needs-a-look');
  await page.getByRole('button', { name: 'See all 209' }).click();
  await expect(page.getByText('1 to 25 of 209')).toBeVisible();
  await pictures(page, 'NeedsLookFiles-1280-light');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('26 to 50 of 209')).toBeVisible();
});

/** "Needs a look" with a made-up server behind the buttons. It keeps what was sent, and nothing leaves the computer. */
async function deciding(page: Page) {
  const sent: [string, unknown][] = [];
  let gone = false, cleared = false;
  await page.route('**/api/v1/admin/sources/needs-a-look**', async route => {
    const request = route.request(), what = new URL(request.url()).pathname.split('/needs-a-look')[1];
    const answer = (json: unknown, status = 200) => route.fulfill({ status, json, headers: { 'Access-Control-Allow-Origin': '*' } });
    const { held_back: held, files } = NEEDS_A_LOOK;
    if (request.method() === 'GET') {
      if (what === '/deleted') return answer(DELETED);
      if (what) return route.fallback();
      return answer({ ...NEEDS_A_LOOK, deleted: gone ? 1 : 0,
        held_back: gone ? { ...held, total: held.total - 1, items: held.items.slice(1) } : held,
        files: cleared ? { total: 0, used_by_findings: 0, ids: [], groups: [] } : files });
    }
    if (request.method() !== 'POST') return route.fallback();
    const body = request.postDataJSON();
    sent.push([what, body]);
    if (what.endsWith('/page') && body.page === 9) return answer({ detail: 'The finding’s words aren’t on page 9. Nothing was changed.' }, 422);
    if (what.endsWith('/page') || what.endsWith('/delete')) gone = true;
    if (what.endsWith('/bring-back')) gone = false;
    if (what.endsWith('/clear')) cleared = true;
    return answer({ ok: true });
  });
  await page.goto('/admin/data/needs-a-look');
  await expect(page.getByRole('heading', { name: 'Findings held back' })).toBeVisible();
  return sent;
}
const first = NEEDS_A_LOOK.held_back.items[0];

for (const width of [1280, 390]) for (const scheme of ['light', 'dark'] as const) {
  test(`every button on Needs a look asks first and does what it says, at ${width} in ${scheme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.addInitScript(theme => localStorage.setItem('theme', theme), scheme);
    const sent = await deciding(page), dialog = page.getByRole('dialog');
    /** The dialog as it is seen, and every button in it big enough for a thumb. */
    const shown = async (name: string) => {
      for (const button of await dialog.getByRole('button').all()) expect((await button.boundingBox())!.height, name).toBeGreaterThanOrEqual(44);
      expect(await fits(page), name).toBe(true);
      if (process.env.DATA_PICTURES) await page.screenshot({ path: `${process.env.DATA_PICTURES}/${name}-${width}-${scheme}.png` });
    };
    for (const button of await page.locator('main').getByRole('button').all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);

    await page.getByRole('button', { name: /^Add the page/ }).first().click();
    await dialog.getByLabel('Page number').fill('9');
    await dialog.getByRole('button', { name: 'Add it' }).click();
    await expect(dialog.getByRole('alert')).toContainText('aren’t on page 9');
    await shown('AskPage');
    await dialog.getByRole('button', { name: 'Not now' }).click();
    await expect(dialog).toHaveCount(0);

    await page.getByRole('button', { name: /^Delete it/ }).first().click();
    await expect(dialog).toContainText('You can bring it back.');
    await shown('AskDelete');
    expect(sent).toHaveLength(1);
    await dialog.getByRole('button', { name: 'Delete it' }).click();
    await expect(page.getByText('Deleted. It never shows on the site.')).toBeInViewport();
    await page.getByRole('button', { name: 'See 1 deleted' }).click();
    await expect(page.getByRole('heading', { name: 'Deleted findings' })).toBeFocused();
    await expect(page.getByRole('button', { name: /^Bring it back/ })).toBeVisible();
    expect(await fits(page)).toBe(true);
    await pictures(page, `AfterDelete-${width}-${scheme}`);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('It’s back on the list.')).toBeVisible();

    await page.getByRole('button', { name: 'Clear the list' }).click();
    await expect(dialog).toContainText('209 files leave this list. We keep the files.');
    await shown('AskClear');
    await dialog.getByRole('button', { name: 'Clear the list' }).click();
    await expect(page.getByText('No file is waiting for a look.')).toBeVisible();
    await pictures(page, `AfterClear-${width}-${scheme}`);

    expect(sent).toEqual([
      [`/findings/${first.id}/page`, { page: 9 }], [`/findings/${first.id}/delete`, null],
      [`/findings/${first.id}/bring-back`, null], ['/files/clear', { ids: NEEDS_A_LOOK.files.ids }],
    ]);
  });
}

test('a page is added with the keyboard alone, and Escape changes nothing', async ({ page }) => {
  const sent = await deciding(page), dialog = page.getByRole('dialog');
  const add = page.getByRole('button', { name: /^Add the page/ }).first();
  await add.focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(add).toBeFocused();
  expect(sent).toEqual([]);
  await page.keyboard.press('Enter');
  const field = dialog.getByLabel('Page number');
  for (let i = 0; i < 6 && !(await field.evaluate(one => one === document.activeElement)); i++) await page.keyboard.press('Tab');
  await page.keyboard.type('12');
  await page.keyboard.press('Enter');
  await expect(page.getByText('It’s on the site. Some pages take up to a day to show it.')).toBeVisible();
  expect(sent).toEqual([[`/findings/${first.id}/page`, { page: 12 }]]);
});
