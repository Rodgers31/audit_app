import { test, expect, type Page } from '@playwright/test';
import { session } from './service.cjs';
import { DECEMBER } from '../admin-redesign/data';
import { GET as operations } from '../admin-redesign/operations';
import { CHANGES, MadeUpRuns } from '../admin-redesign/runs';
import { added, checked, COUNTY, MadeUpReports, missing, reports, waitingFor } from '../admin-redesign/reports';
import { MORNINGS } from '../admin-redesign/today';
import type { Run } from '../../lib/admin/runs';

/** Adding a report against a made-up store and a made-up GitHub. Nothing here can reach a real one. */
const NOW = Date.parse('2027-01-01T15:40:00Z'); // 9:40 am in Chicago
const STORE = 'https://store.invalid/one';
let server: MadeUpReports, runs: MadeUpRuns, sent: { headers: Record<string, string>; bytes: number }[], outcome: Run, bad: boolean;
test.use({ timezoneId: 'America/Chicago' });

test.beforeEach(async ({ page, context }) => {
  outcome = checked(); sent = []; bad = false;
  runs = new MadeUpRuns(() => NOW, asked => [{}, { state: 'started', started_at: '2027-01-01T15:40:00Z' },
    asked.kind === 'try' ? { ...outcome, id: asked.id, file: asked.file, load_until: outcome.load_until && '2027-01-01T16:40:00Z' } : { ...checked({ kind: 'load' }), id: asked.id, file: asked.file, load_until: null, over: false },
    { over: true, pages_refreshed: asked.kind === 'load' ? true : null }]);
  server = new MadeUpReports(runs, STORE);
  await context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session('admin'))).toString('base64url'), domain: '127.0.0.1', path: '/' }]);
  await page.clock.install({ time: new Date(NOW) });
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url()), headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    if (url.href === STORE) {
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { ...headers, 'Access-Control-Allow-Headers': 'content-type,if-none-match' } });
      sent.push({ headers: request.headers(), bytes: request.postDataBuffer()?.length ?? 0 });
      server.sent = true;
      return route.fulfill({ status: 200, headers });
    }
    if (url.hostname !== '127.0.0.1') return route.abort('blockedbyclient');
    if (!url.pathname.startsWith('/api/v1/')) return route.continue();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 200, headers });
    const path = url.pathname.replace('/api/v1', '');
    if (path.startsWith('/admin/runs/') || path.startsWith('/admin/reports')) {
      const mine = path.startsWith('/admin/reports'), { status, data } = (mine ? server : runs).ask(request.method(), path, request.postDataJSON() ?? undefined);
      if (!mine && status < 400 && (request.method() === 'POST' || path.includes('/run/'))) server.follow(data as Run);
      return route.fulfill({ status, json: data, headers });
    }
    if (request.method() !== 'GET') return route.fulfill({ status: 403, json: { detail: 'All writes held' }, headers });
    const response = path === '/admin/nights' ? Response.json(bad ? MORNINGS.TodayBad.nights : { nights: DECEMBER, next_due_at: '2027-01-02T02:00:00Z', github: 'ok', github_asked_at: '2027-01-01T13:00:00Z' })
      : await operations(new Request(url));
    await route.fulfill({ status: response.status, contentType: 'application/json', body: await response.text(), headers });
  });
});

/** The whole page in one picture, with the phone's bottom bar at the end of it. */
async function picture(page: Page, name: string) {
  if (!process.env.REPORT_PICTURES) return;
  const size = page.viewportSize()!;
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.setViewportSize({ width: size.width, height: await page.evaluate(() => document.documentElement.scrollHeight) });
  await page.screenshot({ path: `${process.env.REPORT_PICTURES}/${name}.png` });
  await page.setViewportSize(size);
}
const soon = (page: Page) => page.clock.fastForward(5_100);
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const PDF = { name: 'county-nine-months-2025-26.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 a county report %%EOF') };
async function look(page: Page, width: number, scheme: 'light' | 'dark') {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
  await page.addInitScript(theme => localStorage.setItem('theme', theme), scheme);
}
async function add(page: Page) {
  await page.locator('input[type=file]').setInputFiles(PDF);
  await page.getByLabel('The report’s own address').fill(COUNTY);
  await page.getByRole('button', { name: 'Add it' }).click();
}

for (const width of [1280, 390]) for (const scheme of ['light', 'dark'] as const) {
  test(`a report is added, checked and put on the site, at ${width}px in ${scheme}`, async ({ page }) => {
    const name = (what: string) => `${what}-${width}-${scheme}`;
    await look(page, width, scheme);
    await page.goto('/admin/data');
    await page.getByRole('navigation').getByRole('link', { name: 'Reports to add' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Add a report' })).toBeVisible();
    await expect(page.getByText('Up to 64 MB')).toBeVisible();
    await expect(page.getByText('An example of what you would see after adding a file.')).toBeVisible();
    for (const target of [page.getByRole('button', { name: 'Choose a file' }), page.getByRole('link', { name: /Open their page/ }).first()]) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await fits(page)).toBe(true);
    await picture(page, name('add'));
    await page.locator('input[type=file]').setInputFiles(PDF);
    await expect(page.getByText(PDF.name)).toBeVisible();
    await picture(page, name('add-address'));
    await page.getByLabel('The report’s own address').fill(COUNTY);
    await page.getByRole('button', { name: 'Add it' }).click();
    const result = page.getByRole('region', { name: 'We check it before it goes on the site' });
    await expect(result.getByRole('status')).toContainText('It hasn’t started yet.');
    expect(sent).toEqual([{ bytes: PDF.buffer.length, headers: expect.objectContaining({ 'content-type': 'application/pdf', 'if-none-match': '*' }) }]);
    // The store is another company's. It is never told who is signed in here.
    expect(sent[0].headers).not.toHaveProperty('authorization'); expect(sent[0].headers).not.toHaveProperty('cookie');
    await soon(page);
    await expect(result.getByRole('status')).toContainText('GitHub is reading it now.');
    await picture(page, name('add-checking'));
    await soon(page);
    await expect(result).toContainText('The tables add up');
    await expect(result).toContainText(`421 figures read, ${CHANGES.length} changed`);
    expect(await fits(page)).toBe(true);
    await picture(page, name('add-checked'));
    await result.getByRole('button', { name: `See the ${CHANGES.length}` }).click();
    await expect(page.getByRole('region', { name: 'What would change' })).toBeVisible();
    await picture(page, name('add-changes'));
    await result.getByRole('button', { name: 'Put it on the site' }).click();
    const dialog = page.getByRole('dialog', { name: 'Put it on the site?' });
    await expect(dialog).toContainText(`${CHANGES.length} figures on the site will change. You can put the old ones back.`);
    if (process.env.REPORT_PICTURES) await page.screenshot({ path: `${process.env.REPORT_PICTURES}/${name('add-ask')}.png` });
    await dialog.getByRole('button', { name: 'Put it on the site' }).click();
    for (let i = 0; i < 3; i++) { await expect(result.getByRole('status')).not.toBeEmpty({ timeout: 2_000 }).catch(() => undefined); await soon(page); }
    await expect(result).toContainText('It is on the site');
    await soon(page);
    await expect(result).toContainText('The pages show them now.');
    await picture(page, name('add-done'));
    expect(runs.asked.map(one => one.kind)).toEqual(['try', 'load']);
  });

  test(`the pages that lead here, at ${width}px in ${scheme}`, async ({ page }) => {
    const name = (what: string) => `${what}-${width}-${scheme}`;
    await look(page, width, scheme);
    // As drawn: every one of those sources takes a file. Today only some do, and that is the second picture.
    for (const [drawn, state] of [['drawn', reports({ uses: reports().uses.map(use => ({ ...use, ready: true })) })], ['today', reports()]] as const) {
      server.state = state; bad = false;
      await page.goto('/admin/data');
      await expect(page.getByRole('link', { name: 'Add a report' })).toBeVisible();
      expect(await fits(page)).toBe(true);
      await picture(page, name(`sources-${drawn}`));
      await page.goto('/admin/data/sources/counties_budget');
      await expect(page.getByText(drawn === 'drawn' ? 'You can hand us the report.' : 'You can’t hand us this report yet.')).toBeVisible();
      expect(await fits(page)).toBe(true);
      await picture(page, name(`source-${drawn}`));
      bad = true;
      await page.clock.setSystemTime(new Date(MORNINGS.TodayBad.now));
      await page.goto('/admin');
      await expect(page.getByText(/Nothing yet\. We try all three again/)).toBeVisible();
      await expect(page.getByRole('link', { name: 'See the whole night' })).toBeVisible();
      await picture(page, name(`today-bad-${drawn}`));
    }
  });

  test(`the endings that aren’t drawn, at ${width}px in ${scheme}`, async ({ page }) => {
    const name = (what: string) => `${what}-${width}-${scheme}`;
    await look(page, width, scheme);
    outcome = checked({ state: 'failed', result: null, load_until: null, reason: { code: 'wrong_report', text: 'This isn’t the report its address says it is. The cover names another one.' } });
    await page.goto('/admin/data/add');
    await add(page);
    const result = page.getByRole('region', { name: 'We check it before it goes on the site' });
    await expect(result.getByRole('status')).toContainText('It hasn’t started yet.');
    await soon(page); await expect(result.getByRole('status')).toContainText('reading it now'); await soon(page);
    await expect(result).toContainText('We didn’t take it');
    await expect(result.getByRole('button', { name: 'Put it on the site' })).toHaveCount(0);
    await picture(page, name('add-refused'));
    await result.getByRole('button', { name: 'Throw it away' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Throw it away' }).click();
    await expect(result).toContainText('It is thrown away. Nothing on the site moved.');
    server.state = reports({ why_not: { code: 'no_store', text: 'The private place for reports isn’t set up yet, so nothing can be added.' }, waiting: [...waitingFor(true), missing('stalled_projects', true), missing('counties_budget', false, 5)], files: [] });
    await page.reload();
    await expect(page.getByRole('button', { name: 'Choose a file' })).toBeDisabled();
    await expect(page.getByText('We have it')).toBeVisible();
    expect(await fits(page)).toBe(true);
    await picture(page, name('add-no-store'));
    server.state = reports({ files: [added({ state: 'asked' })] });
    await page.reload();
    await expect(page.getByRole('button', { name: 'See if it arrived' })).toBeVisible();
    await picture(page, name('add-left'));
  });
}

test('all of it works from the keyboard', async ({ page }) => {
  await look(page, 1280, 'light');
  await page.goto('/admin/data/add');
  const choose = page.getByRole('button', { name: 'Choose a file' });
  await choose.focus();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Enter')]);
  await chooser.setFiles(PDF);
  await page.getByLabel('The report’s own address').focus();
  await page.keyboard.type(COUNTY);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: 'We check it before it goes on the site' }).getByRole('status')).toContainText('It hasn’t started yet.');
});
