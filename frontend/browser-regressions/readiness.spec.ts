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
  await expect(page.getByRole('heading', { name: 'County Explorer', exact: true })).toBeVisible();
});

test('county row summary stays unique while stream promotion is pending', async ({ page }) => {
  await holdStreamPromotion(page);
  try {
    await page.goto('/counties');
    // Keep the original strict text locator, including hidden matches.
    await expect(page.getByText('Showing 1–10 of 47 Counties', { exact: true })).toBeVisible();
    await expect(page.locator('table tbody tr')).toHaveCount(10);
  } finally {
    await page.evaluate(() => window.__batch12ReleaseStream());
  }
});

test('fiscal selector waits for hydration before accepting a year change', async ({ page }) => {
  const releaseBootstrap = await holdBootstrap(page);
  try {
    await page.goto('/budget', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'KES 180B approved for FY 2025/26' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'FY2024/25', exact: true })).toBeDisabled();
  } finally {
    releaseBootstrap();
  }
  await page.waitForLoadState('load');
  await page.getByRole('button', { name: 'FY2024/25', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'KES 150B approved for FY 2024/25' })).toBeVisible();
});

test('phone audit filters stay readable while bootstrap is pending', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const releaseBootstrap = await holdBootstrap(page);
  const filter = page.getByRole('button', { name: 'Severity', exact: true });
  try {
    await page.goto('/audits', { waitUntil: 'domcontentloaded' });
    await expect(filter).toBeVisible();
    await expect(filter).toBeDisabled();
    await expect(filter).toHaveCSS('opacity', '1');
  } finally {
    releaseBootstrap();
  }
  await expect(filter).toBeEnabled();
});

test('county loading placeholders keep the desktop rail free of scroll containers', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 820 });
  await holdStreamPromotion(page);
  try {
    await page.goto('/counties/047?fy=2021%2F22', { waitUntil: 'commit' });
    const heading = page.getByRole('heading', { name: 'County Details', exact: true });
    await expect(heading).toBeVisible();
    const header = heading.locator('xpath=ancestor::header');
    await expect(header).toHaveCSS('overflow-y', 'clip', { timeout: 2000 });
    await expect(header.locator('..')).toHaveCSS('overflow-y', 'clip');
  } finally {
    await page.evaluate(() => window.__batch12ReleaseStream());
  }
  const heading = page.getByRole('heading', { name: 'Mombasa County', exact: true });
  await expect(heading).toBeVisible();
  await expect(heading.locator('xpath=ancestor::header')).toHaveCSS('overflow-y', 'auto');
});

test('county rankings and budget figures lead the optional explanation on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/counties');
  const rankings = page.getByRole('list', { name: 'County Rankings' });
  const firstCounty = rankings.getByRole('listitem').first();
  await expect(firstCounty.getByRole('link')).toBeVisible();
  expect((await firstCounty.boundingBox())!.y).toBeLessThan(800);
  await expect(firstCounty).toBeInViewport();
  const explorerTrigger = page.getByRole('button', { name: 'What counts as county debt?' });
  expect((await firstCounty.boundingBox())!.y).toBeLessThan((await explorerTrigger.boundingBox())!.y);
  const wording = /Pending bills are each county['’]s trade payables/;
  await expect(page.getByText(wording)).not.toBeVisible();

  await page.goto('/counties/001?tab=budget');
  const budget = page.getByRole('tabpanel', { name: 'Budget', exact: true });
  const allocated = budget.getByText('Total Allocated', { exact: true });
  const figure = budget.getByText('KES 10.00B', { exact: true });
  const trigger = budget.getByRole('button', { name: 'What counts as county debt?' });
  await expect(allocated).toBeVisible();
  await expect(figure).toBeVisible();
  await expect(trigger).toBeVisible();
  expect((await figure.boundingBox())!.y).toBeLessThan((await trigger.boundingBox())!.y);
  await expect(page.getByText(wording)).not.toBeVisible();

  await trigger.click();
  const sheet = page.getByRole('dialog', { name: 'What counts as county debt?' });
  await expect(sheet.getByText(wording)).toBeVisible();
  await expect(sheet.getByText(/Pending bills are separate/)).toBeVisible();
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(sheet).not.toBeVisible();
  await expect(trigger).toBeFocused();
});
