import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { session } from './service.cjs';
import { DECEMBER } from '../admin-redesign/data';
import { addedOne, county, COUNTY_ID, MadeUpNewReports, national, NATIONAL_ID, out, stuck, STUCK_ID } from '../admin-redesign/newReports';
import { GET as operations } from '../admin-redesign/operations';
import { added, COUNTY, MadeUpReports, reports } from '../admin-redesign/reports';
import { MORNINGS, WAITING } from '../admin-redesign/today';

/** New reports against a made-up server, store and GitHub, all kept in here. Nothing here can reach a real one. */
const STORE = 'https://store.invalid/one', LIST = '/admin/data/new-reports';
let now = 0, files: MadeUpReports, server: MadeUpNewReports, sent: { headers: Record<string, string>; bytes: number }[], bad: boolean;
test.use({ timezoneId: 'America/Chicago' });

const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
async function serve(context: BrowserContext) {
  await context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session('admin'))).toString('base64url'), domain: '127.0.0.1', path: '/' }]);
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.href === STORE) {
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { ...headers, 'Access-Control-Allow-Headers': 'content-type,if-none-match' } });
      sent.push({ headers: request.headers(), bytes: request.postDataBuffer()?.length ?? 0 });
      files.sent = true;
      return route.fulfill({ status: 200, headers });
    }
    if (url.hostname !== '127.0.0.1') return route.abort('blockedbyclient');
    if (!url.pathname.startsWith('/api/v1/')) return route.continue();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 200, headers });
    const path = url.pathname.replace('/api/v1', '');
    if (path.startsWith('/admin/new-reports') || path.startsWith('/admin/reports') || path.startsWith('/admin/runs/run/')) {
      const answer = (path.startsWith('/admin/reports') ? files : server).ask(request.method(), path, request.postDataJSON() ?? undefined);
      return answer === 'never' ? route.abort('connectionreset') : route.fulfill({ status: answer.status, json: answer.data, headers });
    }
    if (request.method() !== 'GET') return route.fulfill({ status: 403, json: { detail: 'All writes held' }, headers });
    if (path === '/admin/waiting') return route.fulfill({ json: { ...WAITING, posts_to_check: { count: 1, oldest_at: '2026-12-31T18:00:00Z' }, findings_held_back: { count: 1 }, new_reports: { count: server.count() } }, headers });
    const response = path === '/admin/nights' ? Response.json(bad ? MORNINGS.TodayBad.nights : { nights: DECEMBER, next_due_at: '2027-01-02T02:00:00Z', github: 'ok', github_asked_at: '2027-01-01T13:00:00Z' })
      : await operations(new Request(url));
    await route.fulfill({ status: response.status, contentType: 'application/json', body: await response.text(), headers });
  });
}
test.beforeEach(async ({ context, page }) => {
  now = Date.parse('2027-01-02T15:41:00Z'); // 9:41 am in Chicago
  sent = []; bad = false;
  server = new MadeUpNewReports([county(), stuck()], () => now);
  files = new MadeUpReports(file => { server.added = [addedOne({ file: file.sha256, name: 'The counties’ report, first 9 months of 2025/26', year: '2025-26', part: 'first-9-months', added_at: '2027-01-02T15:41:00Z' })]; },
    sha256 => { server.added = server.added.filter(one => one.file !== sha256); }, STORE);
  await serve(context);
  await page.clock.install({ time: new Date(now) });
});

/** The whole page in one picture, with the phone's bottom bar at the end of it. */
async function picture(page: Page, name: string, box?: string) {
  // A picture that is called dark has to be dark.
  expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(name.endsWith('dark'));
  if (!process.env.REPORT_PICTURES) return;
  const path = `${process.env.REPORT_PICTURES}/${name}.png`, size = page.viewportSize()!;
  if (box) return void await page.getByRole('region', { name: box }).screenshot({ path });
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.setViewportSize({ width: size.width, height: await page.evaluate(() => document.documentElement.scrollHeight) });
  await page.screenshot({ path });
  await page.setViewportSize(size);
}
const soon = async (page: Page, ms = 5_100) => { now += ms; await page.clock.fastForward(ms); };
const box = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const UP = 'Put it on the site', BACK = 'Put the old figures back';
const PDF = { name: 'county-nine-months-2025-26.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 a county report %%EOF') };
async function look(page: Page, width: number, scheme: 'light' | 'dark') {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
  await page.addInitScript(theme => localStorage.setItem('theme', theme), scheme);
}
/** Nothing sticks out, and everything that can be pressed is big enough to press. The name and the way back at the top belong to the frame. */
const wide = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
async function fits(page: Page) {
  await wide(page);
  const small = await page.locator('main').evaluate(main => Array.from(main.querySelectorAll<HTMLElement>('a, button, input:not([hidden]), textarea')).filter(one => one.offsetParent && !one.closest('nav[aria-label="Breadcrumb"]') && !one.textContent?.startsWith('AGAuditGava')).map(one => ({ what: one.textContent || one.id, box: one.getBoundingClientRect() }))
    .filter(({ box: { width, height } }) => height > 0 && (height < 43.5 || width < 43.5)).map(({ what, box: { width, height } }) => `${what} ${Math.round(width)} by ${Math.round(height)}`));
  expect(small).toEqual([]);
}

for (const width of [1280, 390]) for (const scheme of ['light', 'dark'] as const) {
  const name = (what: string) => `${what}-${width}-${scheme}`;

  test(`the drawn pages, at ${width}px in ${scheme}`, async ({ page }) => {
    await look(page, width, scheme);
    await page.goto('/admin/data');
    await page.getByRole('navigation', { name: 'Data sections' }).getByRole('link', { name: 'New reports 2 waiting' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'New reports' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'New reports sections' }).locator('[aria-current="page"]')).toBeInViewport();
    await expect(box(page, 'Add one yourself')).toContainText('Up to 64 MB');
    await fits(page); await picture(page, name('NewReports'));
    await box(page, 'Waiting for you').getByRole('link', { name: 'See why' }).click();
    await expect(box(page, 'What we checked')).toContainText('We found no total row in it');
    await fits(page); await picture(page, name('NewReportStuck'));
    await page.goto(`${LIST}/${COUNTY_ID}`);
    await expect(box(page, 'What readers would see')).toContainText('KES 648.2B');
    await expect(page.getByText('Readers don’t see it yet.')).toBeVisible();
    await fits(page); await picture(page, name('NewReport'));
    await page.getByRole('button', { name: /^Add a note ?, Lamu/ }).click();
    await page.getByLabel('Your note').fill('The report prints KES 1.3 million here. Last year it was KES 32.1 million.');
    await fits(page); await picture(page, name('NewReportNote'), 'Look at these first');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('link', { name: 'See all 47 counties' }).click();
    await expect(page.getByRole('row')).toHaveCount(9);
    await expect(page.getByRole('row', { name: /^Nandi/ })).toContainText('Left out by the report');
    await fits(page); await picture(page, name('NewCounties'));
    await page.getByRole('button', { name: 'Show all 47' }).click();
    await expect(page.getByRole('row')).toHaveCount(48);
    await page.goto(`${LIST}/${COUNTY_ID}`);
    await box(page, UP).getByRole('button', { name: UP }).click();
    await expect(page.getByRole('dialog', { name: 'Put it on the site?' })).toBeVisible();
    if (process.env.REPORT_PICTURES) await page.screenshot({ path: `${process.env.REPORT_PICTURES}/${name('NewReportAsk')}.png` });
    await page.getByRole('dialog').getByRole('button', { name: UP }).click();
    await expect(box(page, 'Readers see it now')).toContainText('You put it on the site at 9:41 am.');
    await fits(page); await picture(page, name('NewReportDone'));
    await page.getByRole('button', { name: BACK }).click();
    await expect(page.getByRole('dialog', { name: 'Put the old figures back?' })).toBeVisible();
    if (process.env.REPORT_PICTURES) await page.screenshot({ path: `${process.env.REPORT_PICTURES}/${name('NewReportAskBack')}.png` });
    server.reports = [national()];
    await page.goto(`${LIST}/${NATIONAL_ID}`);
    await expect(page.getByRole('button', { name: UP })).toBeDisabled();
    await expect(box(page, UP)).toContainText('1 thing left to check');
    await fits(page); await picture(page, name('NewNational'));
  });

  test(`what isn’t drawn, and the pages that lead here, at ${width}px in ${scheme}`, async ({ page }) => {
    await look(page, width, scheme);
    const mine = 'a'.repeat(64), up = { state: 'up', put_up_at: '2027-01-02T15:20:00Z', put_up_by_you: true, can_put_up: false, can_put_back: true };
    server.reports = [county({ ...up, pages: 'late' }), national({ put_back_at: '2027-01-02T15:10:00Z', left_to_confirm: 0 }), county({ id: '5b0c9c1e-58a3-4a53-9d05-0f8b6d1f7e03', name: 'The counties’ report, first 3 months of 2026/27', year: '2026-27', part: 'first-3-months', added_by_owner: true, differs: { id: COUNTY_ID, figures: 1 } })];
    server.out = [out({ came: 'asked_human', kind: 'county', name: 'The counties’ report, first 6 months of 2026/27', part: 'first-6-months' })];
    server.added = [addedOne({ file: mine, added_at: '2027-01-02T15:30:00Z', reading: { run: '0f8c2f0e-7c1a-4b55-8a8e-000000000009', state: 'failed', asked_at: '2027-01-02T15:31:00Z', why: { code: 'github_cut_off', text: 'GitHub stopped it.' } } })];
    files.state = reports({ files: [added({ sha256: mine })] });
    await page.goto(LIST);
    await expect(box(page, 'On the site now')).toContainText('Some pages still show the old figures.');
    await expect(box(page, 'Waiting for you')).toContainText('GitHub stopped it.');
    await fits(page); await picture(page, name('list-other-states'));
    await box(page, 'On the site now').getByRole('button', { name: 'Refresh them now' }).click();
    await expect(box(page, 'On the site now')).toContainText('You put it on the site on 2 January');
    await picture(page, name('list-on-the-site'), 'On the site now');
    await box(page, 'Waiting for you').getByRole('button', { name: 'Throw it away' }).click();
    await expect(page.getByRole('dialog', { name: 'Throw this report away?' })).toBeVisible();
    await page.getByRole('button', { name: 'Keep it' }).click();
    await box(page, 'Waiting for you').getByRole('link', { name: /^Add it/ }).click();
    await expect(page.getByRole('heading', { name: 'Add one yourself' })).toBeFocused();
    server.reports = [county(), stuck()]; server.added = [];
    await page.goto('/admin/data');
    await expect(page.getByRole('link', { name: 'Add a report' })).toHaveAttribute('href', `${LIST}#add`);
    await wide(page); await picture(page, name('data'));
    await page.goto('/admin/data/sources/counties_budget');
    await expect(page.getByText('Readers get these from the counties’ report you put on the site.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Add this report' })).toBeVisible();
    await wide(page); await picture(page, name('source'));
    server.out = [];
    await page.goto('/admin');
    await expect(box(page, 'Waiting for you')).toContainText('The counties’ report, 2025/26. Readers don’t see it yet');
    await picture(page, name('TodayBox'), 'Waiting for you');
    server.out = [out({ came: 'asked_human', kind: 'county' })]; server.reports = []; bad = true;
    await page.goto('/admin/data');
    // Through the menu: a page that was built after "now" can't take over its own text, and drops the dark colors with it.
    await page.clock.setSystemTime(new Date(MORNINGS.TodayBad.now));
    await page.getByRole('navigation', { name: 'Admin', exact: true }).getByRole('link', { name: /^Today/ }).click();
    await expect(page.getByText(/If the site stays slow, add the report yourself/)).toBeVisible();
    await picture(page, name('today-bad'));
  });

  test(`a report is added and read, at ${width}px in ${scheme}`, async ({ page }) => {
    await look(page, width, scheme);
    await page.goto('/admin/data/add');
    await expect(page).toHaveURL(new RegExp(`${LIST}$`));
    await expect(page.getByText('Up to 64 MB')).toBeVisible();
    await page.locator('input[type=file]').setInputFiles(PDF);
    await expect(page.getByText(PDF.name)).toBeVisible();
    await fits(page); await picture(page, name('add-address'));
    await page.getByLabel('The report’s own address').fill(COUNTY);
    await page.getByRole('button', { name: 'Add it', exact: true }).click();
    const waiting = box(page, 'Waiting for you');
    await expect(waiting).toContainText('It is being read now, which takes a few minutes. You can close this page');
    expect(sent).toEqual([{ bytes: PDF.buffer.length, headers: expect.objectContaining({ 'content-type': 'application/pdf', 'if-none-match': '*' }) }]);
    // The store is another company's. It is never told who is signed in here.
    expect(sent[0].headers).not.toHaveProperty('authorization'); expect(sent[0].headers).not.toHaveProperty('cookie');
    await fits(page); await picture(page, name('add-reading'));
    server.reads = () => { server.added = []; server.reports = [...server.reports, county({ id: '5b0c9c1e-58a3-4a53-9d05-0f8b6d1f7e04', name: 'The counties’ report, first 9 months of 2025/26', part: 'first-9-months', added_by_owner: true })]; };
    for (let i = 0; i < 3; i++) { await soon(page); await page.evaluate(() => new Promise(requestAnimationFrame)); }
    await expect(waiting.getByRole('listitem').filter({ hasText: 'first 9 months of 2025/26' }).getByRole('link', { name: 'Look at it' })).toBeVisible();
    expect(server.asked.map(one => one.what)).toEqual(['read']);
  });
}

/** Goes to it with Tab, as somebody without a mouse does. */
async function tabTo(page: Page, role: 'button' | 'link', name: string | RegExp, within = page.locator('body')) {
  const target = within.getByRole(role, { name, ...(typeof name === 'string' && { exact: true }) });
  await expect(target).toBeVisible();
  for (let press = 0; press < 200 && !(await target.evaluate(el => el === document.activeElement)); press += 1) await page.keyboard.press('Tab');
  await expect(target).toBeFocused();
}
test('by keyboard alone: look, add a note, put it up, see it up, put it back', async ({ page }) => {
  await look(page, 1280, 'light');
  await page.goto(LIST);
  await tabTo(page, 'link', /^Look at it/, box(page, 'Waiting for you')); await page.keyboard.press('Enter');
  await tabTo(page, 'button', /^Add a note ?, Lamu/); await page.keyboard.press('Enter');
  await expect(page.getByLabel('Your note')).toBeFocused();
  await page.keyboard.type('A misprint in the report.');
  await tabTo(page, 'button', 'Save the note'); await page.keyboard.press('Enter');
  await expect(box(page, 'Look at these first')).toContainText('A misprint in the report.');
  await expect(page.getByRole('button', { name: /^Change the note ?, Lamu/ })).toBeFocused();
  await tabTo(page, 'button', UP); await page.keyboard.press('Enter');
  const sure = page.getByRole('dialog', { name: 'Put it on the site?' });
  await expect(sure).toBeVisible();
  await tabTo(page, 'button', UP, sure); await page.keyboard.press('Enter');
  await expect(box(page, 'Readers see it now')).toContainText('You put it on the site at 9:41 am.');
  await tabTo(page, 'button', BACK); await page.keyboard.press('Enter');
  const back = page.getByRole('dialog', { name: 'Put the old figures back?' });
  await tabTo(page, 'button', BACK, back); await page.keyboard.press('Enter');
  await expect(box(page, 'The old figures are back')).toContainText('Every page shows what it showed before.');
  expect(server.asked.map(one => one.what)).toEqual(['notes', 'put-up', 'put-back']);
});

test('on a phone, by touch: a national report with one thing left, put up and put back', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, timezoneId: 'America/Chicago', reducedMotion: 'reduce', baseURL: test.info().project.use.baseURL });
  await serve(context);
  const page = await context.newPage();
  server.reports = [national()];
  await page.goto(`${LIST}/${NATIONAL_ID}`);
  await expect(page.getByRole('button', { name: UP })).toBeDisabled();
  await page.getByRole('button', { name: /^It’s right/ }).tap();
  await expect(box(page, UP)).toContainText('Happy with it?');
  await box(page, UP).getByRole('button', { name: UP }).tap();
  await page.getByRole('dialog').getByRole('button', { name: UP }).tap();
  await expect(box(page, 'Readers see it now').getByRole('link', { name: /^See it on the site/ })).toHaveAttribute('href', '/budget');
  await page.getByRole('button', { name: BACK }).tap();
  await page.getByRole('dialog').getByRole('button', { name: BACK }).tap();
  await expect(box(page, 'The old figures are back')).toBeVisible();
  await context.close();
});

test('two tabs: the one that is behind has to look again', async ({ page, context }) => {
  const other = await context.newPage();
  await page.goto(`${LIST}/${COUNTY_ID}`); await other.goto(`${LIST}/${COUNTY_ID}`);
  await expect(other.getByRole('button', { name: UP })).toBeEnabled();
  await page.bringToFront();
  await page.getByRole('button', { name: /^Add a note ?, Lamu/ }).click();
  await page.getByLabel('Your note').fill('A misprint.');
  await page.getByRole('button', { name: 'Save the note' }).click();
  await expect(page.getByText('A misprint.')).toBeVisible();
  await other.bringToFront();
  await other.getByRole('button', { name: UP }).click();
  await other.getByRole('dialog').getByRole('button', { name: UP }).click();
  const stop = other.getByRole('dialog', { name: 'Something changed since you looked' });
  await expect(stop).toBeVisible();
  await other.keyboard.press('Escape');
  await expect(stop).toBeVisible();
  expect(server.find(COUNTY_ID).state).toBe('ready');
  await stop.getByRole('button', { name: 'Show the newest' }).click();
  await expect(other.getByText('A misprint.')).toBeVisible();
  await expect(stop).toBeHidden();
});

test('an answer that gets lost on the way is asked for, and the answer is said', async ({ page }) => {
  await page.goto(`${LIST}/${COUNTY_ID}`);
  server.refuse['put-up'] = 'lost';
  await box(page, UP).getByRole('button', { name: UP }).click();
  await page.getByRole('dialog').getByRole('button', { name: UP }).click();
  await expect(box(page, 'What came of it')).toContainText('We didn’t hear back at first, so we asked the server. Readers see it now.');
  expect(server.asked).toHaveLength(1);
});

test('the details of one we couldn’t read are copied as plain text', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(`${LIST}/${STUCK_ID}`);
  await page.getByRole('button', { name: 'Copy the details' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Table: Table 4.236\nOffice: State Department for Social Protection\nPage: 335');
});
