/**
 * User-flow tests — exercise the app the way a human uses it.
 *
 * The specs in this file simulate complete user journeys rather than
 * isolated component assertions, and they focus on the state-
 * preservation expectations that are easy to regress on:
 *
 *   • Browser back restores the previous page's state (question, county,
 *     scroll position).
 *   • Browser forward / back through a multi-step flow doesn't lose
 *     context.
 *
 * These are the "doesn't feel broken" tests. If they fail, the app
 * may be technically working but users will curse at it.
 */
import { expect, test } from '@playwright/test';
import { waitForAppReady } from './utils/selectors';

test.describe('Back-navigation state preservation', () => {
  test('Back from a county returns to the same question, county and place on the page', async ({ page }) => {
    await page.goto('/counties?question=spent&county=siaya');
    await waitForAppReady(page);
    const link = page.getByRole('link', { name: 'Open its page' });
    await page.evaluate(() => window.scrollTo(0, 250));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
    await link.click();
    await page.waitForURL(/\/counties\/siaya$/, { timeout: 15_000 });
    await page.goBack();
    await expect(page).toHaveURL(/\/counties\?question=spent&county=siaya$/, { timeout: 15_000 });
    await expect(link).toBeVisible();
    // Next puts the reader back near where they were. A return to the top fails this.
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  });
});

test.describe('URL-driven state', () => {
  test('an older link to a county’s budget opens its Money tab', async ({ page }) => {
    await page.goto('/counties/047?tab=budget');
    await waitForAppReady(page);
    await expect(page.getByRole('main').getByRole('link', { name: 'Money', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('heading', { name: /^Mombasa planned KES/ })).toBeVisible();
  });

  test('two counties side by side stay after a reload', async ({ page }) => {
    await page.goto('/counties/compare?ids=047,001');
    await waitForAppReady(page);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Mombasa and Nairobi, side by side' })).toBeVisible();
  });
});

test.describe('Keyboard navigation', () => {
  test('skip-to-main link is the first link in the keyboard order', async ({ page, browserName }) => {
    await page.goto('/');
    await waitForAppReady(page);

    await page.keyboard.press(browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab');
    await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
  });

  test('Enter on the skip link focuses the main content', async ({ page, browserName }) => {
    await page.goto('/counties');
    await waitForAppReady(page);

    await page.keyboard.press(browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab');
    await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(page).toHaveURL(/#main-content$/);
    await expect(page.getByRole('main')).toBeFocused();
  });

  test('ESC closes the mobile menu and restores focus to the toggle', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await waitForAppReady(page);

    const toggle = page.getByRole('button', {
      name: /open navigation menu|Fungua menyu/i,
    });
    await toggle.click();

    // Confirm open
    await expect(
      page.getByRole('dialog', { name: /Mobile navigation/i })
    ).toBeVisible();

    // ESC to close
    await page.keyboard.press('Escape');

    // Overlay is gone
    await expect(
      page.getByRole('dialog', { name: /Mobile navigation/i })
    ).toHaveCount(0, { timeout: 3_000 });

    // Focus restored to the toggle button
    const focusedLabel = await page.evaluate(
      () => (document.activeElement as HTMLElement | null)?.getAttribute('aria-label')
    );
    expect(focusedLabel).toMatch(/open navigation menu|Fungua menyu/i);
  });
});

test.describe('Form / filter persistence', () => {
  test('search input on /accountability/unaccounted-funds is reactive', async ({ page }) => {
    await page.route('**/api/v1/accountability/missing-funds*', (route) => route.fulfill({
      json: {
        basis: 'oag_finding_title', total_amount: null, total_cases: 1,
        affected_counties: 1, affected_national_entities: 0, fiscal_years: ['FY2020/21'],
        withheld: { count: 0, by_reason: {} },
        cases: [{ finding_id: 1, entity: 'Example County Assembly', entity_type: 'county',
          county_name: 'Example County', county_slug: 'example-county',
          title: 'Unaccounted test assets', excerpt: 'Synthetic test fixture.',
          heading: 'Basis for Qualified Opinion', fiscal_year: 'FY2020/21', page_ref: 'p.38',
          source: { document_id: 1, title: 'Test report', url: 'https://example.org/report.pdf',
            page_url: 'https://example.org/report.pdf#page=38' } }],
      },
    }));

    await page.goto('/accountability/unaccounted-funds');
    await waitForAppReady(page);

    const search = page.getByPlaceholder(/Search by county|Tafuta/i);
    await expect(search).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Example County Assembly', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Example County Assembly', exact: true })).toHaveAttribute(
      'href', '/counties/example-county'
    );
    await expect(page.locator('article a[target="_blank"]')).toHaveAttribute(
      'href', 'https://example.org/report.pdf#page=38'
    );

    await search.fill('zzzz-no-match');
    await expect(
      page.getByText(/No findings match your search/i)
    ).toBeVisible({ timeout: 5_000 });

    await search.fill('');
    // Cases return after clearing — assert at least one case card or "total" number reappears
    await expect(page.locator('article').first()).toBeVisible();
  });
});
