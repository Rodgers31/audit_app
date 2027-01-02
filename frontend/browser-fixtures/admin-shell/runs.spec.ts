import { test, expect, type Page } from '@playwright/test';
import { session } from './service.cjs';
import { DECEMBER } from '../admin-redesign/data';
import { GET as operations } from '../admin-redesign/operations';
import { CHANGES, MadeUpRuns, run } from '../admin-redesign/runs';

/** Running one source against a made-up GitHub. Nothing here can reach the real one. */
const NOW = Date.parse('2027-01-01T15:40:00Z'); // 9:40 am in Chicago
const nights = DECEMBER.map((night, i) => i !== 1 ? night : {
  ...night, sources_total: 14, sources: night.sources.map(row => row.source === 'stalled_projects'
    ? { ...row, state: 'switched_off' as const, reason: { code: 'switched_off', text: 'You switched it off.' }, started_at: null, finished_at: null, minutes: null, job_id: null } : row),
});
for (const night of nights) night.sources_loaded = night.sources.filter(row => row.state === 'loaded').length;
let server: MadeUpRuns;
test.use({ timezoneId: 'America/Chicago' });

test.beforeEach(async ({ page, context }) => {
  server = new MadeUpRuns(() => NOW);
  await context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session('admin'))).toString('base64url'), domain: '127.0.0.1', path: '/' }]);
  await page.clock.install({ time: new Date(NOW) });
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url()), headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    if (url.hostname !== '127.0.0.1') return route.abort('blockedbyclient');
    if (!url.pathname.startsWith('/api/v1/')) return route.continue();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 200, headers });
    const path = url.pathname.replace('/api/v1', '');
    if (path.startsWith('/admin/runs/')) {
      const { status, data } = server.ask(request.method(), path, request.postDataJSON() ?? undefined);
      return route.fulfill({ status, json: data, headers });
    }
    if (request.method() !== 'GET') return route.fulfill({ status: 403, json: { detail: 'All writes held' }, headers });
    const night = nights.find(one => path === `/admin/nights/${one.night}`);
    const response = path === '/admin/nights' ? Response.json({ nights, next_due_at: '2027-01-02T02:00:00Z', github: 'ok', github_asked_at: '2027-01-01T13:00:00Z' })
      : night ? Response.json(night) : await operations(new Request(url));
    await route.fulfill({ status: response.status, contentType: 'application/json', body: await response.text(), headers });
  });
});

/** The whole page in one picture, with the phone's bottom bar at the end of it. */
async function picture(page: Page, name: string) {
  if (!process.env.RUN_PICTURES) return;
  const size = page.viewportSize()!;
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.setViewportSize({ width: size.width, height: await page.evaluate(() => document.documentElement.scrollHeight) });
  await page.screenshot({ path: `${process.env.RUN_PICTURES}/${name}.png` });
  await page.setViewportSize(size);
}
/** The page asks again every five seconds. */
const soon = (page: Page) => page.clock.fastForward(5_100);
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

for (const width of [1280, 390]) for (const scheme of ['light', 'dark'] as const) {
  test(`a source is tried, then loaded, at ${width}px in ${scheme}`, async ({ page }) => {
    const name = (what: string) => `${what}-${width}-${scheme}`;
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.addInitScript(theme => localStorage.setItem('theme', theme), scheme);
    await page.goto('/admin/data/sources/counties_budget');
    await expect(page.getByRole('switch', { name: 'Read it every night' })).toBeVisible();
    await picture(page, name('source'));
    await page.getByRole('link', { name: 'Run it now' }).click();
    await expect(page).toHaveURL(/\/admin\/data\/run\/counties_budget$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Run county budgets now' })).toBeVisible();
    await expect(page.getByText('8 pm. This won’t delay it')).toBeVisible();
    for (const target of [page.getByRole('button', { name: 'Start' }), page.getByRole('link', { name: 'Cancel' }), page.locator('label', { hasText: 'Try it first' })]) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await picture(page, name('run-before'));
    await page.getByRole('button', { name: 'Start' }).click();
    const status = page.getByRole('status').filter({ hasText: /\w/ });
    await expect(status).toContainText('It hasn’t started yet.');
    await picture(page, name('run-asked'));
    await soon(page);
    await expect(status).toContainText('GitHub is reading it now.');
    await soon(page);
    await expect(status).toContainText(`${CHANGES.length} figures we hold would change.`);
    expect(await fits(page)).toBe(true);
    await picture(page, name('run-tried'));
    await page.getByRole('region', { name: 'What you get back' }).getByRole('button', { name: 'Load it' }).click();
    const dialog = page.getByRole('dialog', { name: 'Load County budgets for real?' });
    await expect(dialog).toContainText(`${CHANGES.length} figures we hold will change. What readers see doesn’t change. You can put the old ones back.`);
    if (process.env.RUN_PICTURES) await page.screenshot({ path: `${process.env.RUN_PICTURES}/${name('run-ask')}.png` });
    await dialog.getByRole('button', { name: 'Load it' }).click();
    await expect(status).toContainText('It hasn’t started yet.');
    await soon(page);
    await expect(status).toContainText('GitHub is reading it now.');
    await soon(page);
    await expect(status).toContainText('What readers see didn’t change.');
    await soon(page);
    await expect(status).toContainText('What readers see didn’t change.');
    await picture(page, name('run-loaded'));
    await page.getByRole('region', { name: 'Put the old figures back' }).getByRole('button', { name: 'Put them back' }).click();
    const sure = page.getByRole('dialog', { name: 'Put the old figures of County budgets back?' });
    await expect(sure).toContainText('so we also stop reading this source every night.');
    if (process.env.RUN_PICTURES) await page.screenshot({ path: `${process.env.RUN_PICTURES}/${name('back-ask')}.png` });
    await sure.getByRole('button', { name: 'Put them back' }).click();
    await expect(status).toContainText('It hasn’t started yet.');
    await soon(page);
    await expect(status).toContainText('GitHub is putting them back now.');
    await soon(page);
    await expect(status).toContainText('What readers see didn’t change.');
    await soon(page);
    await expect(status).toContainText('This source isn’t read every night any more.');
    expect(await fits(page)).toBe(true);
    // A figure goes to the next line whole.
    expect(await page.getByRole('region', { name: 'What changed' }).locator('dd > b').evaluateAll(all => all.filter(one => {
      const range = document.createRange(); range.selectNodeContents(one.lastChild!);
      return new Set(Array.from(range.getClientRects(), box => Math.round(box.top))).size > 1;
    }).length)).toBe(0);
    await picture(page, name('back-done'));
    await page.goto('/admin/data/sources/counties_budget');
    await expect(page.getByRole('switch', { name: 'Read it every night' })).not.toBeChecked();
    expect(server.asked.map(one => one.kind)).toEqual(['try', 'load', 'put_back']);
  });

  test(`the whole load is asked about, started and followed at ${width}px in ${scheme}`, async ({ page }) => {
    const name = (what: string) => `${what}-${width}-${scheme}`;
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.addInitScript(theme => localStorage.setItem('theme', theme), scheme);
    await page.goto('/admin/data');
    await page.getByRole('link', { name: 'Run the load now' }).click();
    await expect(page).toHaveURL(/\/admin\/data\/run\/all$/);
    await expect(page.getByText('8 pm. It still runs')).toBeVisible();
    expect((await page.getByRole('button', { name: 'Start' }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await picture(page, name('whole-before'));
    await page.getByRole('button', { name: 'Start' }).click();
    const dialog = page.getByRole('dialog', { name: 'Run the whole load now?' });
    await expect(dialog).toContainText('It usually takes 47 to 61 minutes.');
    if (process.env.RUN_PICTURES) await page.screenshot({ path: `${process.env.RUN_PICTURES}/${name('whole-ask')}.png` });
    await dialog.getByRole('button', { name: 'Run it' }).click();
    const status = page.getByRole('status').filter({ hasText: /\w/ }), list = page.getByRole('region', { name: 'Source by source' });
    await expect(status).toContainText('It hasn’t started yet.');
    await soon(page);
    await expect(list.getByText('Reading now')).toBeVisible();
    await soon(page);
    await expect(list.getByText('Loaded')).toHaveCount(6);
    expect(await fits(page)).toBe(true);
    await picture(page, name('whole-going'));
    await soon(page); await expect(status).toContainText('The pages are being refreshed now.');
    await soon(page); await expect(status).toContainText('1 source didn’t load, and keeps the figures it had. The pages show the new findings, governors and loans now. Budget figures change only when you put a report on the site.');
    await picture(page, name('whole-done'));
    expect(server.asked).toEqual([{ source: 'all', kind: 'load' }]);
  });

  test(`the other answers fit at ${width}px in ${scheme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.addInitScript(theme => localStorage.setItem('theme', theme), scheme);
    server.places = {
      counties_budget: { last: run('counties_budget') },
      pending_bills: { last: run('pending_bills', { state: 'not_started', started_at: null, finished_at: null, result: null, record_url: null, reason: { code: 'github_billing_lock', text: 'GitHub locked the account over billing.' } }) },
      audits: { can_run: false, usual_minutes: null },
      population: { why_not: { code: 'night_soon', text: 'Tonight’s load starts soon, and this would delay it. Try again after it.' } },
      stalled_projects: { nightly: { on: false, changed_at: '2026-12-29T15:00:00Z', can_switch: true } },
    };
    for (const [what, address, words] of [
      ['run-nothing-new', '/admin/data/run/counties_budget', 'The report hasn’t changed since we last read it, so there is nothing to load.'],
      ['run-not-started', '/admin/data/run/pending_bills', 'GitHub locked the account over billing. Nothing on the site moved.'],
      ['run-no-key', '/admin/data/run/audits', 'Nothing can be started from here yet.'], ['run-night-soon', '/admin/data/run/population', 'Tonight’s load starts soon'],
      ['run-audits', '/admin/data/run/audits', 'It can’t be loaded on its own.'],
      ['source-off', '/admin/data/sources/stalled_projects', 'Off keeps the figures we have and stops trying.'],
      ['night-off', `/admin/data/nights/${nights[1].night}`, 'You switched it off.'], ['data-off', '/admin/data', 'Switched off'],
    ]) {
      await page.goto(address);
      await expect(page.getByText(words).locator('visible=true').first(), address).toBeVisible();
      expect(await fits(page), address).toBe(true);
      await picture(page, `${what}-${width}-${scheme}`);
    }
  });
}

test('the whole of it works by keyboard, and asks once', async ({ page }) => {
  await page.goto('/admin/data/run/pending_bills');
  await page.getByRole('radio', { name: /Try it first/ }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('radio', { name: /Load it/ })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Start' })).toBeDisabled();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Start' })).toBeFocused();
  await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
  for (const words of ['It hasn’t started yet.', 'GitHub is reading it now.']) { await expect(page.getByText(words)).toBeVisible(); await soon(page); }
  await expect(page.getByRole('button', { name: 'Load it' })).toBeVisible();
  await page.getByRole('button', { name: 'Load it' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(server.asked).toEqual([{ source: 'pending_bills', kind: 'try' }]);
});

test('the night switch goes off, and the page says so after it is opened again', async ({ page }) => {
  await page.goto('/admin/data/sources/stalled_projects');
  const toggle = page.getByRole('switch', { name: 'Read it every night' });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await page.reload();
  await expect(toggle).not.toBeChecked();
});

test('the longest result fits the smallest phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  server.places.pending_bills = { last: run('pending_bills', { state: 'not_started', started_at: null, finished_at: null, result: null, record_url: null, reason: { code: 'github_no_start', text: 'GitHub never started it.' } }) };
  await page.goto('/admin/data/run/pending_bills');
  const word = page.getByText('Didn’t start', { exact: true });
  await expect(word).toBeVisible();
  const [label, value] = await word.evaluate(el => { const row = el.parentElement!; return [row.firstElementChild!, row.lastElementChild!].map(one => one.getBoundingClientRect().toJSON()); });
  expect(value.left > label.right || value.top >= label.bottom, 'the two words never touch').toBe(true);
  expect(await fits(page)).toBe(true);
  await picture(page, 'run-not-started-320-light');
});
