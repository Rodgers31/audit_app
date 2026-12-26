import { expect, test } from '@playwright/test';

declare global {
  interface Window { __batch12DetailHistoryGap?: { patched: boolean; url: string }; }
}

test('a county page follows an address changed before history integration', async ({ page }) => {
  await page.addInitScript(() => {
    const original = history.replaceState;
    let injected = false;
    history.replaceState = function (...args: Parameters<History['replaceState']>) {
      const result = Reflect.apply(original, this, args);
      // The initial router commit precedes its passive history-integration effect.
      if (!injected && args[0]?.__NA && location.pathname === '/counties/001') {
        injected = true;
        const patched = history.pushState.toString().includes('__NA');
        history.pushState({ batch12Owner: 'preserve-me' }, '', '/counties/001?tab=scores');
        window.__batch12DetailHistoryGap = { patched, url: location.href };
      }
      return result;
    };
  });
  await page.goto('/counties/001');
  await expect.poll(() => page.evaluate(() => window.__batch12DetailHistoryGap?.patched)).toBe(false);
  const origin = await page.evaluate(() => performance.timeOrigin);
  const historyLength = await page.evaluate(() => history.length);
  const chosen = (name: string) => page.getByRole('main').getByRole('link', { name, exact: true })
    .or(page.getByRole('tab', { name, exact: true })).first();
  await expect(page.getByRole('heading', { name: /^What the letters mean/ })).toBeVisible();
  await expect(page).toHaveURL(/tab=scores/);
  expect(await page.evaluate(() => history.state.batch12Owner)).toBe('preserve-me');
  expect(await page.evaluate(() => history.length)).toBe(historyLength);
  await page.evaluate(() => history.pushState(null, '', '/counties/001'));
  await expect(page.getByRole('heading', { name: 'Nairobi County', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^What the letters mean/ })).toHaveCount(0);
  await expect(chosen('Overview')).toBeVisible();
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(origin);
});
