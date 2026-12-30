import { expect, test, type Page } from '@playwright/test';
import routes from '../../e2e/route-coverage.json';
import { allowRequest } from './requestPolicy';

const site = 'https://www.auditgava.com';

test.beforeEach(async ({ context, page }, testInfo) => {
  await context.route('**/*', route =>
    allowRequest(route.request()) ? route.continue() : route.abort(),
  );
  // Report only cases that obtained a browser page, even if navigation fails.
  await testInfo.attach('anonymous-browser-ready', { body: 'ready', contentType: 'text/plain' });
});

async function open(page: Page, path: string, destination = path) {
  const response = await page.goto(path, { waitUntil: 'domcontentloaded' });
  expect(response?.status(), 'Final document status').toBe(200);
  await expect(page).toHaveURL(new URL(destination, site).href);
}

for (const { access, route, sample, heading, destination, sections } of routes) {
  if (access !== 'public') continue;
  test(`page:${route}`, async ({ page }) => {
    await open(page, sample, destination);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { name: heading, level: 1, exact: true })).toBeVisible();
    for (const name of sections ?? []) {
      await expect(main.getByRole('heading', { name, exact: true })).toBeVisible();
    }
    if (route === '/reports/[domain]/[documentId]') {
      // This sample omits snapshot identity. It must fail closed.
      await expect(main.getByRole('heading', { name: 'This exact report view is unavailable' })).toBeVisible();
      await expect(main.getByRole('region', { name: 'Figures in this post' })).toHaveCount(0);
    }
  });
}

test('audit-headline', async ({ page, request }) => {
  await open(page, '/audits');
  const response = await request.get('/api/v1/audit-records/verdicts?scope=county', { timeout: 12_000 });
  expect(response.status(), 'County verdicts HTTP status').toBe(200);
  const { years: [{ year, counts: { clean, total } }] } = await response.json();
  expect(Number.isSafeInteger(clean) && clean >= 0 && total === 47, 'Every county has a verdict').toBe(true);

  const main = page.getByRole('main');
  await expect(main.getByText(`${clean} of ${total} counties got a clean report for ${year}.`)).toBeVisible();
  await page.waitForLoadState('load');
  const finder = main.getByRole('combobox', { name: 'Find a ministry or a county' });
  await finder.fill('Kisumu');
  await finder.press('Enter');
  await expect(page).toHaveURL(`${site}/counties/kisumu?tab=auditor`);
});

test.describe('Phone viewport', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('budget-guide-mobile', async ({ page }) => {
    await open(page, '/learn/budget-guide?step=revenue');
    const main = page.getByRole('main');
    for (const step of ['spending', 'revenue', 'financing', 'counties', 'audit']) {
      await expect(main.locator(`#${step}`).getByRole('heading', { level: 2 })).toBeVisible();
    }
    await expect(main.locator('#revenue').getByRole('heading', { level: 2 })).toBeInViewport();
    await page.waitForLoadState('load');
    await main.getByRole('link', { name: 'How your county gets its money' }).tap();
    await expect(page).toHaveURL(`${site}/learn/county-money-guide`);
  });
});

test('government-problem', async ({ page }) => {
  await open(page, '/learn/government');
  await page.waitForLoadState('load');
  const main = page.getByRole('main');
  const problem = main.getByRole('button', { name: 'My passport is late' });
  await expect(problem).toHaveAttribute('aria-expanded', 'false');
  await problem.press('Enter');
  await expect(problem).toHaveAttribute('aria-expanded', 'true');
  await expect(main.getByRole('heading', { name: 'This is the national government’s job' })).toBeVisible();
});
