import { test, expect } from '@playwright/test';

/** The old run page and its records are gone. Their addresses lead on, and nothing asks the second program for anything. */
const fixture = 'http://127.0.0.1:8162';
const actor = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const encode = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
const token = encode({ alg: 'none', typ: 'JWT' }) + '.' + encode({ sub: actor, exp: 4102444800, aud: 'authenticated' }) + '.inert-signature';

test.beforeEach(async ({ context, page, request }) => {
  await request.post(fixture + '/fixture/reset');
  const session = { access_token: token, refresh_token: 'inert-refresh', token_type: 'bearer', expires_in: 360000, expires_at: 4102444800,
    user: { id: actor, email: 'etl-ui@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} } };
  await context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + encode(session), domain: '127.0.0.1', path: '/' }]);
  await page.route(/https:\/\//, route => route.abort());
});

for (const [old, leads] of [
  ['/admin/etl', /\/admin\/data$/], ['/admin/etl?source=oag&status=completed&page=-2&page_size=%00', /\/admin\/data$/],
  ['/admin/etl/commands/00000000-0000-4000-8000-000000000001', /\/admin\/settings\/history$/], ['/admin/etl/commands/not-a-command', /\/admin\/settings\/history$/],
] as const) {
  test(`${old} leads to the page that took its place, and starts nothing`, async ({ page, request }) => {
    const asked: string[] = [];
    page.on('request', one => { if (one.url().startsWith(fixture) && one.url().includes('/admin/etl')) asked.push(`${one.method()} ${one.url()}`); });
    await page.goto(old);
    await expect(page).toHaveURL(leads);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: /Run Now|Dry Run|Trigger|Recover/ })).toHaveCount(0);
    expect(asked).toEqual([]);
    expect(await (await request.get(fixture + '/fixture/requests')).json()).toEqual([]);
  });
}

test('an old link is for admins only, as before', async ({ page, context }) => {
  await context.clearCookies();
  await page.goto('/admin/etl');
  await expect(page).toHaveURL(/authRequired=1/);
});
