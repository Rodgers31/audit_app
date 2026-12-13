import { expect, test, type Page, type Route } from '@playwright/test';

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

async function countyLink(page: Page, county: County) {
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
  return { link, href };
}

async function openCounty(page: Page, county: County) {
  const { link, href } = await countyLink(page, county);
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

async function omitCountyMetadata(route: Route) {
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
  await route.fulfill({ status: 200, headers, body: interrupted });
}

function documentAppearance(page: Page) {
  return page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    return {
      dark: document.documentElement.classList.contains('dark'),
      foreground: getComputedStyle(document.body).color,
      background: getComputedStyle(document.body).backgroundColor,
      fonts: ['sans', 'display', 'mono'].map(font => root.getPropertyValue('--font-audit-' + font).trim()),
    };
  });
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

for (const { name, leaveDuringRecovery } of [
  { name: 'Back to a county whose navigation was interrupted completes the county page', leaveDuringRecovery: false },
  { name: 'another Back retries a county recovery that was left in progress', leaveDuringRecovery: true },
]) {
  test(name, async ({ page }) => {
    const errors: Error[] = [];
    page.on('pageerror', error => errors.push(error));
    const prefetch = page.waitForResponse(response => {
      const url = new URL(response.url());
      return isCountyFlight(url, 'Nairobi') && url.searchParams.has('fy') &&
        Boolean(response.request().headers()['next-router-prefetch']);
    });
    await page.goto('/counties');
    const originalDocument = await page.evaluate(() => performance.timeOrigin);
    const firstRead = Promise.withResolvers<void>();
    const recoveryRead = Promise.withResolvers<void>();
    let delayedRequest: ReturnType<Route['request']> | undefined;
    let recoveryRequest: ReturnType<Route['request']> | undefined;
    let fullReads = 0;
    const firstResponse = page.waitForResponse(response => response.request() === delayedRequest);
    const recoveryResponse = leaveDuringRecovery ? page.waitForResponse(response => response.request() === recoveryRequest) : undefined;
    await page.route(url => isCountyFlight(url, 'Nairobi'), async route => {
      const request = route.request();
      if (request.headers()['next-router-prefetch']) return route.continue();
      fullReads++;
      if (!delayedRequest) {
        delayedRequest = request;
        await firstRead.promise;
      } else if (leaveDuringRecovery && fullReads === 2) {
        recoveryRequest = request;
        await recoveryRead.promise;
      }
      await route.continue();
    });

    const budgetHeading = page.getByRole('heading', { name: /Kenya.s Budget & Spending/i, level: 1 });
    const { link, href } = await countyLink(page, 'Nairobi');
    await link.scrollIntoViewIfNeeded();
    const prefetched = await prefetch;
    expect(await prefetched.finished()).toBeNull();
    expect(new URL(prefetched.url()).searchParams.get('fy')).toBe(new URL(href, page.url()).searchParams.get('fy'));
    try {
      await link.click();
      await expect(page).toHaveURL(new URL(href, page.url()).href);
      await expect(page.getByRole('status').getByText('Loading county data…')).toBeAttached();
      await page.getByRole('banner').getByRole('link', { name: 'Budget', exact: true }).first().click();
      await expect(budgetHeading).toBeVisible();
    } finally {
      firstRead.resolve();
    }
    const abandoned = await firstResponse;
    expect(abandoned.status()).toBe(200);
    expect(await abandoned.finished()).toBeNull();
    await expect(budgetHeading).toBeVisible();
    expect(fullReads).toBe(1);
    const historyLength = await page.evaluate(() => history.length);

    await page.goBack({ waitUntil: 'commit' });
    if (recoveryResponse) {
      try {
        await expect.poll(() => fullReads).toBe(2);
        await page.goForward({ waitUntil: 'commit' });
        await expect(budgetHeading).toBeVisible();
      } finally {
        recoveryRead.resolve();
      }
      const abandonedRecovery = await recoveryResponse;
      expect(abandonedRecovery.status()).toBe(200);
      expect(await abandonedRecovery.finished()).toBeNull();
      await page.goBack({ waitUntil: 'commit' });
    }
    await expectCounty(page, 'Nairobi', href);
    const expectedReads = leaveDuringRecovery ? 3 : 2;
    expect(fullReads).toBe(expectedReads);
    await page.goForward({ waitUntil: 'commit' });
    await expect(budgetHeading).toBeVisible();
    await page.goBack({ waitUntil: 'commit' });
    await expectCounty(page, 'Nairobi', href);
    await page.goBack({ waitUntil: 'commit' });
    await expect(page.getByRole('heading', { name: explorer, level: 1 })).toBeVisible();
    expect(fullReads).toBe(expectedReads);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(originalDocument);
    expect(await page.evaluate(() => history.length)).toBe(historyLength);
    expect(errors).toEqual([]);
  });
}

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

test('an incomplete 200 Flight response offers a county reload and preserves history across repeats', async ({ browserName, page }) => {
  let interruptions = 0;
  await page.route(url => isCountyFlight(url, 'Nairobi') || isCountyFlight(url, 'Mombasa'), async route => {
    if (route.request().headers()['next-router-prefetch']) return route.continue();
    interruptions++;
    await omitCountyMetadata(route);
  });

  // A saved dark preference overrides the browser's light system theme.
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => localStorage.setItem('theme', 'dark'));
  await page.goto('/counties');
  const appearance = await documentAppearance(page);
  expect(appearance.dark).toBe(true);
  expect(appearance.fonts.every(Boolean)).toBe(true);
  const documents: string[] = [];
  page.on('request', request => {
    if (request.isNavigationRequest()) documents.push(new URL(request.url()).pathname);
  });

  for (const county of ['Nairobi', 'Mombasa'] as const) {
    const historyBeforeReload = documents.length;
    const href = await openCounty(page, county);
    await expect(page).toHaveURL(new URL(href, page.url()).href);
    const heading = page.getByRole('heading', { name: 'County Details', level: 1 });
    await expect(heading).toBeVisible();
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
    await page.setViewportSize({ width: county === 'Nairobi' ? 360 : 1280, height: 900 });
    await expect.poll(() => documentAppearance(page)).toEqual({ ...appearance, background: 'rgb(13, 23, 17)' });
    await expect(heading).toHaveCSS('font-family', /barlowCondensed/);
    await expect(retry).toHaveCSS('border-radius', '4px');
    const historyLength = await page.evaluate(() => history.length);
    expect(documents).toHaveLength(historyBeforeReload);
    // WebKit on macOS uses Option-Tab to include buttons and links.
    await page.keyboard.press(browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab');
    await expect(retry).toBeFocused();
    await expect(retry).toHaveCSS('outline-style', 'solid');
    await expect(retry).toHaveCSS('outline-width', '2px');
    await expect(retry).toHaveCSS('outline-offset', '3px');
    await expect(retry).toHaveCSS('outline-color', 'rgb(63, 167, 111)');
    await retry.press('Enter');
    await expectCounty(page, county, href);
    expect(documents.slice(historyBeforeReload)).toEqual(['/counties/' + countyOptions[county].id]);
    expect(await page.evaluate(() => history.length)).toBe(historyLength);
    await expect.poll(() => documentAppearance(page)).toEqual(appearance);
    await page.setViewportSize({ width: 1280, height: 900 });

    await page.goBack();
    await expect(page.getByRole('heading', { name: explorer, level: 1 })).toBeVisible();
    await page.goForward();
    await expectCounty(page, county, href);
    await page.goBack();
    await expect(page.getByRole('heading', { name: explorer, level: 1 })).toBeVisible();
  }
  expect(interruptions).toBe(2);
});

test('a finding’s published Murang’a link recovers the exact county slug', async ({ page, request }) => {
  const target = '/counties/muranga-county';
  const response = await request.get('/api/v1/counties/021/comprehensive');
  expect(response.ok()).toBe(true);
  const county = await response.json();
  expect(county.audit.entity_id).toBeGreaterThan(0);
  await page.route(url => url.pathname === target && url.searchParams.has('_rsc'), route =>
    route.request().headers()['next-router-prefetch'] ? route.continue() : omitCountyMetadata(route));

  await page.goto('/audits/county/' + county.audit.entity_id + '#audit-findings-heading');
  await page.getByRole('table').getByRole('button', { name: /Unaccounted test payment/ }).first().click();
  const countyLink = page.getByRole('complementary').getByRole('link', { name: /Murang.a County/ });
  await expect(countyLink).toHaveAttribute('href', target);
  await countyLink.click();
  await expect(page).toHaveURL(new URL(target, page.url()).href);
  const retry = page.getByRole('button', { name: 'Retry', exact: true });
  await expect(retry).toBeVisible();
  await retry.click();
  await expect(page).toHaveURL(new URL(target, page.url()).href);
  await expect(page.getByRole('heading', { name: "Murang'a County", level: 1 })).toBeVisible();
  await expect(page.locator('link[rel="canonical"]').first()).toHaveAttribute('href', /\/counties\/Murang%27a$/);
});
