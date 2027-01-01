import { test, expect } from '@playwright/test';
import { createHmac } from 'crypto';
const apiURL = process.env.ISSUE611_PG_PORT === '55545' ? 'http://127.0.0.1:18045' : 'http://127.0.0.1:18034';

test('actual epoch-one API and browser transfer durable pages, history, filters, expiry and unavailable state', async ({ page, context, request }) => {
  const id = '00000000-0000-4000-8000-000000000001';
  const encode = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const body = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: id, aud: 'authenticated', role: 'authenticated', email: 'admin@example.invalid', exp: Math.floor(Date.now() / 1000) + 3600 })}`;
  const token = `${body}.${createHmac('sha256', 'issue611-inert-key').update(body).digest('base64url')}`;
  const headers = { Authorization: 'Bearer ' + token };
  const response = await request.get(apiURL + '/api/v1/admin/audit-log?days=0', { headers });
  expect(response.status()).toBe(200);
  expect(response.headers()['cache-control']).toBe('private, no-store');
  expect(response.headers()['vary']).toContain('Authorization');
  const first = await response.json();
  expect(first.visibility_snapshot).toMatch(/^v3:/);
  expect(BigInt(first.visibility_snapshot.split(':')[3])).toBeGreaterThan(BigInt(4294967296));
  expect(await response.text()).not.toContain('INERT_SECRET');
  const session = { access_token: token, refresh_token: 'inert', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: 'bearer',
    user: { id, aud: 'authenticated', role: 'authenticated', email: 'admin@example.invalid', app_metadata: {}, user_metadata: {} } };
  await context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + encode(session), domain: '127.0.0.1', path: '/', sameSite: 'Lax' }]);
  await page.route('**/*', route => ['127.0.0.1', 'localhost'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort());
  // The page reads both lists as one. What makes the admin list durable is checked on its own read.
  const read = async (query: Record<string, string>) => {
    const answer = await request.get(apiURL + '/api/v1/admin/audit-log?' + new URLSearchParams({ days: '0', page_size: '1', ...query }), { headers });
    expect(answer.status()).toBe(200);
    expect(answer.headers()['cache-control']).toBe('private, no-store');
    return answer.json();
  };
  const firstPage = await read({ page: '1' });
  const transferred = firstPage.visibility_snapshot;
  expect(transferred).toMatch(/^v3:/);
  const bookmark = { snapshot_id: String(firstPage.snapshot_id), as_of: firstPage.as_of, visibility_snapshot: transferred };
  const secondPage = await read({ page: '2', ...bookmark });
  expect(secondPage.visibility_snapshot).toBe(transferred);
  expect(secondPage.entries).toHaveLength(1);
  expect(secondPage.entries[0].id).not.toBe(firstPage.entries[0].id);
  expect((await read({ page: '1', ...bookmark })).entries).toEqual(firstPage.entries);
  expect((await read({ action: 'users.delete' })).total).toBe(0);
  await page.goto('/admin/settings/history');
  const rows = page.getByRole('region', { name: 'Who changed what' }).getByRole('listitem');
  await expect(rows).toHaveCount(28);
  await page.getByRole('button', { name: 'People', exact: true }).click();
  await expect(rows).toHaveCount(0);
  await page.getByRole('button', { name: 'Everything', exact: true }).click();
  await expect(rows).toHaveCount(28);
  const expired = await request.get(apiURL + '/api/v1/admin/audit-log?' + new URLSearchParams({ snapshot_id: '28', as_of: new Date(Date.now()-16*60_000).toISOString(), visibility_snapshot: transferred! }), { headers });
  expect(expired.status()).toBe(422);
  expect(expired.headers()['cache-control']).toBe('private, no-store');
  await request.post(apiURL + '/__fixture/unavailable');
  await page.reload();
  await expect(page.getByText(/we don’t know who changed what/)).toBeVisible({ timeout: 20_000 });  // the site asks a few times first
  await request.post(apiURL + '/__fixture/restore-ready');
  expect((await request.get(apiURL + '/api/v1/admin/audit-log')).status()).toBe(401);
  const cleaned = await request.post(apiURL + '/__fixture/cleanup');
  expect(cleaned.status()).toBe(200);
  expect(await cleaned.json()).toEqual({ tables: 0, roles: 0 });
});
