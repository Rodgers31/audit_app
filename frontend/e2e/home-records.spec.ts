import { expect, test, type Page } from '@playwright/test';
import { source as axeSource } from 'axe-core';
import { homeRecords } from '../test/fixtures/homeRecords';

const EXPLORER = '#county-explorer';
const report = (page: Page) => page.locator(EXPLORER).getByRole('heading', { level: 3 }).first();
const settled = (page: Page) => expect(page.getByText('KES 13.53 trillion')).toBeVisible();

test.beforeEach(async ({ page }) => {
  // What the server sent is stale by now, so the browser reads these answers.
  await page.clock.setFixedTime(new Date(Date.now() + 2 * 60 * 60 * 1000));
  await page.route(/\/api\/v1\/(debt\/records|fiscal\/years|audit-records|budget-records|counties)(\/|\?|$)/, route => {
    const { pathname, search } = new URL(route.request().url());
    return route.fulfill({ json: homeRecords(pathname + search) });
  });
});

test('the main figures are on the page with the document each one comes from', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await settled(page);
  const debt = page.locator('#public-debt');
  await expect(debt).toContainText('30 September 2026, early figure');
  await expect(debt.getByRole('link', { name: /The National Treasury, p\. 1 and 4/ })).toHaveAttribute('href', /treasury\.go\.ke/);
  await expect(debt.getByRole('link', { name: /IMF and World Bank, p\. 132/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Of every 100 shillings, 26 pay interest' })).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText(/unavailable/i);
});

test('a year in the debt history answers a tap and the keyboard, and the table holds every year', async ({ page }) => {
  await page.goto('/');
  const history = page.locator('#debt-by-year');
  await history.getByRole('button', { name: /^2013/ }).click();
  await expect(history).toContainText('Total in 2013');
  await history.getByRole('button', { name: /^2020/ }).focus();
  await expect(history).toContainText('Total in 2020');
  await history.getByText('Debt figures by year').press('Enter');
  await expect(history.getByRole('table').getByRole('row')).toHaveCount(15);
});

test('a keyboard alone stops the map, chooses a county and opens its page', async ({ page }) => {
  await page.goto('/');
  await settled(page);
  const explorer = page.locator(EXPLORER);
  const pause = explorer.getByRole('button', { name: 'Stop moving to the next county' }).last();
  await pause.focus();
  await page.keyboard.press('Enter');
  await expect(explorer.getByRole('button', { name: 'Stop moving to the next county' })).toHaveCount(0);

  const map = explorer.getByRole('button', { name: /^Nairobi\./ });
  await map.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(report(page)).not.toHaveText('Nairobi');
  const county = await report(page).innerText();
  await explorer.getByRole('link', { name: `Explore ${county}` }).press('Enter');
  await expect(page).toHaveURL(/\/counties\/[^/]+$/);
});

test('the address holds the question and the county, so a shared link opens the same one', async ({ page }) => {
  await page.goto('/');
  await settled(page);
  await page.locator(EXPLORER).getByRole('button', { name: /^Owes most/ }).click();
  await expect(page).toHaveURL(/\?map=bills&county=nairobi#county-explorer$/);
  await page.goto('/?map=bills&county=nandi#county-explorer');
  await expect(report(page)).toHaveText('Nandi');
  await expect(page.locator(EXPLORER)).toContainText('Nandi did not report its unpaid bills for 30 June 2026.');
});

for (const width of [320, 390, 768, 1280]) {
  test(`nothing runs off the side at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 840 });
    await page.goto('/');
    await settled(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`has no detected accessibility faults in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 840 });
    await page.goto('/');
    await settled(page);
    await page.addScriptTag({ content: axeSource });
    const faults = await page.evaluate(async () => {
      const axe = (window as Window & { axe?: typeof import('axe-core') }).axe!;
      const result = await axe.run(document.querySelector('main') ?? document.body, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
      return result.violations.map(({ id, nodes }) => ({ id, targets: nodes.slice(0, 5).map(node => `${node.target} ${node.failureSummary}`) }));
    });
    expect(faults).toEqual([]);
  });
}
