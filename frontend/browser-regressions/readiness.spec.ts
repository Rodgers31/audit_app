import { test, expect, type Page } from '@playwright/test';

declare global {
  interface Window { __batch12ReleaseStream: () => void; }
}

async function holdStreamPromotion(page: Page) {
  await page.addInitScript(() => {
    let promote: (...args: unknown[]) => unknown;
    let wrapper: (...args: unknown[]) => unknown;
    const pending: (() => unknown)[] = [];
    let released = false;
    Object.defineProperty(window, '$RV', {
      configurable: true,
      get: () => wrapper,
      set(callback) {
        promote = callback;
        wrapper = function (this: unknown, ...args: unknown[]) {
          const invoke = () => Reflect.apply(promote, this, args);
          if (released) return invoke();
          pending.push(invoke);
        };
      },
    });
    window.__batch12ReleaseStream = () => {
      released = true;
      pending.splice(0).forEach(invoke => invoke());
    };
  });
}

async function holdBootstrap(page: Page) {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/_next/static/**/*.js', async route => {
    await pending;
    await route.continue();
  });
  return release;
}

test('county heading is available while bootstrap and stream promotion are pending', async ({ page }) => {
  await holdStreamPromotion(page);
  const releaseBootstrap = await holdBootstrap(page);
  try {
    await page.goto('/counties', { waitUntil: 'domcontentloaded' });
    await page.getByRole('banner').waitFor({ state: 'visible' });
    // Same immediate role query as the original accessibility smoke case.
    const headings = await page.getByRole('heading', { level: 1 }).all();
    expect(headings).toHaveLength(1);
  } finally {
    await page.evaluate(() => window.__batch12ReleaseStream());
    releaseBootstrap();
  }
  await page.waitForLoadState('load');
  await expect(page.getByRole('heading', { name: 'How is my county doing?', exact: true })).toBeVisible();
});

test('the counties stand on the page once while stream promotion is pending', async ({ page }) => {
  await holdStreamPromotion(page);
  try {
    await page.goto('/counties');
    // Strict text locator, including hidden matches.
    await expect(page.getByText('Only 1 of 47 counties got a clean report', { exact: true })).toBeVisible();
    await expect(page.getByRole('main').locator('ol > li')).toHaveCount(47);
  } finally {
    await page.evaluate(() => window.__batch12ReleaseStream());
  }
});

test('the budget arrives before the scripts do, and its year can be changed once they have', async ({ page }) => {
  const releaseBootstrap = await holdBootstrap(page);
  try {
    await page.goto('/budget', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText(/plans to spend KES 4\.79 trillion this year/)).toBeVisible();
  } finally {
    releaseBootstrap();
  }
  await page.waitForLoadState('load');
  await page.getByRole('combobox', { name: 'Budget year' }).selectOption('2024-25');
  await expect(page.getByText(/The government spent KES 3\.98 trillion in 2024\/25/)).toBeVisible();
});

test('phone audit filters stay readable while bootstrap is pending', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const releaseBootstrap = await holdBootstrap(page);
  const filter = page.getByRole('combobox', { name: 'How serious', exact: true });
  try {
    await page.goto('/audits', { waitUntil: 'domcontentloaded' });
    await expect(filter).toBeVisible();
    await expect(filter).toHaveCSS('opacity', '1');
  } finally {
    releaseBootstrap();
  }
  await expect(filter).toBeEnabled();
});

test('a phone opens Counties on the search, the questions and the answer', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/counties');
  await expect(page.getByRole('combobox', { name: 'Find your county' })).toBeInViewport();
  await expect(page.getByText('Budget spent', { exact: true }).first()).toBeInViewport();
  await expect(page.getByText('Only 1 of 47 counties got a clean report', { exact: true })).toBeInViewport();
});
