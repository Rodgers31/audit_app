import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const routes = [
  { path: '/sources', title: 'Where the data comes from', description: /who publishes the records/i },
  { path: '/learn/government', title: 'How Kenya is governed', description: /national and county governments/i },
  { path: '/learn/why-it-matters', title: 'Why public spending figures matter', description: /county reports.*follow up on public spending/i },
  { path: '/learn/county-money-guide', title: 'How your county gets its money', description: /county funding.*transfers and local collections/i, streamed: true },
  { path: '/accountability/unaccounted-funds', title: 'Unaccounted funds', description: /Office of the Auditor-General/ },
] as const;

function readHead(page: Page, rawHtml: string) {
  return page.evaluate(html => {
    const { head } = new DOMParser().parseFromString(html, 'text/html');
    const content = (name: string) => head.querySelector(`meta[name="${name}"]`)?.getAttribute('content') ?? null;

    return {
      titles: Array.from(head.querySelectorAll('title'), title => title.textContent),
      description: content('description'),
      openGraphDescription: head.querySelector('meta[property="og:description"]')?.getAttribute('content') ?? null,
      twitterDescription: content('twitter:description'),
      robots: content('robots'),
      referrer: content('referrer'),
    };
  }, rawHtml);
}

test('public route titles and descriptions are in the server HTML', async ({ request, page }) => {
  const heads = await Promise.all(routes.map(async (route) => {
    // Next includes streamed metadata in the raw head for social crawlers.
    const options = 'streamed' in route ? { headers: { 'User-Agent': 'Twitterbot/1.0' } } : undefined;
    const response = await request.get(route.path, options);
    expect(response.ok(), route.path).toBe(true);
    return readHead(page, await response.text());
  }));

  routes.forEach(({ title, description }, index) => {
    expect(heads[index].titles).toEqual([`${title} | AuditGava`]);
    expect(heads[index].description).toMatch(description);
  });
  expect(new Set(heads.map(head => head.description)).size).toBe(routes.length);
});

test('page and link-preview descriptions describe sources without promising a refresh schedule', async ({ request, page }) => {
  const expected = 'Explore Kenya’s national debt, budgets, county spending and audit findings from official records.';
  for (const path of ['/', '/reset-password']) {
    const response = await request.get(path);
    expect(response.ok(), path).toBe(true);
    const head = await readHead(page, await response.text());
    expect(head.description).toBeTruthy();
    expect(head.description).not.toMatch(/nightly|daily|real.time/i);
    expect(head.openGraphDescription).toBe(expected);
    expect(head.twitterDescription).toBe(expected);
    if (path === '/reset-password') expect(head.description).toBe(expected);
  }
});

test('Sources metadata stays separate from the figure receipt', async ({ request, page }) => {
  // Use the crawler response, which places dynamic metadata in the raw head.
  const options = { headers: { 'User-Agent': 'Twitterbot/1.0' } };
  const rootInheriting = await request.get('/reset-password', options);
  const figure = await request.get('/sources/figures/budget_lines/1', options);
  const unavailable = await request.get('/sources/figures/unknown/1', options);
  expect(figure.ok()).toBe(true);
  const baselineHead = await readHead(page, await rootInheriting.text());
  const figureHead = await readHead(page, await figure.text());
  expect(figureHead.titles).toEqual(['Budget allocation: KES 8,000,000,000 allocated (Total · 2024/25) | AuditGava']);
  expect((await readHead(page, await unavailable.text())).titles).toEqual(['Figure evidence | AuditGava']);
  expect(figureHead.description).toBeTruthy();
  expect(figureHead.description).toBe(baselineHead.description);
  expect(figureHead.robots).toBe(baselineHead.robots);
  expect(figureHead.referrer).toBe(baselineHead.referrer);
});

test('Sources keeps its title when the client loads the publisher list', async ({ page }) => {
  await page.route('**/api/v1/sources/summary', route => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' },
    json: {
      total_documents: 1,
      sources: [{
        publisher: 'National Treasury',
        website: 'https://www.treasury.go.ke/',
        document_count: 1,
        last_fetched: null,
        doc_types: {},
      }],
    },
  }));

  await page.goto('/sources');
  await expect(page.getByRole('heading', { name: 'Where the data comes from', level: 1 })).toBeVisible();
  await expect(page.getByText('National Treasury', { exact: true })).toBeVisible();
  await expect(page).toHaveTitle('Where the data comes from | AuditGava');
});

test('breadcrumbs name public pages and leave room for the back link on phones', async ({ page }) => {
  const trails = [
    ['/accountability/unaccounted-funds', 'Audit findings', '/audits', 'Unaccounted funds', 'Audit findings'],
    ['/learn/why-it-matters', 'Learn', '/learn', 'Why this matters', 'Learn'],
  ] as const;
  for (const [path, parent, parentHref, title, back] of trails) {
    await page.setViewportSize({ width: 1280, height: 850 });
    await page.goto(path);
    const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
    await expect(breadcrumb.getByRole('link', { name: parent, exact: true })).toHaveAttribute('href', parentHref);
    await expect(breadcrumb.locator('[aria-current="page"]')).toHaveText(title);
    await page.setViewportSize({ width: 360, height: 820 });
    await expect(breadcrumb).toBeHidden();
    await expect(page.getByRole('main').locator('header').getByRole('link', { name: back, exact: true })).toBeVisible();
  }
});

test('a figure’s breadcrumb names the page above it, and its title names the figure', async ({ page }) => {
  for (const viewport of [{ width: 1280, height: 850 }, { width: 360, height: 820 }]) {
    await page.setViewportSize(viewport);
    await page.goto('/sources/figures/budget_lines/1');
    const header = page.getByRole('main').locator('header');
    const parent = header.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Sources', exact: true });
    await expect(parent).toBeVisible();
    await expect(parent).toHaveAttribute('href', '/sources');
    await expect(header.getByRole('heading', { level: 1 })).toHaveText(/^Budget allocation/);
  }
});
