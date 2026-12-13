import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 1128, height: 906 } });

// Separate from the original browser inventory. Exercise the browser's history
// restoration, including a forward transition interrupted by another Back.
test('rapid county history returns retain the saved list position', async ({ page }) => {
  await page.goto('/counties?layout=table&p=2');
  await expect(page.getByText(/Showing\s+11[–\-]20\s+of/)).toBeVisible();
  const countyPin = page.getByRole('link', { name: /^Your county\b/ });
  await expect(countyPin).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Table view', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const table = page.getByRole('table', { name: 'County Rankings' });
  const firstCounty = table.locator('tbody tr').first().getByRole('link').first();
  await firstCounty.scrollIntoViewIfNeeded();
  // The nested table and viewport can already show the link near the fold.
  // Set a document position that keeps the link visible for keyboard activation.
  await firstCounty.evaluate(link => {
    const top = window.scrollY + link.getBoundingClientRect().top;
    window.scrollTo({ top: Math.round(top - window.innerHeight / 3), behavior: 'instant' });
  });
  await expect(firstCounty).toBeInViewport({ ratio: 1 });
  const listUrl = page.url();
  const saved = await page.evaluate(() => ({
    y: scrollY,
    height: document.documentElement.scrollHeight,
  }));
  expect(saved.y).toBeGreaterThan(100);
  const expectSavedPosition = async () => {
    let consecutiveMatches = 0;
    await expect.poll(async () => {
      const distance = await page.evaluate((y) => Math.abs(scrollY - y), saved.y);
      consecutiveMatches = distance < 2 ? consecutiveMatches + 1 : 0;
      return consecutiveMatches;
    }, { intervals: [100], timeout: 5000 }).toBeGreaterThanOrEqual(3);
  };
  let releaseComparison!: () => void;
  const comparisonPending = new Promise<void>(resolve => { releaseComparison = resolve; });
  await page.route('**/api/v1/counties/accountability/comparison', async route => {
    await comparisonPending;
    await route.continue();
  }, { times: 1 });
  let detailUrl: string;
  try {
    await firstCounty.press('Enter');
    await expect(page).toHaveURL(/\/counties\/[\w-]+/);
    detailUrl = page.url();
    await page.getByRole('link', { name: /All counties/i }).first().click();
    await expect(page).toHaveURL(listUrl);
    await expectSavedPosition();
    await expect(countyPin).toBeVisible();
    await expect(countyPin).not.toContainText(/Audit record/i);
  } finally {
    releaseComparison();
  }
  await expect(countyPin).toContainText(/Audit record [ABCDF]/);
  await expectSavedPosition();
  const pinnedLayout = await countyPin.evaluate((pin) => ({
    height: document.documentElement.scrollHeight,
    addedHeight: pin.getBoundingClientRect().height + parseFloat(getComputedStyle(pin).marginBlockStart),
  }));
  // The newly remembered county adds one row above the list. It must not
  // move the saved browser offset or accumulate height on repeated returns.
  expect(Math.abs(pinnedLayout.height - saved.height - pinnedLayout.addedHeight)).toBeLessThanOrEqual(1);

  // Document-level smooth scrolling also animates native history restoration.
  // A rapid reverse can save an intermediate offset into the history entry.
  // User-initiated smooth scrolls opt in at their own call sites instead.
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe('auto');
  for (let cycle = 0; cycle < 5; cycle++) {
    await page.goForward();
    // Check the traversal without waiting for detail rendering; the next Back
    // must still be able to interrupt the forward transition.
    expect(page.url()).toBe(detailUrl);
    await page.goBack();
    await expect(page).toHaveURL(listUrl);
    await expect(page.getByText(/Showing\s+11[–\-]20\s+of/)).toBeVisible();
    await expectSavedPosition();
  }
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(pinnedLayout.height);
});
