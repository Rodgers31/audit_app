/**
 * User-flow tests — exercise the app the way a human uses it.
 *
 * The specs in this file simulate complete user journeys rather than
 * isolated component assertions, and they focus on the state-
 * preservation expectations that are easy to regress on:
 *
 *   • Browser back restores the previous page's state (pagination,
 *     scroll position, filters).
 *   • Deep links round-trip (share /counties?p=3 → opens page 3
 *     directly).
 *   • Browser forward / back through a multi-step flow doesn't lose
 *     context.
 *   • In-page tab state survives reload.
 *
 * These are the "doesn't feel broken" tests. If they fail, the app
 * may be technically working but users will curse at it.
 */
import { expect, test } from '@playwright/test';
import { waitForAppReady } from './utils/selectors';

test.describe('Back-navigation state preservation', () => {
  test('county list → detail → back restores pagination (?p=N)', async ({ page }) => {
    // Open the sortable table without a saved page.
    await page.goto('/counties?layout=table');
    await waitForAppReady(page);

    // Wait for the rankings table to populate
    const tableRow = page.locator('table tbody tr').first();
    await expect(tableRow).toBeVisible({ timeout: 15_000 });

    // Find the pagination buttons inside the rankings table container.
    // The "2" button has exactly that text — no surrounding content.
    const page2 = page
      .getByRole('button', { name: '2', exact: true })
      .first();
    await page2.click();

    // Content should now be page 2 (ranks 11-20 on 47 counties / 10 per page)
    await expect(page.getByText(/Showing\s+11[–\-]20\s+of/)).toBeVisible({
      timeout: 5_000,
    });
    await expect(page).toHaveURL(/[?&]p=2/);

    // Click any county link from page 2
    const countyLink = page.locator('table tbody tr').last().getByRole('link').first();
    await countyLink.scrollIntoViewIfNeeded();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
    await countyLink.click();
    await page.waitForURL(/\/counties\/[\w-]+/, { timeout: 15_000 });

    // Go back via browser history
    await page.goBack();
    await page.waitForURL(/\/counties(?:\?|$)/, { timeout: 15_000 });

    // Assert pagination was preserved — URL still has ?p=2, content is still page 2
    await expect(page).toHaveURL(/[?&]p=2/);
    await expect(page.getByText(/Showing\s+11[–\-]20\s+of/)).toBeVisible({
      timeout: 10_000,
    });
  });

  test('?p=N deep link round-trip (reload + share)', async ({ page }) => {
    await page.goto('/counties?layout=table&p=3');
    await waitForAppReady(page);

    await expect(page.getByText(/Showing\s+21[–\-]30\s+of/)).toBeVisible({
      timeout: 15_000,
    });
    const rows = page.getByRole('table', { name: 'County Rankings' }).locator('tbody tr');
    await expect(rows).toHaveCount(10);
    const firstCounty = rows.first().getByRole('link').first();
    const firstHref = await firstCounty.getAttribute('href');
    expect(firstHref).toMatch(/^\/counties\//);

    await page.reload();
    await expect(page).toHaveURL(/[?&]p=3$/);
    await expect(page.getByText(/Showing\s+21[–\-]30\s+of/)).toBeVisible();
    await expect(firstCounty).toHaveAttribute('href', firstHref!);
  });

  test('clamp out-of-range page to last valid page', async ({ page }) => {
    // 47 counties / 10 per page = 5 pages. Page 99 should fall back to 5.
    await page.goto('/counties?p=99');
    await waitForAppReady(page);

    await expect(page).toHaveURL(/[?&]p=5(?:&|$)/);
    await expect(page.getByText(/Showing\s+41[–\-]47\s+of|Showing\s+41[–\-]\d+\s+of/)).toBeVisible({
      timeout: 15_000,
    });
  });

  test('detail tab selection survives reload without adding a history entry', async ({ page }) => {
    // Visit /counties/047?tab=audit
    await page.goto('/counties/047?tab=audit');
    await waitForAppReady(page);
    const originalHistoryLength = await page.evaluate(() => window.history.length);

    // Navigate to a different county tab
    const accountability = page.getByRole('tab', { name: /^Score$/ });
    await accountability.click();
    await expect(page).toHaveURL(/[?&]tab=accountability/, { timeout: 5_000 });
    expect(await page.evaluate(() => window.history.length)).toBe(originalHistoryLength);

    // Tabs intentionally replace history. Reload preserves the selected tab.
    await page.reload();
    await expect(page).toHaveURL(/[?&]tab=accountability/);
    await expect(accountability).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tabpanel', { name: 'Score' })).toBeVisible();
  });
});

test.describe('URL-driven state', () => {
  test('/counties/047?tab=budget opens directly on Budget & Debt', async ({ page }) => {
    await page.goto('/counties/047?tab=budget');
    await waitForAppReady(page);

    // The Budget & Debt tab should be the active one (carries the
    // gov-forest text color in our theme).
    await expect(page).toHaveURL(/[?&]tab=budget/);
    await expect(page.getByRole('heading', { name: /Budget Summary/i })).toBeVisible();
  });

  test('/counties/compare?ids=… preserves selection across reload', async ({ page }) => {
    await page.goto('/counties/compare?ids=047,001');
    await waitForAppReady(page);

    await expect(page.getByRole('columnheader', { name: /Mombasa/i }).first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole('columnheader', { name: /Nairobi/i }).first()).toBeVisible();

    await page.reload();
    await waitForAppReady(page);

    await expect(page.getByRole('columnheader', { name: /Mombasa/i }).first()).toBeVisible({
      timeout: 15_000,
    });
  });
});

test.describe('Scroll restoration', () => {
  test('back-navigation restores approximate scroll position', async ({ page }) => {
    await page.goto('/counties?layout=table');
    await waitForAppReady(page);

    // Scroll down
    await page.evaluate(() => window.scrollTo(0, 800));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(400);
    const beforeY = await page.evaluate(() => window.scrollY);
    expect(beforeY).toBeGreaterThan(400);

    // Navigate to a county detail
    const countyLink = page.locator('table tbody tr').last().getByRole('link').first();
    await countyLink.scrollIntoViewIfNeeded();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
    await countyLink.click();
    await page.waitForURL(/\/counties\/[\w-]+/, { timeout: 15_000 });

    // Back — Next's experimental.scrollRestoration should put us back
    // near where we were. Allow a generous tolerance; the list may be
    // shorter if filters were applied.
    await page.goBack();
    await expect(page).toHaveURL(/\/counties(?:\?|$)/, { timeout: 15_000 });

    // Wait for restoration after hydration instead of sampling an animation
    // after a fixed sleep. A return to the top still fails this assertion.
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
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
