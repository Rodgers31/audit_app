import { test, expect, BrowserContext, Page } from '@playwright/test';
import { createHmac } from 'crypto';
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

test('overview cards and mobile keyboard navigation preserve shell and truthful scope', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin');
  await expect(page.getByRole('link', { name: /Manage people and access.*3 accounts/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Review social drafts.*Publishing paused.*Worker evidence: unavailable/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Run or recover a data check/ })).toBeVisible();
  await expect(page.locator('main section').last()).toHaveCSS('opacity', '1');
  await page.screenshot({ path: '/tmp/admin-overview-audit-mobile.png', fullPage: true });
  const nav = page.getByRole('navigation', { name: 'Admin', exact: true });
  await expect(nav.getByRole('link', { name: 'Today', exact: true })).toHaveAttribute('aria-current', 'page');
  const settings = nav.getByRole('link', { name: 'Settings', exact: true });
  await settings.focus(); await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/admin\/settings$/);
  await expect(settings).toHaveAttribute('aria-current', 'page');
  const history = page.getByRole('navigation', { name: 'Settings sections' }).getByRole('link', { name: 'History', exact: true });
  await history.focus(); await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/admin\/settings\/history$/);
  await expect(history).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('Turned a post down').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('documented Operations health contract keeps available plan distinct from unverified worker', async ({ page }) => {
  await page.route('**/api/v1/admin/etl/health', route => route.fulfill({ json: {
    timestamp: new Date().toISOString(), scheduler_status: 'unverified', plan_status: 'available', worker_status: 'unverified', data_freshness: 'unverified',
  } }));
  await page.goto('/admin');
  await page.getByText('Calendar and system evidence', { exact: true }).click();
  await expect(page.getByText('Calendar calculation: available.', { exact: true })).toBeVisible();
  await expect(page.getByText('Calendar planning does not prove worker execution or current financial data.')).toBeVisible();
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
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
