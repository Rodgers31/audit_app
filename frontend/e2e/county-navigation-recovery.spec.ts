import { expect, test, type Page } from '@playwright/test';

const explorer = 'County Explorer';
const countyOptions = {
  Nairobi: { id: '001', canonical: '/counties/nairobi' },
  Mombasa: { id: '047', canonical: '/counties/mombasa' },
} as const;
type County = keyof typeof countyOptions;

test.beforeEach(async ({ page }) => {
  await page.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort());
});

function isCountyFlight(url: URL, county: County) {
  return url.pathname === '/counties/' + countyOptions[county].id && url.searchParams.has('_rsc');
}

async function openCounty(page: Page, county: County) {
  const year = page.getByRole('combobox', { name: 'Year', exact: true });
  await expect(year).toBeEnabled();
  await page.getByRole('searchbox').fill(county);
  await page.getByRole('list', { name: 'County Rankings' })
    .getByRole('button', { name: new RegExp(county, 'i') }).click();
  const map = page.getByRole('region', { name: 'County spending map' });
  await expect(map.getByRole('heading', { name: county + ' County', exact: true })).toBeVisible();
  const link = map.getByRole('link', { name: new RegExp('^Open ' + county, 'i') });
  const href = (await link.getAttribute('href'))!;
  const target = new URL(href, page.url());
  expect(target.pathname).toBe('/counties/' + countyOptions[county].id);
  expect(target.searchParams.get('fy')).toBe(await year.inputValue());
  await link.click();
  return href;
}

async function expectCounty(page: Page, county: County, href: string) {
  await expect(page).toHaveURL(new URL(href, page.url()).href);
  await expect(page.getByRole('heading', { name: county + ' County', level: 1 })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Overview', selected: true })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'All Counties', exact: true })).toHaveAttribute('href', '/counties');
  const canonicals = page.locator('link[rel="canonical"]');
  await expect.poll(() => canonicals.evaluateAll(links =>
    Array.from(new Set(links.map(link => new URL(link.getAttribute('href')!).pathname))),
  )).toEqual([countyOptions[county].canonical]);
}

test('an ordinary Explorer click and browser history keep the correct county', async ({ page }) => {
  await page.goto('/counties');
  const originalDocument = await page.evaluate(() => performance.timeOrigin);
  const href = await openCounty(page, 'Nairobi');
  await expectCounty(page, 'Nairobi', href);
  await page.goBack();
  await expect(page.getByRole('heading', { name: explorer, level: 1 })).toBeVisible();
  await page.goForward();
  await expectCounty(page, 'Nairobi', href);
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(originalDocument);
});

test('a cancelled Flight request before response headers falls back to the county document', async ({ page }) => {
  await page.goto('/counties');
  let aborted = 0;
  await page.route(url => isCountyFlight(url, 'Nairobi'), async route => {
    if (route.request().headers()['next-router-prefetch'] || aborted) return route.continue();
    aborted++;
    await route.abort('aborted');
  });
  const documentResponse = page.waitForResponse(response =>
    response.request().isNavigationRequest() && new URL(response.url()).pathname === '/counties/001');
  const href = await openCounty(page, 'Nairobi');
  expect((await documentResponse).status()).toBe(200);
  await expectCounty(page, 'Nairobi', href);
  expect(aborted).toBe(1);
});

test('an incomplete 200 Flight response offers a county reload and preserves history across repeats', async ({ page }) => {
  let interruptions = 0;
  await page.route(url => isCountyFlight(url, 'Nairobi') || isCountyFlight(url, 'Mombasa'), async route => {
    if (route.request().headers()['next-router-prefetch']) return route.continue();
    const real = await route.fetch({ maxRetries: 0 });
    expect(real.status()).toBe(200);
    const headers = real.headers();
    expect(headers['content-type']).toMatch(/^text\/x-component/);
    const body = await real.body();
    // Omit a referenced metadata row from the HTTP 200 stream. Keep the Flight
    // envelope intact even when Next emits rows in a different order, so the
    // URL commits and only rendering the incomplete stream fails.
    const metadataRows = Array.from(body.toString('latin1').matchAll(/^[\da-f]+:\{"metadata":.*\n/gm));
    expect(metadataRows).toHaveLength(1);
    const [metadata] = metadataRows;
    const from = metadata.index!;
    const interrupted = Buffer.concat([body.subarray(0, from), body.subarray(from + metadata[0].length)]);
    delete headers['content-encoding'];
    delete headers['content-length'];
    delete headers['transfer-encoding'];
    interruptions++;
    await route.fulfill({ status: 200, headers, body: interrupted });
  });

  await page.goto('/counties');
  const documents: string[] = [];
  page.on('request', request => {
    if (request.isNavigationRequest()) documents.push(new URL(request.url()).pathname);
  });

  for (const county of ['Nairobi', 'Mombasa'] as const) {
    const historyBeforeReload = documents.length;
    const href = await openCounty(page, county);
    await expect(page).toHaveURL(new URL(href, page.url()).href);
    await expect(page.getByRole('heading', { name: 'County Details', level: 1 })).toBeVisible();
    const retry = page.getByRole('button', { name: 'Retry', exact: true });
    await expect(retry).toBeVisible();
    await expect(page.getByRole('alert').getByText('Failed to load county data')).toBeVisible();
    const allCounties = page.getByRole('link', { name: 'All Counties', exact: true });
    await expect(allCounties).toHaveAttribute('href', '/counties');
    if (county === 'Nairobi') {
      for (const width of [360, 390, 768, 1024, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        for (const control of [retry, allCounties]) {
          await expect(control).toBeVisible();
          const bounds = (await control.boundingBox())!;
          expect(bounds.height).toBeGreaterThanOrEqual(44);
          expect(bounds.x).toBeGreaterThanOrEqual(0);
          expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      }
    }
    const historyLength = await page.evaluate(() => history.length);
    expect(documents).toHaveLength(historyBeforeReload);
    await retry.focus();
    await expect(retry).toBeFocused();
    await retry.press('Enter');
    await expectCounty(page, county, href);
    expect(documents.slice(historyBeforeReload)).toEqual(['/counties/' + countyOptions[county].id]);
    expect(await page.evaluate(() => history.length)).toBe(historyLength);

    await page.goBack();
    await expect(page.getByRole('heading', { name: explorer, level: 1 })).toBeVisible();
    await page.goForward();
    await expectCounty(page, county, href);
    await page.goBack();
    await expect(page.getByRole('heading', { name: explorer, level: 1 })).toBeVisible();
  }
  expect(interruptions).toBe(2);
});
