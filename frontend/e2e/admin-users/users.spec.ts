import { test, expect } from '@playwright/test';
const actor = '22222222-2222-4222-8222-222222222222';
const target = '00000000-0000-0000-0000-000000000001';
test.beforeEach(async ({ context, page, request }) => {
  await request.post('http://127.0.0.1:8151/fixture/reset');
  const session = {
    access_token: 'fixture-token',
    refresh_token: 'fixture-refresh',
    token_type: 'bearer',
    expires_in: 360000,
    expires_at: 4102444800,
    user: {
      id: actor,
      email: 'admin@example.invalid',
      aud: 'authenticated',
      role: 'authenticated',
      app_metadata: {},
      user_metadata: {},
    },
  };
  await context.addCookies([
    {
      name: 'sb-127-auth-token',
      value: 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url'),
      domain: '127.0.0.1',
      path: '/',
    },
  ]);
  await page.route(/https:\/\//, (r) => r.abort());
});
test('list pagination, global email search, detail and browser history', async ({ page }) => {
  await page.goto('/admin/users');
  await expect(page.getByText('20 on this page · 42 total matching')).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page).toHaveURL(/page=2/);
  await page.goBack();
  await expect(page).toHaveURL(/\/admin\/users$/);
  await page.getByRole('textbox', { name: 'Email address' }).fill('user40');
  await expect(page.getByRole('link').filter({ hasText: 'user40@example.invalid' })).toBeVisible();
  await page.getByRole('link').filter({ hasText: 'user40@example.invalid' }).click();
  await expect(page.getByText('Roles', { exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('textbox', { name: 'Email address' })).toHaveValue('user40');
});
test('roles, reset accepted acknowledgment and inert delete confirmation', async ({
  page,
  request,
}) => {
  await page.goto(`/admin/users/${target}`);
  await page.getByRole('button', { name: 'admin', exact: true }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Roles updated.')).toBeVisible();
  await page.getByText('Password recovery and account removal', { exact: true }).click();
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Reset request accepted/)).toBeVisible();
  await page.getByRole('button', { name: 'Delete…' }).click();
  const confirm = page.getByRole('textbox', { name: 'Confirm deletion' });
  await expect(confirm).toBeFocused();
  await confirm.fill('wrong');
  await expect(page.getByRole('button', { name: 'Delete permanently' })).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Delete…' }).click();
  await confirm.fill('user0@example.invalid');
  const deletion = page.waitForResponse(response =>
    response.url() === `http://127.0.0.1:8151/api/v1/admin/users/${target}` &&
    response.request().method() === 'DELETE'
  );
  await page.getByRole('button', { name: 'Delete permanently' }).click();
  const deleted = await deletion;
  expect(deleted.status()).toBe(200);
  expect(await deleted.json()).toEqual({ ok: true, audit_recorded: true });
  await expect(page).toHaveURL(/\/admin\/users$/);
  const audit = await request.get('http://127.0.0.1:8151/fixture/audit');
  expect(await audit.json()).toEqual([
    { action: 'users.update_roles', target_id: target },
    { action: 'users.send_reset', target_id: target },
    { action: 'users.delete', target_id: target },
  ]);
});
test('self protection, keyboard controls and mobile layout', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/admin/users/${actor}`);
  await expect(page.getByRole('button', { name: 'admin', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Delete…' })).toHaveCount(0);
  await page.getByRole('button', { name: 'citizen', exact: true }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('malformed payload is recoverable and empty later page has Prev', async ({ page }) => {
  let bad = true;
  await page.route('**/api/v1/admin/users?**', (r) =>
    r.fulfill({
      json: bad
        ? { users: [], total: 'broken' }
        : { users: [], total: 0, page: 2, page_size: 20, has_more: false },
    })
  );
  await page.goto('/admin/users?page=2');
  await expect(page.getByText('Could not load users.')).toBeVisible();
  bad = false;
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByText('No users match.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Prev' })).toBeEnabled();
});

test('signed-in account can retry alerts and remove a saved county', async ({ page }) => {
  const item = { id: 8, user_id: actor, item_type: 'county', item_id: 'nairobi', label: 'Nairobi County', notify: true };
  let alertsReads = 0;
  await page.route('**/rest/v1/watchlist_items?*', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: [item] });
    expect(route.request().method()).toBe('DELETE');
    expect(new URL(route.request().url()).searchParams.get('id')).toBe('eq.8');
    return route.fulfill({ status: 204 });
  });
  await page.route('**/rest/v1/data_alerts?*', route => {
    if (route.request().method() === 'PATCH') {
      expect(new URL(route.request().url()).searchParams.get('id')).toBe('eq.19');
      expect(route.request().postDataJSON()).toEqual({ read: true });
      return route.fulfill({ status: 204 });
    }
    alertsReads += 1;
    if (alertsReads === 1) return route.fulfill({ status: 400, json: { message: 'Synthetic read failure' } });
    return route.fulfill({ json: [{
      id: 19, user_id: actor, title: 'New county audit', body: '', read: false, created_at: '2026-11-25T08:00:00Z',
    }] });
  });

  await page.goto('/account');
  await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Your details' })).toBeVisible();
  const watchlist = page.getByRole('region', { name: /^What you follow/ });
  const county = watchlist.getByRole('link', { name: 'Nairobi County', exact: true });
  await expect(county).toHaveAttribute('href', '/counties/nairobi');

  const alerts = page.getByRole('region', { name: 'Alerts', exact: true });
  await expect(alerts.getByRole('alert')).toHaveText('We could not load your alerts.');
  await alerts.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(alerts.getByText('New county audit', { exact: true })).toBeVisible();
  await alerts.getByRole('button', { name: 'Mark as read', exact: true }).click();
  await expect(alerts.getByText('Unread', { exact: true })).toHaveCount(0);

  await watchlist.getByRole('button', { name: 'Remove Nairobi County' }).press('Enter');
  await expect(county).toHaveCount(0);
  await expect(watchlist.getByRole('heading', { name: 'What you follow · 0' })).toBeFocused();
  await expect(watchlist.getByRole('link', { name: 'Find a county' })).toHaveAttribute('href', '/counties');
});
