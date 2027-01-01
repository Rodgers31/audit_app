import { test, expect, type Page } from '@playwright/test';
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
const people = (page: Page) => page.getByRole('region', { name: 'People', exact: true });
test('pages, search by email, one person, and the old addresses', async ({ page }) => {
  await page.goto('/admin/users');
  await expect(page).toHaveURL(/\/admin\/settings\/people$/);
  await expect(page.getByText(/^42 accounts\./)).toBeVisible();
  await expect(people(page).getByText('1 of 3')).toBeVisible();
  await people(page).getByRole('button', { name: 'Next', exact: true }).click();
  await expect(people(page).getByText('2 of 3')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Find a person by email' }).fill('user40');
  await people(page).getByRole('button', { name: 'user40@example.invalid' }).click();
  await expect(page).toHaveURL(/\/admin\/settings\/people\?person=[0-9a-f-]{36}$/);
  await expect(page.getByRole('region', { name: 'user40@example.invalid' }).getByText('Use the site. They can’t open the admin')).toBeVisible();
  await page.goto(`/admin/users/${target}`);
  await expect(page).toHaveURL(`/admin/settings/people?person=${target}`);
  await expect(page.getByRole('region', { name: 'user0@example.invalid' })).toBeVisible();
});
test('make an admin, send the link and delete, each asked first and written down', async ({ page, request }) => {
  await page.goto(`/admin/settings/people?person=${target}`);
  const person = page.getByRole('region', { name: 'user0@example.invalid' });
  await person.getByRole('button', { name: 'Change' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Make them an admin' }).click();
  await expect(page.getByText('user0@example.invalid is an admin now.')).toBeVisible();
  await person.getByRole('button', { name: 'Send the link' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Send the link' }).click();
  await expect(page.getByText('We sent a link to user0@example.invalid.')).toBeVisible();
  await person.getByRole('button', { name: 'Delete' }).click();
  const ask = page.getByRole('dialog', { name: 'Delete this account?' });
  await ask.getByLabel('Type their email to confirm').fill('wrong');
  await expect(ask.getByRole('button', { name: 'Delete' })).toBeDisabled();
  await ask.getByRole('button', { name: 'Not now' }).click();
  await person.getByRole('button', { name: 'Delete' }).click();
  await expect(ask.getByLabel('Type their email to confirm')).toHaveValue('');
  await ask.getByLabel('Type their email to confirm').fill('user0@example.invalid');
  await ask.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('user0@example.invalid’s account is deleted.')).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/settings\/people$/);
  const audit = await request.get('http://127.0.0.1:8151/fixture/audit');
  expect(await audit.json()).toEqual([
    { action: 'users.update_roles', target_id: target },
    { action: 'users.send_reset', target_id: target },
    { action: 'users.delete', target_id: target },
  ]);
});
test('the only admin is told first, and the page works by keyboard on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/admin/settings/people');
  const yours = page.getByRole('region', { name: 'Your account' });
  await expect(yours.getByText('Everything in the admin. You’re the only admin, so this can’t change')).toBeVisible();
  await expect(yours.getByRole('button', { name: 'Change' })).toBeDisabled();
  await expect(yours.getByRole('button', { name: 'Delete' })).toBeDisabled();
  await page.getByRole('button', { name: 'Add an admin' }).press('Enter');
  await expect(page.getByLabel('Their email')).toBeVisible();
  await page.getByLabel('Their email').fill('nobody@example.invalid');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Nobody has signed up with that email. Ask them to sign up first.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add an admin' })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('a broken answer is not an empty list, and can be asked for again', async ({ page }) => {
  let bad = true;
  await page.route('**/api/v1/admin/users?**', (r) => bad ? r.fulfill({ json: { users: [], total: 'broken' } }) : r.continue());
  await page.goto('/admin/settings/people');
  await expect(people(page).getByText(/we don’t know who has an account/)).toBeVisible();
  bad = false;
  await people(page).getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText(/^42 accounts\./)).toBeVisible();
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
