import { expect, test } from '@playwright/test';
import { registerApiMocks } from './utils/mockApi';

const sectionIds = ['debt-lenders', 'debt-maturity', 'debt-revenue', 'debt-cost', 'pending-bills', 'loan-register'];
const hrefs = sectionIds.map(id => `#${id}`);

function sectionLink(id: string) {
  return `a[href="#${id}"]`;
}

test.beforeEach(async ({ page }) => { await registerApiMocks(page); });

test('lists all six Debt sections and highlights the current section in the desktop rail', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 840 });
  await page.goto('/debt');
  const rail = page.getByRole('navigation', { name: 'On this page' });
  const links = rail.getByRole('link');
  await expect(links).toHaveCount(6);
  expect(await links.evaluateAll(nodes => nodes.map(node => node.getAttribute('href')))).toEqual(hrefs);
  await expect(links).toHaveText([
    /Who we owe/, /When it’s due/, /Per KES 100/, /Cost over time/, /Unpaid bills/, /Loan register/,
  ]);
  for (const id of sectionIds) await expect(page.locator(`#${id}`)).toHaveCount(1);
  const costLink = rail.locator(sectionLink('debt-cost'));
  await costLink.click();
  await expect(page).toHaveURL(/#debt-cost$/);
  await expect(costLink).toHaveAttribute('aria-current', 'location');
  await expect(page.locator('#debt-cost')).toBeInViewport();
  const [railBox, sectionBox] = await Promise.all([rail.boundingBox(), page.locator('#debt-cost').boundingBox()]);
  expect(railBox!.x + railBox!.width).toBeLessThan(sectionBox!.x);
  expect(await rail.evaluate(node => getComputedStyle(node).position)).toBe('sticky');
  await expect(page.getByRole('navigation', { name: 'Sections', exact: true })).toHaveCount(0);
});

test('omits unreachable fiscal sections and keeps the available debt-to-GDP context in the rail', async ({ page }) => {
  await page.route('**/api/v1/fiscal/summary', route => route.fulfill({ json: { status: 'no_data', history: [] } }));
  await page.goto('/debt');
  const rail = page.getByRole('navigation', { name: 'On this page' });
  await expect(rail.locator(sectionLink('debt-to-gdp'))).toHaveText('Debt-to-GDP');
  await expect(rail.locator(sectionLink('debt-revenue'))).toHaveCount(0);
  await expect(rail.locator(sectionLink('debt-cost'))).toHaveCount(0);
  await expect(rail.locator(sectionLink('pending-bills'))).toBeVisible();
  expect(await rail.getByRole('link').evaluateAll(nodes => nodes.every(node => {
    const id = node.getAttribute('href')?.slice(1);
    return id && document.getElementById(id);
  }))).toBe(true);
});

test('restores direct section links after their data mounts', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 820 });
  for (const id of ['debt-cost', 'pending-bills']) {
    // Start each navigation before any fragment target exists in the DOM.
    await page.goto(`/debt?destination=${id}#${id}`);
    const target = page.locator(`#${id}`);
    await expect(target).toBeInViewport();
    const sticky = page.getByRole('navigation', { name: 'Sections', exact: true });
    await expect(sticky).toBeVisible();
    const bar = (await sticky.boundingBox())!;
    expect((await target.boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  }
});

test('keeps the loan-register fragment and rail usable during the overview outage', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 820 });
  await page.route('**/api/v1/debt/national', route => route.fulfill({ status: 503, json: { status: 'unavailable' } }));
  await page.goto('/debt#loan-register');
  await expect(page.getByText('Some debt records or historical figures are temporarily unavailable.')).toBeVisible();
  await expect(page.getByTestId('national-debt-outstanding')).toHaveText('KES 13.10T');
  const links = page.getByRole('navigation', { name: 'On this page' }).getByRole('link');
  await expect(links.last()).toHaveAttribute('href', '#loan-register');
  await expect(page.getByRole('heading', { name: 'The full loan register' })).toBeInViewport();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 820 }, hasTouch: true, reducedMotion: 'reduce' });

  test('wraps every link and opens the sticky sheet from the keyboard', async ({ page }) => {
    await page.goto('/debt');
    const overview = page.getByRole('navigation', { name: 'On this page' });
    const links = overview.getByRole('link');
    await expect(links).toHaveCount(6);
    for (const width of [320, 360, 390, 899, 900, 1024]) {
      await page.setViewportSize({ width, height: 820 });
      await expect.poll(() => links.evaluateAll((anchors, expectedWidth) => {
        const [first, second] = anchors.slice(0, 2).map(anchor => anchor.getBoundingClientRect());
        if (!first || !second) return null;
        return {
          width: document.documentElement.scrollWidth,
          usableTargets: first.height >= 44 && second.height >= 44,
          correctColumns: expectedWidth < 900 ? first.right < second.left : first.left === second.left,
        };
      }, width)).toEqual({ width, usableTargets: true, correctColumns: true });
    }
    await page.setViewportSize({ width: 360, height: 820 });
    await overview.locator(sectionLink('debt-maturity')).press('Enter');
    await expect(page).toHaveURL(/#debt-maturity$/);
    const sticky = page.getByRole('navigation', { name: 'Sections', exact: true });
    await expect(sticky).toContainText('2 of 6');
    await expect(sticky).toContainText('When it’s due');
    const opener = sticky.getByRole('button', { name: 'Sections' });
    await opener.press('Enter');
    const sheet = page.getByRole('dialog', { name: 'On this page' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('link')).toHaveCount(6);
    await expect(sheet.locator(sectionLink('debt-maturity'))).toHaveAttribute('aria-current', 'location');
    await page.keyboard.press('Escape');
    await expect(opener).toBeFocused();
    await opener.press('Enter');
    await sheet.locator(sectionLink('pending-bills')).press('Enter');
    await expect(sheet).not.toBeVisible();
    await expect(page).toHaveURL(/#pending-bills$/);
    const pending = page.locator('#pending-bills');
    await expect(pending).toBeFocused();
    await expect(sticky).toContainText('5 of 6');
    const bar = (await sticky.boundingBox())!;
    expect((await pending.boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height);
    await sticky.getByRole('link', { name: 'Next section' }).press('Enter');
    await expect(page).toHaveURL(/#loan-register$/);
    await expect(page.locator('#loan-register-heading')).toBeInViewport();
  });
});
