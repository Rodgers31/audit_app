import { expect, test } from '@playwright/test';
import routes from './route-coverage.json';

for (const { route, sample } of routes.filter(entry => entry.access === 'account' || entry.access === 'admin')) {
  test(`anonymous visitors are redirected from ${route}`, async ({ page }) => {
    const response = await page.goto(sample);
    expect(response?.ok()).toBe(true);
    await expect(page).toHaveURL(url => url.pathname === '/' && url.searchParams.get('authRequired') === '1');
  });
}

for (const { route, sample } of routes.filter(entry => entry.access === 'gated')) {
  test(`the default build keeps ${route} unavailable`, async ({ page }) => {
    const response = await page.goto(sample);
    expect(response?.status()).toBe(404);
  });
}
