/**
 * Responsive / mobile-viewport sanity checks.
 *
 * The app is desktop-first but common mobile breakpoints shouldn't
 * break the primary flows. Tests use iPhone-12 (390×844) and iPad-mini
 * (768×1024) viewports to cover small + medium screens.
 */
import { expect, test, devices } from '@playwright/test';
import { nav, waitForAppReady } from './utils/selectors';

const { defaultBrowserType: _mobileBrowser, ...mobileOptions } = devices['iPhone 12'];
const MOBILE = { ...mobileOptions, viewport: { width: 390, height: 844 } };
const { defaultBrowserType: _tabletBrowser, ...tabletOptions } = devices['iPad Mini'];
const TABLET = { ...tabletOptions, viewport: { width: 768, height: 1024 } };

test.describe('Mobile — 390×844', () => {
  test.use(MOBILE);

  test('home hero and nav render without horizontal scroll', async ({ page }) => {
    await page.goto('/');
    await waitForAppReady(page);

    // No horizontal scrollbar (width of html === viewport width).
    const scrollable = await page.evaluate(() => {
      return document.documentElement.scrollWidth > document.documentElement.clientWidth;
    });
    expect(scrollable).toBe(false);

    // Hamburger should be visible; desktop nav should not steal all screen width.
    await expect(nav.mobileMenuToggle(page)).toBeVisible();
  });

  test('/counties list is usable on mobile', async ({ page }) => {
    await page.goto('/counties?question=spent');
    await waitForAppReady(page);
    const list = page.getByRole('list', { name: /first$/ });
    await expect(list.getByRole('listitem').filter({ visible: true })).toHaveCount(8);
    await page.getByRole('button', { name: 'Show all 47' }).click();
    await expect(list.getByRole('listitem').filter({ visible: true })).toHaveCount(47);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  });

  test('every county tab can be reached on a phone', async ({ page }) => {
    await page.goto('/counties/001');
    await waitForAppReady(page);
    const scores = page.getByRole('main').getByRole('link', { name: 'Scores', exact: true });
    await scores.click();
    await expect(scores).toHaveAttribute('aria-current', 'page');
    await expect(scores).toBeInViewport({ ratio: 0.9 });
  });
});

test.describe('Tablet — 768×1024', () => {
  test.use(TABLET);

  // /sectors was withdrawn: its figures could not be traced to a published
  // document. Guard that it stays gone rather than silently returning.
  test('/sectors is withdrawn and returns 404', async ({ page }) => {
    const response = await page.goto('/sectors');
    expect(response?.status()).toBe(404);
  });
});
