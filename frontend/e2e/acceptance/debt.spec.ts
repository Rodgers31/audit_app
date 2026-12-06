import { expect, Page, test } from '@playwright/test';
import { createHmac } from 'node:crypto';

// The acceptance fixture API refuses the server's national-debt prefetch.
// Each test can therefore supply a browser observation without SSR caching
// hiding the input. All other routes use the shared fixture-backed API.
async function nationalObservation(page: Page, patch: Record<string, unknown> = {}) {
  await page.route('**/api/v1/debt/national', (route) => route.fulfill({
    contentType: 'application/json',
    json: {
      status: 'success',
      data: {
        total_outstanding: 12_000_000_000_000,
        gdp: 20_000_000_000_000,
        debt_to_gdp_ratio: 69.3,
        debt_to_gdp_year: 2025,
        debt_to_gdp_basis: 'IMF General Government Gross Debt, % of GDP (GGXWDG_NGDP) — vintage-consistent',
        debt_to_gdp_source: 'IMF World Economic Outlook',
        debt_to_gdp_vintage: '2026-10-27T04:38:48Z',
        figure_qualifications: {
          derived_ratio: { status: 'qualified', reason: 'published_imf_ratio_outside_seven_table_contract' },
        },
        categories: {},
        summary: {},
        debt_sustainability: {
          imf_dsa: {
            overall_risk_of_debt_distress: 'High',
            risk_of_external_debt_distress: 'High',
            source: {
              series: 'IMF Country Report No. 24/316',
              url: 'https://www.imf.org/-/media/files/publications/cr/2024/english/1kenea2024003-print-pdf.pdf',
              page: 132,
              dsa_date: '2024-10-18',
              published: '2024-11-01',
            },
            latest_confirmed: { as_of: '2026-03-31' },
          },
        },
        ...patch,
      },
    },
  }));
}

test('debt page separates the nominal observation from the dated DSA', async ({ page }) => {
  await nationalObservation(page);
  await page.goto('/debt');
  const ratio = page.getByRole('region', { name: 'Debt-to-GDP', exact: true });
  await expect(ratio).toContainText('69.3%');
  await expect(ratio).toContainText('Nominal debt');
  await expect(ratio.getByRole('link', { name: 'IMF World Economic Outlook · GGXWDG_NGDP' }))
    .toHaveAttribute('href', 'https://www.imf.org/external/datamapper/GGXWDG_NGDP@WEO/KEN');
  await expect(ratio).toContainText('Reference year: 2025');
  await expect(ratio).toContainText('Data snapshot: 27 October 2026');
  await expect(page.getByText('vs PFM Act 55%')).toHaveCount(0);
  await expect(ratio.getByRole('img')).toHaveCount(0);
  await expect(ratio.locator('[style*="background"]')).toHaveCount(0);
  await expect(page.getByText('High', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'IMF–World Bank DSA, Oct 2024' }))
    .toHaveAttribute('href', /#page=132$/);
  await expect(page.getByText(/Published 1 Nov 2024/)).toContainText('31 Mar 2026');
});

test('missing ratio and assessment stay absent despite register and GDP inputs', async ({ page }) => {
  await nationalObservation(page, { debt_to_gdp_ratio: null, debt_sustainability: {} });
  await page.goto('/debt');
  const ratio = page.getByRole('region', { name: 'Debt-to-GDP', exact: true });
  await expect(ratio).toContainText('Debt-to-GDP unavailable. We couldn’t confirm the figure’s year and source.');
  await expect(ratio).not.toContainText('60.0%');
  await expect(ratio.getByRole('link', { name: /IMF World Economic Outlook/ })).toHaveCount(0);
  await expect(page.getByText('Not assessed', { exact: true })).toBeVisible();
  await expect(page.getByText('vs PFM Act 55%')).toHaveCount(0);
});

test('a published zero remains zero without a risk band', async ({ page }) => {
  await nationalObservation(page, { debt_to_gdp_ratio: 0, debt_sustainability: {} });
  await page.goto('/debt');
  const ratio = page.getByRole('region', { name: 'Debt-to-GDP', exact: true });
  await expect(ratio).toContainText('0.0%');
  await expect(ratio.getByRole('img')).toHaveCount(0);
  await expect(ratio.locator('[style*="background"]')).toHaveCount(0);
  await expect(page.getByText('Not assessed', { exact: true })).toBeVisible();
});

test('Home and Debt refresh dated stock after signed revalidation without retaining stale client data', async ({ browser, baseURL, request }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false, userAgent: 'Twitterbot/1.0' });
  const page = await context.newPage();
  const headline = page.getByTestId('national-debt-outstanding');
  const home = await context.newPage();
  const homeSummary = home.locator('[data-summary-debt]');
  const hydratedPage = await browser.newPage({ baseURL });
  async function setSource(state: 'unavailable' | 'no-data' | 'initial' | 'updated' | 'zero') {
    expect((await request.post(`http://127.0.0.1:8125/__fixture/debt/${state}`)).ok()).toBeTruthy();
  }
  async function proxyHeadline() {
    const response = await request.get('/api/v1/debt/headline');
    expect(response.ok()).toBeTruthy();
    return response.json();
  }
  async function revalidatePages(paths = ['/', '/debt']) {
    const body = JSON.stringify({
      protocol: 'nightly-refresh-v2', ts: Math.floor(Date.now() / 1000), nonce: 'a'.repeat(32),
      context: { source_sha: 'a'.repeat(40), plan_sha256: 'b'.repeat(64), run_id: '1', run_attempt: '1', schema_head: 'f1077e000002' },
      paths, backend_adoption_sha256: 'c'.repeat(64),
    });
    const sign = (value: string) => createHmac('sha256', 'browser-test-only-secret').update(value).digest('hex');
    const response = await request.post('/api/revalidate', {
      data: body, headers: { 'content-type': 'application/json', 'x-revalidate-signature': sign(body) },
    });
    expect(response.ok()).toBeTruthy();
    expect(response.headers()['x-revalidate-response-signature']).toBe(sign(await response.text()));
    expect((await response.json()).result.revalidated).toEqual(paths);
  }

  try {
    await page.goto('/debt');
    await expect(headline).toHaveCount(0);

    await setSource('no-data');
    expect(await proxyHeadline()).toEqual({ status: 'no_data', observation: null });
    await page.reload();
    await expect(headline).toHaveText('Debt total unavailable');

    await setSource('initial');
    expect((await proxyHeadline()).observation).toMatchObject({ as_of: '2026-06-30', total_debt_kes: 13_097_471_100_000 });
    await page.reload();
    await expect(headline).toHaveText('KES 13.10T');
    await revalidatePages(['/']);
    await home.goto('/');
    await expect(homeSummary).toContainText('KES 13.10T');
    await expect(homeSummary).toContainText('30 June 2026');
    await hydratedPage.goto('/');
    await expect(hydratedPage.locator('[data-summary-debt]')).toContainText('KES 13.10T');

    await setSource('updated');
    expect((await proxyHeadline()).observation).toMatchObject({ as_of: '2026-09-30', total_debt_kes: 13_532_780_000_000 });
    await page.reload();
    await expect(headline).toHaveText('KES 13.10T');
    await home.reload();
    await expect(homeSummary).toContainText('KES 13.10T');
    await revalidatePages();
    await page.reload();
    await expect(headline).toHaveText('KES 13.53T');
    await home.reload();
    await expect(homeSummary).toContainText('KES 13.53T');
    await expect(homeSummary).toContainText('30 September 2026');
    await hydratedPage.locator('main a[href="/debt"]').first().click();
    await expect(hydratedPage).toHaveURL(/\/debt$/);
    await expect(hydratedPage.getByTestId('national-debt-outstanding')).toHaveText('KES 13.53T');

    await setSource('zero');
    await revalidatePages(['/debt']);
    await page.reload();
    await expect(headline).toHaveText('KES 0');
    await setSource('updated');
    await page.reload();
    await expect(headline).toHaveText('KES 0');
  } finally {
    await setSource('unavailable');
    await revalidatePages();
    await hydratedPage.close();
    await context.close();
  }
});
