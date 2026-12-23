import { expect, test } from '@playwright/test';
import routes from './route-coverage.json';

for (const { route, sample } of routes.filter(entry => entry.access === 'admin')) {
  test(`anonymous visitors are redirected from ${route}`, async ({ page }) => {
    const response = await page.goto(sample);
    expect(response?.ok()).toBe(true);
    await expect(page).toHaveURL(url => url.pathname === '/' && url.searchParams.get('authRequired') === '1');
  });
}

for (const { route, sample } of routes.filter(entry => entry.access === 'account')) {
  test(`anonymous visitors to ${route} get a way to sign in there`, async ({ page }) => {
    const response = await page.goto(sample);
    expect(response?.ok()).toBe(true);
    await expect(page).toHaveURL(url => url.pathname === sample);
    await expect(page.getByRole('main').getByText('Sign in to see your account.')).toBeVisible();
    await expect(page.getByRole('main').getByLabel('Email')).toBeVisible();
  });
}

test('a page that needs an account opens the sign-in panel and says why', async ({ page }) => {
  await page.goto('/?authRequired=1');
  const panel = page.getByRole('dialog', { name: 'Sign in to follow counties' });
  await expect(panel.getByText('Sign in to see your account.')).toBeVisible();
  await expect(panel.getByLabel('Email')).toBeVisible();
});

test('Corrections is a page, with a way to report a wrong figure', async ({ page }) => {
  await page.goto('/corrections');
  await expect(page.getByRole('heading', { level: 1, name: 'Corrections' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Figures we have changed' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Report a wrong figure' })).toHaveAttribute('href', 'mailto:auditgava@gmail.com');
});

for (const { route, sample } of routes.filter(entry => entry.access === 'gated')) {
  test(`the default build keeps ${route} unavailable`, async ({ page }) => {
    const response = await page.goto(sample);
    expect(response?.status()).toBe(404);
  });
}
