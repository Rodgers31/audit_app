import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 1128, height: 906 } });

// Separate from the original browser inventory. Exercise the browser's history
// restoration, including a forward transition interrupted by another Back.
test('rapid county history returns retain the saved place on the page', async ({ page }) => {
  await page.goto('/counties?question=bills');
  const seeAll = page.getByRole('link', { name: /^See all .*findings in Nairobi$/ });
  await expect(seeAll).toBeVisible();
  await seeAll.evaluate(link => {
    const top = window.scrollY + link.getBoundingClientRect().top;
    window.scrollTo({ top: Math.round(top - window.innerHeight / 3), behavior: 'instant' });
  });
  await expect(seeAll).toBeInViewport({ ratio: 1 });
  const listUrl = page.url();
  const saved = await page.evaluate(() => ({ y: scrollY, height: document.documentElement.scrollHeight }));
  expect(saved.y).toBeGreaterThan(100);
  const expectSavedPosition = async () => {
    let consecutiveMatches = 0;
    await expect.poll(async () => {
      const distance = await page.evaluate((y) => Math.abs(scrollY - y), saved.y);
      consecutiveMatches = distance < 2 ? consecutiveMatches + 1 : 0;
      return consecutiveMatches;
    }, { intervals: [100], timeout: 5000 }).toBeGreaterThanOrEqual(3);
  };
  await seeAll.press('Enter');
  await expect(page).toHaveURL(/\/counties\/nairobi\?tab=auditor/);
  const detailUrl = page.url();
  await page.goBack();
  await expect(page).toHaveURL(listUrl);
  await expectSavedPosition();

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
    await expect(seeAll).toBeVisible();
    await expectSavedPosition();
  }
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(saved.height);
});

// Going Back before the county has loaded leaves its loading page in the history.
// Coming Forward to it has to load the county without forgetting the list.
test('a county left before it loaded opens on Forward and still leads back to the saved place', async ({ page }) => {
  await page.route('**/*_rsc=*', async route => {
    await new Promise(done => setTimeout(done, 200));
    await route.continue().catch(() => {});
  });
  await page.goto('/counties?question=bills');
  const seeAll = page.getByRole('link', { name: /^See all .*findings in Nairobi$/ });
  await expect(seeAll).toBeVisible();
  await seeAll.evaluate(link => window.scrollTo({
    top: Math.round(window.scrollY + link.getBoundingClientRect().top - window.innerHeight / 3), behavior: 'instant',
  }));
  const saved = await page.evaluate(() => scrollY);
  expect(saved).toBeGreaterThan(1000);
  for (let visit = 0; visit < 3; visit++) {
    if (visit) await page.goForward();
    else await seeAll.press('Enter');
    await expect(page).toHaveURL(/\/counties\/nairobi\?tab=auditor/);
    if (visit) await expect(page.getByRole('heading', { name: /^Nairobi had the most spending/ })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/question=bills/);
    await expect.poll(() => page.evaluate(y => Math.abs(scrollY - y), saved), { timeout: 3000 }).toBeLessThan(2);
  }
});
