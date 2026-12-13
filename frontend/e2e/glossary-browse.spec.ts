import { expect, test } from '@playwright/test';
import { source as axeSource } from 'axe-core';

const route = '/learn/glossary';
const pending = 'Pending bills';
const source = 'https://bomet.go.ke/wp-content/uploads/2026/03/CGBIRR.pdf';
const article203Source = 'https://klrc.go.ke/index.php/constitution-of-kenya/146-chapter-twelve-public-finance/147-part-1-principles-and-framework-of-public-finance/372-203-equitable-share-and-other-financial-laws';
const article218Source = 'https://klrc.go.ke/index.php/constitution-of-kenya/146-chapter-twelve-public-finance/150-part-4-revenue-allocation/387-218-annual-division-and-allocation-of-revenue-bills';
const civicFigures = '**/api/v1/learn/civic-figures';
const projectedGdp = {
  available: true,
  value: 16_224_478_000_000,
  unit: 'kes',
  period: '2024',
  data_quality: 'projected',
  citation: { url: 'https://www.treasury.go.ke/synthetic-gdp.pdf' },
};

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

test('the desktop GDP definition keeps the projected basis and falls back to a dated example', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 840 });
  let available = true;
  await page.route(civicFigures, route => route.fulfill({ json: {
    status: 'success', data_source: 'fixture',
    figures: { nominal_gdp: { ...projectedGdp, available } },
  } }));
  await page.goto(`${route}#term-gdp`);
  const definition = page.getByRole('region', { name: 'Term definition' });
  await expect(definition.getByText('2024 projection: about KES 16.22 trillion.')).toBeVisible();
  await expect(definition.getByRole('link', { name: 'Open source' })).toHaveAttribute('href', projectedGdp.citation.url);
  available = false;
  const response = page.waitForResponse(civicFigures);
  await page.reload();
  await response;
  await expect(definition.getByText(/Kenya's nominal GDP was approximately KES 15\.0 trillion in 2023/)).toBeVisible();
  await expect(definition.getByText(/2024 projection/)).toHaveCount(0);
  await expect(definition.getByRole('link', { name: 'Open source' })).toHaveCount(0);
});

test('the desktop equitable share definition shows the approved Treasury reading and its exact page when available', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 840 });
  let available = true;
  const url = 'https://www.treasury.go.ke/synthetic-budget-summary.pdf';
  await page.route(civicFigures, route => route.fulfill({ json: {
    status: 'success', data_source: 'fixture',
    figures: {
      nominal_gdp: projectedGdp,
      equitable_share: {
        available, value: available ? 420e9 : null, unit: 'kes', period: 'FY 2026/27',
        source: 'National Treasury fiscal framework', data_quality: 'official',
        citation: { url, page: 'Annex Table 2a, PDF p.63', title: 'Budget Summary', publisher: 'The National Treasury', column: 'Approved' },
      },
    },
  } }));
  await page.goto(`${route}#term-equitable-share`);
  const definition = page.getByRole('region', { name: 'Term definition' });
  const amount = definition.getByText('The approved column in Treasury’s Budget Summary shows an equitable share of about KES 420 billion for FY 2026/27.');
  await expect(amount).toBeVisible();
  await expect(definition.getByRole('link', { name: 'Open source' })).toHaveAttribute('href', `${url}#page=63`);

  available = false;
  await page.reload();
  await page.getByRole('button', { name: /^Gross Domestic Product/ }).click();
  await expect(definition.getByText('2024 projection: about KES 16.22 trillion.')).toBeVisible();
  await page.getByRole('button', { name: 'Equitable Share', exact: true }).click();
  await expect(definition.getByText('The Treasury fiscal framework figure is unavailable.')).toBeVisible();
  await expect(amount).toHaveCount(0);
  await expect(definition.getByRole('link', { name: 'Open source' })).toHaveCount(0);
  await expect(definition.getByRole('link', { name: /Article 203\(2\)–\(3\)/ })).toHaveAttribute('href', article203Source);
  await expect(definition.getByRole('link', { name: /Article 218\(1\)/ })).toHaveAttribute('href', article218Source);
  await expect(definition.getByRole('link', { name: /Article 202/ })).toHaveAttribute('href', '/learn?article=202');
});

test('the Constitution reader shares both official sources for equitable share', async ({ page }) => {
  await page.goto('/learn?article=203');
  const reader = page.getByRole('region', { name: 'Constitution of Kenya reader' });
  await reader.getByRole('radio', { name: 'Official text' }).press('Space');
  await reader.getByRole('button', { name: 'equitable share', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Equitable Share' });
  await expect(sheet.getByRole('link', { name: /Article 203\(2\)–\(3\)/ })).toHaveAttribute('href', article203Source);
  await expect(sheet.getByRole('link', { name: /Article 218\(1\)/ })).toHaveAttribute('href', article218Source);
  await expect(sheet.getByRole('link', { name: 'Open the glossary' })).toHaveAttribute('href', '/learn/glossary#term-equitable-share');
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
