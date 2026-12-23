import { expect, test, type Page, type Route } from '@playwright/test';
import { fetchBrowserFixture } from './utils/browserFixtureResponse';
import { openPage } from './utils/countyRecords';

const ANSWER = '/api/v1/budget-records/counties';

/** The first year is on the page already. Another one is read in the browser, so its answer can be changed. */
async function yearResponse(page: Page, handle: (route: Route) => Promise<void>) {
  await openPage(page, '/transparency');
  let calls = 0;
  await page.route(url => url.pathname === ANSWER && url.searchParams.get('year') === '2024-25', async route => { calls++; await handle(route); });
  await page.getByRole('combobox', { name: 'Year' }).selectOption('2024-25');
  await expect.poll(() => calls).toBeGreaterThan(0);
  return () => calls;
}
const notLoaded = (page: Page) => page.getByRole('alert').getByText('Did not load', { exact: true });
const counties = (page: Page) => page.locator('#county-spending-heading').getByRole('listitem');
const NO_FIGURES = /KES|NaN|undefined/;

test.describe('Error States - API Failures', () => {
  test('handles 500 server error gracefully', async ({ page }) => {
    const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
    await yearResponse(page, r => r.fulfill({ status: 500, json: { detail: 'Synthetic failed read' } }));
    await expect(notLoaded(page)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(page.getByRole('main')).not.toContainText(NO_FIGURES);
    expect(errors).toEqual([]);
  });
  test('handles 404 not found error', async ({ page, request }) => {
    await fetchBrowserFixture(() => request.get('/api/v1/counties/999'), 404);
    await page.goto('/counties/999');
    await expect(page.getByRole('heading', { name: 'We can’t find that county' })).toBeVisible();
  });
  test('handles network timeout gracefully', async ({ page }) => {
    await yearResponse(page, r => r.abort('timedout'));
    await expect(notLoaded(page)).toBeVisible({ timeout: 20_000 });
  });
  test('retry button works after API failure', async ({ page }) => {
    let fail = true;
    const calls = await yearResponse(page, async r => {
      if (fail) return r.fulfill({ status: 500, json: { detail: 'Synthetic failed read' } });
      await r.continue();
    });
    await expect(notLoaded(page)).toBeVisible({ timeout: 20_000 });
    const before = calls(); fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect.poll(calls).toBeGreaterThan(before);
    await expect(counties(page)).toHaveCount(6);
    await expect(counties(page).first()).toContainText('Kisumu');
  });
});

test.describe('Error States - Empty Data', () => {
  test('an answer with no counties shows no made-up ones', async ({ page }) => {
    await yearResponse(page, async r => {
      const answer = await (await r.fetch()).json();
      await r.fulfill({ json: { ...answer, counties: [] } });
    });
    await expect(page.getByRole('main')).not.toContainText('Loading');
    await expect(counties(page)).toHaveCount(0);
    await expect(page.getByRole('main')).not.toContainText(/NaN|undefined|Infinity/);
  });
  test('shows empty state for search with no results', async ({ page }) => {
    await openPage(page, '/transparency');
    await page.getByRole('searchbox', { name: 'Find a county' }).fill('NoSuchSyntheticCounty');
    await expect(counties(page)).toHaveCount(0);
    await expect(page.getByText('No county has that name.')).toBeVisible();
  });
  test('shows empty state when no reports available', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 820 });
    let releaseBundle: () => void = () => {};
    const bundle = new Promise<void>(resolve => { releaseBundle = resolve; });
    await page.route(/\/_next\/static\/chunks\/app\/audits\/page-.*\.js$/, async route => {
      await bundle;
      await route.continue();
    });
    const severity = page.getByRole('button', { name: 'Severity', exact: true });
    try {
      await page.goto('/audits', { waitUntil: 'commit' });
      await expect(severity).toBeVisible();
      await expect(severity).toBeDisabled();
    } finally {
      releaseBundle();
    }
    await expect(severity).toBeEnabled();
    await severity.press('Enter');
    const filtered = page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname === '/api/v1/audit/findings' && url.searchParams.get('severity') === 'CRITICAL';
    });
    await page.getByRole('dialog', { name: 'Severity' }).getByRole('button', { name: 'Critical' }).press('Enter');
    const response = await filtered;
    expect(response.ok()).toBe(true);
    expect(await response.json()).toMatchObject({ total: 0, items: [] });
    await expect(page.getByRole('button', { name: 'Remove Severity: Critical' })).toBeVisible();
    const findings = page.getByRole('region', { name: 'All findings', exact: true });
    await expect(findings.getByRole('status')).toHaveText('No findings match your filters.');
    await expect(page.getByRole('table', { name: 'All findings', exact: true })).toHaveCount(0);
  });
});

test.describe('Error States - Invalid Data', () => {
  test('handles malformed API response', async ({ page }) => {
    await yearResponse(page, r => r.fulfill({ contentType: 'application/json', body: 'INVALID JSON {' }));
    await expect(notLoaded(page)).toBeVisible({ timeout: 20_000 });
  });
  for (const [label, change] of [
    ['a missing name', (county: Record<string, unknown>) => { delete county.name; }],
    ['words where an amount goes', (county: Record<string, any>) => { county.spending.spent_kes = 'many'; }],
    ['an amount left out', (county: Record<string, any>) => { delete county.spending.given_kes; }],
  ] as const) {
    test(`handles malformed API response: ${label}`, async ({ page }) => {
      const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
      await yearResponse(page, async r => {
        const answer = await (await r.fetch()).json();
        expect(answer.counties).toHaveLength(47);
        change(answer.counties[0]);
        await r.fulfill({ json: answer });
      });
      await expect(notLoaded(page)).toBeVisible({ timeout: 20_000 });
      await expect(counties(page)).toHaveCount(0);
      await expect(page.getByRole('banner')).toBeVisible();
      expect(errors).toEqual([]);
    });
  }
  test('a figure a report left out is never a zero', async ({ page }) => {
    await yearResponse(page, async r => {
      const answer = await (await r.fetch()).json();
      Object.assign(answer.counties.find((county: { id: string }) => county.id === 'kisumu').unpaid_bills, { total_kes: null, share_of_budget_pct: null, absent_reason: 'Synthetic gap.' });
      await r.fulfill({ json: answer });
    });
    await expect(counties(page).filter({ hasText: 'Kisumu' })).toContainText(/Unpaid bills\s*Not reported/);
  });
});

test.describe('Error States - Authentication & Authorization', () => {
  for (const [status, title] of [[401, 'handles 401 unauthorized error'], [403, 'handles 403 forbidden error']] as const) {
    test(title, async ({ page }) => {
      await yearResponse(page, r => r.fulfill({ status, json: { detail: 'Synthetic refused read' } }));
      await expect(notLoaded(page)).toBeVisible({ timeout: 20_000 });
    });
  }
});

test.describe('Error States - Loading States', () => {
  test('shows loading state while fetching data', async ({ page }) => {
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await yearResponse(page, async r => { await pending; await r.continue(); });
    await expect(page.getByText('Loading the counties’ figures')).toBeAttached();
    await expect(page.getByRole('main')).not.toContainText(NO_FIGURES);
    release();
    await expect(counties(page)).toHaveCount(6);
  });
});

test.describe('Error States - Offline Handling', () => {
  test('handles offline state gracefully', async ({ page }) => {
    await yearResponse(page, r => r.abort('internetdisconnected'));
    await expect(notLoaded(page)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('banner')).toBeVisible();
  });
});

test.describe('Error States - Boundary Conditions', () => {
  test('handles special characters in data', async ({ page }) => {
    await yearResponse(page, async r => {
      const answer = await (await r.fetch()).json();
      answer.counties.find((county: { id: string }) => county.id === 'kisumu').name = '<script>Synthetic & County</script>';
      await r.fulfill({ json: answer });
    });
    await expect(counties(page).first()).toContainText('<script>Synthetic & County</script>');
    await expect(page.locator('main script', { hasText: 'Synthetic' })).toHaveCount(0);
  });
});
