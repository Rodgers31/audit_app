import { expect, test } from '@playwright/test';
import { createHmac } from 'node:crypto';

// The Debt page reads the dated reports shipped with the server, so only Home follows this changing headline.
test('Home refreshes its dated stock after signed revalidation, and Debt keeps the reported total throughout', async ({ browser, baseURL, request }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false, userAgent: 'Twitterbot/1.0' });
  const page = await context.newPage();
  const total = page.getByText('KES 13.53 trillion on 30 September 2026. That is KES 235,000 for every person in Kenya.');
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
      context: { source_sha: 'a'.repeat(40), plan_sha256: 'b'.repeat(64), run_id: '1', run_attempt: '1', schema_head: 'a62e12020001' },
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
    await expect(total).toBeVisible();

    await setSource('no-data');
    expect(await proxyHeadline()).toEqual({ status: 'no_data', observation: null });

    await setSource('initial');
    expect((await proxyHeadline()).observation).toMatchObject({ as_of: '2026-06-30', total_debt_kes: 13_097_471_100_000 });
    await revalidatePages(['/']);
    await home.goto('/');
    await expect(homeSummary).toContainText('KES 13.10T');
    await expect(homeSummary).toContainText('30 June 2026');
    await hydratedPage.goto('/');
    await expect(hydratedPage.locator('[data-summary-debt]')).toContainText('KES 13.10T');

    await setSource('updated');
    expect((await proxyHeadline()).observation).toMatchObject({ as_of: '2026-09-30', total_debt_kes: 13_532_780_000_000 });
    await home.reload();
    await expect(homeSummary).toContainText('KES 13.10T');
    await revalidatePages();
    await home.reload();
    await expect(homeSummary).toContainText('KES 13.53T');
    await expect(homeSummary).toContainText('30 September 2026');
    await page.reload();
    await expect(total).toBeVisible();
    await hydratedPage.locator('main a[href="/debt"]').first().click();
    await expect(hydratedPage).toHaveURL(/\/debt$/);
    await expect(hydratedPage.getByText(/KES 13\.53 trillion on 30 September 2026/)).toBeVisible();
  } finally {
    await setSource('unavailable');
    await revalidatePages();
    await hydratedPage.close();
    await context.close();
  }
});
