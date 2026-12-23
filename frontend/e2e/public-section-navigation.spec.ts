import { expect, test } from '@playwright/test';

const overview = 'On this page';
const pages = [
  {
    name: 'Follow the money',
    path: '/transparency',
    ids: ['transparency-flow', 'county-spending-heading', 'transparency-sources', 'transparency-actions'],
    destination: 'county-spending-heading',
  },
  {
    name: 'Audits',
    path: '/audits',
    ids: ['audit-collection-heading', 'audit-breakdown', 'audit-years-heading', 'audit-recurring-heading', 'audit-findings-heading'],
    destination: 'audit-findings-heading',
  },
];

for (const target of pages) {
  test(`${target.name} has the complete section list, a working phone sheet and a desktop rail`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 820 });
    await page.goto(target.path);
    const navigation = page.getByRole('navigation', { name: overview, exact: true }).first();
    const links = navigation.getByRole('link');
    await expect.poll(() => links.evaluateAll(nodes => nodes.map(node => node.getAttribute('href'))))
      .toEqual(target.ids.map(id => `#${id}`));
    expect(await links.evaluateAll(nodes => nodes.every(node => {
      const rect = node.getBoundingClientRect();
      const id = node.getAttribute('href')?.slice(1);
      const destination = id && document.getElementById(id);
      return rect.width > 0 && rect.height >= 44 && rect.left >= 0 && rect.right <= window.innerWidth &&
        !!destination && destination.getBoundingClientRect().height > 0;
    }))).toBe(true);

    await page.evaluate(() => {
      const nav = document.querySelector('.redesign-section-layout > nav');
      window.scrollTo(0, window.scrollY + (nav?.getBoundingClientRect().bottom ?? 0) + 160);
    });
    await page.getByRole('button', { name: 'Sections', exact: true }).press('Enter');
    const sheet = page.getByRole('dialog', { name: overview, exact: true });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('link')).toHaveCount(target.ids.length);
    await expect(sheet.locator('a[aria-current=location]')).toHaveCount(1);

    await sheet.locator(`a[href="#${target.destination}"]`).press('Enter');
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`#${target.destination}$`));
    await expect(page.locator(`#${target.destination}`)).toBeInViewport();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);

    for (const width of [390, 768]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(navigation).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }

    for (const width of [1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(navigation).toBeVisible();
      await expect(page.getByRole('button', { name: 'Sections', exact: true })).toBeHidden();
      const rail = (await navigation.boundingBox())!;
      const content = (await page.locator('.page-shell-content').first().boundingBox())!;
      expect(rail.x + rail.width).toBeLessThan(content.x);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
  });
}

test('Follow the money avoids a missing flow anchor and the scoped Audits URL keeps its fragment', async ({ page }) => {
  await page.clock.setFixedTime(Date.now() + 2 * 60 * 60 * 1000);
  await page.route('**/api/v1/counties/fiscal-years', route => route.fulfill({ json: { default: null, years: [] } }));
  await page.goto('/transparency#county-spending-heading');
  await expect(page.locator('#county-spending-heading')).toBeVisible();
  await expect(page).toHaveURL(/#county-spending-heading$/);
  const navigation = page.getByRole('navigation', { name: overview, exact: true }).first();
  await expect(navigation.locator('a[href="#transparency-flow"]')).toHaveCount(0);
  await expect(navigation.locator('a[href="#county-spending-heading"]')).toBeVisible();

  await page.goto('/audits/county/1#audit-findings-heading');
  await expect(page.locator('#audit-findings-heading')).toBeVisible();
  await expect(page).toHaveURL(/#audit-findings-heading$/);
  await expect(page.getByRole('navigation', { name: overview, exact: true })).toHaveCount(0);
});
