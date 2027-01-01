import { test, expect, type Page } from '@playwright/test';
import { session } from './service.cjs';
import { DECEMBER } from '../admin-redesign/data';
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
