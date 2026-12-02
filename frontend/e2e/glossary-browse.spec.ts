import { expect, test } from '@playwright/test';
import { source as axeSource } from 'axe-core';

const route = '/learn/glossary';
const pending = 'Pending bills';
const source = 'https://bomet.go.ke/wp-content/uploads/2026/03/CGBIRR.pdf';

test('keeps one exact definition across mobile, tablet and the 40/60 desktop split', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 840 });
  await page.goto(`${route}#term-pending-bills`);
  const list = page.getByRole('list', { name: 'Glossary terms', exact: true });
  const pane = page.getByRole('region', { name: 'Term definition', exact: true });
  const entry = list.getByRole('button', { name: pending, exact: true });
  const citation = page.getByRole('link', { name: /Controller of Budget · County Budget Implementation Review Report/ });
  for (const width of [360, 390, 768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 840 });
    const split = width >= 1024;
    await expect(entry).toHaveAttribute(split ? 'aria-pressed' : 'aria-expanded', 'true');
    await expect(citation).toHaveAttribute('href', source);
    const definition = page.getByText(/^Pending bills are reported separately from borrowing/);
    const target = split ? pane : page.locator('#term-detail-pending-bills');
    await expect(target.getByText(/^Pending bills are reported separately from borrowing/)).toBeVisible();
    await expect(definition).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const listBounds = (await list.boundingBox())!;
    for (const filter of [
      page.getByRole('searchbox', { name: 'Search glossary' }),
      page.getByRole('group', { name: 'Filter by first letter' }),
      page.getByRole('combobox', { name: 'Category' }),
    ]) {
      const bounds = (await filter.boundingBox())!;
      expect(bounds.y + bounds.height).toBeLessThan(listBounds.y);
    }
    if (split) {
      const paneBounds = (await pane.boundingBox())!;
      expect(paneBounds.x).toBeGreaterThan(listBounds.x + listBounds.width);
      expect(listBounds.width / (listBounds.width + paneBounds.width)).toBeCloseTo(0.4, 2);
    } else {
      await expect(pane).toHaveCount(0);
    }
  }
  await expect(page).toHaveURL(/#term-pending-bills$/);
});

test('desktop keyboard selection, related terms and browser history keep one shareable term', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(route);
  const pane = page.getByRole('region', { name: 'Term definition', exact: true });
  const search = page.getByRole('searchbox', { name: 'Search glossary' });
  await expect(pane).toHaveText('Select a term to read its definition.');
  await search.fill('supplier arrears');
  const entry = page.getByRole('button', { name: pending, exact: true });
  await entry.press('Enter');
  await expect(pane.getByRole('heading', { name: pending, exact: true })).toBeFocused();
  await expect(entry).toHaveAttribute('aria-pressed', 'true');
  await expect(search).toHaveValue('supplier arrears');
  await expect(page).toHaveURL(/\/learn\/glossary#term-pending-bills$/);
  await expect(pane.getByRole('link', { name: 'Debt', exact: true })).toHaveAttribute('href', '/debt');
  await pane.getByRole('link', { name: 'Government Expenditure', exact: true }).press('Enter');
  const expenditure = page.getByRole('button', { name: 'Government Expenditure', exact: true });
  await expect(page).toHaveURL(/#term-expenditure$/);
  await expect(pane.getByRole('heading', { name: 'Government Expenditure', exact: true })).toBeFocused();
  await expect(expenditure).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(expenditure).toBeFocused();
  await page.goBack();
  await expect(pane.getByRole('heading', { name: pending, exact: true })).toBeFocused();
  await page.reload();
  await expect(pane.getByRole('heading', { name: pending, exact: true })).toBeFocused();
  await page.getByRole('combobox', { name: 'Category' }).selectOption('accountability');
  await expect(entry).toHaveCount(0);
  await expect(pane).toHaveText('Select a term to read its definition.');
  await page.getByRole('button', { name: 'Qualified opinion', exact: true }).press('Space');
  await expect(pane.getByRole('heading', { name: 'Qualified opinion', exact: true })).toBeFocused();
  await expect(pane.getByRole('link', { name: /Constitutional context.*Article 229/ })).toHaveAttribute('href', '/learn?article=229');
  await expect(pane.getByRole('link', { name: /Office of the Auditor-General/ })).toHaveAttribute('href', /^https:\/\/libraryir\.parliament\.go\.ke\//);
});

test('the desktop definition keeps the supplied figure basis and drops its link if unavailable', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 840 });
  let available = true;
  const citation = 'https://www.treasury.go.ke/synthetic-source.pdf';
  await page.route('**/api/v1/learn/civic-figures', route => route.fulfill({ json: {
    status: 'success', data_source: 'fixture',
    figures: { equitable_share: {
      available, value: 405e9, unit: 'kes', period: 'FY2025/26', data_quality: 'projected',
      citation: { url: citation },
    } },
  } }));
  await page.goto(`${route}#term-equitable-share`);
  const definition = page.getByRole('region', { name: 'Term definition' });
  await expect(definition.getByText('FY2025/26 projection: about KES 405 billion.')).toBeVisible();
  await expect(definition.getByRole('link', { name: 'Open source' })).toHaveAttribute('href', citation);
  available = false;
  const response = page.waitForResponse('**/api/v1/learn/civic-figures');
  await page.reload();
  await response;
  await expect(definition.getByText(/For FY2024\/25, counties were allocated around KES 400B/)).toBeVisible();
  await expect(definition.getByText(/FY2025\/26 projection/)).toHaveCount(0);
  await expect(definition.getByRole('link', { name: 'Open source' })).toHaveCount(0);
});

test.describe('Glossary phone disclosure', () => {
  test.use({ viewport: { width: 390, height: 840 }, hasTouch: true });

  test('opens and closes in the selected row and keeps its native permalink', async ({ page }) => {
    await page.goto(route);
    const entry = page.getByRole('button', { name: pending, exact: true });
    const detail = page.locator('#term-detail-pending-bills');
    await expect(entry).toHaveAttribute('aria-expanded', 'false');
    await entry.tap();
    await expect(detail).toBeVisible();
    await expect(page).toHaveURL(/#term-pending-bills$/);
    await entry.tap();
    await expect(detail).toBeHidden();
    await expect(entry).toHaveAttribute('aria-expanded', 'false');
    await expect(page).toHaveURL(/\/learn\/glossary$/);
    await page.goBack();
    await expect(detail).toBeVisible();
    await expect(entry).toBeFocused();
  });
});

for (const width of [360, 1440]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`glossary content with a selected definition passes axe at ${width}px in ${colorScheme} mode`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 840 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto(`${route}#term-audit-qualified`);
      await expect(page.getByRole('link', { name: /Office of the Auditor-General/ })).toBeVisible();
      await expect.poll(() => page.locator('html').evaluate(root => root.classList.contains('dark'))).toBe(colorScheme === 'dark');
      await page.evaluate(() => document.fonts.ready);
      await page.addScriptTag({ content: axeSource });
      const audit = await page.locator('[data-glossary-index]').evaluate(async root => {
        const { axe } = window as Window & { axe?: typeof import('axe-core') };
        if (!axe) throw new Error('axe-core did not load');
        const result = await axe.run(root, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
        const findings = (rules: typeof result.violations) =>
          rules.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) }));
        return { violations: findings(result.violations), incomplete: findings(result.incomplete) };
      });
      await testInfo.attach('glossary axe', { body: JSON.stringify(audit), contentType: 'application/json' });
      expect(audit.violations).toEqual([]);
    });
  }
}
