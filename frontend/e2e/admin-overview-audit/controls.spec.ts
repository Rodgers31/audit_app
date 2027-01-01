import { test, expect, BrowserContext, Page } from '@playwright/test';
import { createHmac } from 'crypto';
import { HEALTH, MORNINGS } from '../../browser-fixtures/admin-redesign/today';
const id = '00000000-0000-4000-8000-000000000001';
function token(uid = id) {
  const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: uid, aud: 'authenticated', role: 'authenticated', email: 'admin@example.invalid', exp: Math.floor(Date.now() / 1000) + 3600 })}`;
  return `${body}.${createHmac('sha256', 'admin-overview-audit-inert-key').update(body).digest('base64url')}`;
}
async function signIn(context: BrowserContext, uid = id) {
  const user = { id: uid, aud: 'authenticated', role: 'authenticated', email: 'admin@example.invalid', app_metadata: {}, user_metadata: {} };
  const session = { access_token: token(uid), refresh_token: 'inert-refresh', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: 'bearer', user };
  await context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url'), domain: '127.0.0.1', path: '/', httpOnly: false, secure: false, sameSite: 'Lax' }]);
}
async function localOnly(page: Page) {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return ['127.0.0.1', 'localhost'].includes(url.hostname) ? route.continue() : route.abort();
  });
}
/** Today's three questions, answered with the made-up morning on which three sources failed. */
async function answerToday(page: Page, health: object = HEALTH) {
  await page.clock.setFixedTime(new Date(MORNINGS.TodayBad.now));
  const answers: [string, object][] = [['nights', MORNINGS.TodayBad.nights], ['waiting', MORNINGS.TodayBad.waiting], ['health', { server: { state: 'up' }, ...health }]];
  for (const [name, json] of answers) await page.route(new RegExp(`/api/v1/admin/${name}(\\?|$)`), route => route.fulfill({ json }));
}
test.beforeEach(async ({ context, page, request }) => {
  await request.post('http://127.0.0.1:8153/__fixture/mode/normal');
  await signIn(context); await localOnly(page);
});

test('the history: both lists, filters, older ones, one opened, and a failure that is not an empty list', async ({ page, request }) => {
  const headers = { Authorization: 'Bearer ' + token() };
  const response = await request.get('http://127.0.0.1:8153/api/v1/admin/audit-log?days=0', { headers });
  expect(response.headers()['cache-control']).toBe('private, no-store');
  expect(await response.text()).not.toContain('INERT_SECRET');
  const merged = await request.get('http://127.0.0.1:8153/api/v1/admin/audit-log/history', { headers });
  expect(merged.headers()['cache-control']).toBe('private, no-store');
  expect(await merged.text()).not.toMatch(/INERT_SECRET|admin@example/);
  await page.goto('/admin/audit-log');
  await expect(page).toHaveURL(/\/admin\/settings\/history$/);
  const rows = page.getByRole('region', { name: 'Who changed what' }).getByRole('listitem');
  await expect(rows).toHaveCount(50);
  await page.getByRole('button', { name: 'Show older' }).click();
  await expect(rows).toHaveCount(58);
  await expect(page.getByRole('button', { name: 'Show older' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Data', exact: true }).click();
  await expect(rows).toHaveCount(28);
  await expect(rows.first()).toContainText('Tried a data load. Nothing was changed');
  await page.getByRole('button', { name: 'Posts', exact: true }).click();
  await expect(rows).toHaveCount(30);
  await rows.first().click();
  const opened = page.getByRole('dialog', { name: 'Turned a post down' });
  await expect(opened.getByText('The figure is wrong')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download the list' }).click();
  expect((await saved).suggestedFilename()).toBe('auditgava-history-posts.csv');
  for (const mode of ['audit-error', 'audit-malformed']) {
    await request.post(`http://127.0.0.1:8153/__fixture/mode/${mode}`);
    await page.reload();
    await expect(page.getByText(/we don’t know who changed what/)).toBeVisible({ timeout: 20_000 });  // the site asks a few times first
    await expect(rows).toHaveCount(0);
  }
});

test('Today answers on a phone, and the keyboard reaches Settings and its history', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await answerToday(page);
  await page.goto('/admin');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('3 of 15 sources didn’t load');
  for (const name of ['Waiting for you', 'Is the site OK?', 'Posts', 'Readers']) await expect(page.getByRole('region', { name, exact: true })).toBeVisible();
  await page.screenshot({ path: '/tmp/admin-overview-audit-mobile.png', fullPage: true });
  const nav = page.getByRole('navigation', { name: 'Admin', exact: true });
  await expect(nav.getByRole('link', { name: 'Today', exact: true })).toHaveAttribute('aria-current', 'page');
  const settings = nav.getByRole('link', { name: 'Settings', exact: true });
  await settings.focus(); await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/admin\/settings$/);
  await expect(settings).toHaveAttribute('aria-current', 'page');
  const history = page.getByRole('navigation', { name: 'Settings sections' }).getByRole('link', { name: 'History', exact: true });
  // The history refuses an answer from the future, so the page gets the real time back.
  await page.clock.setFixedTime(new Date());
  await history.focus(); await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/admin\/settings\/history$/);
  await expect(history).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('Turned a post down').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('what the server can’t read is said, and never shown as up or 0', async ({ page }) => {
  await answerToday(page, { ...HEALTH, website: { state: 'unknown', addresses: [] }, errors: { state: 'not_connected', found: null } });
  await page.goto('/admin');
  const ok = page.getByRole('region', { name: 'Is the site OK?', exact: true });
  await expect(ok.getByText('Can’t tell', { exact: true })).toBeVisible();
  await expect(ok.getByText('Not connected yet', { exact: true })).toBeVisible();
  await expect(ok.getByText('0 new', { exact: true })).toHaveCount(0);
});

test('anonymous and citizen sessions cannot render or read audit evidence', async ({ page, context, request }) => {
  await context.clearCookies();
  await page.goto('/admin/audit-log');
  await expect(page).toHaveURL(/authRequired=1/);
  await signIn(context, '00000000-0000-4000-8000-000000000002');
  await page.goto('/admin/audit-log');
  await expect(page).toHaveURL(/unauthorized=1/);
  await page.goto('/admin/settings/history');
  await expect(page).toHaveURL(/unauthorized=1/);
  expect((await request.get('http://127.0.0.1:8153/api/v1/admin/audit-log')).status()).toBe(401);
  expect((await request.get('http://127.0.0.1:8153/api/v1/admin/audit-log', { headers: { Authorization: 'Bearer ' + token('00000000-0000-4000-8000-000000000002') } })).status()).toBe(403);
});
