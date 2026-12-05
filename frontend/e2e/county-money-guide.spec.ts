import { expect, test, type Page } from '@playwright/test';

const path = '/learn/county-money-guide';
const title = 'How your county gets its money';
const civicFigure = {
  available: true,
  value: 313_000_000_000,
  unit: 'kes',
  period: 'FY 2026/27',
  source: 'National Treasury fiscal framework',
  data_quality: 'official',
  citation: {
    column: 'Approved', url: 'https://www.treasury.go.ke/fixture.pdf', publisher: 'National Treasury',
    edition: 'Fixture budget report', page: 'Annex Table 2a, PDF p.17',
  },
};
const revenue = {
  fiscal_year: 'FY 2025/26',
  source: 'Controller of Budget · Fixture county revenue report',
  total_revenue_basis: 'cash_receipts_including_opening_balance',
  total_revenue_absent_reason: null,
  equitable_share: 14_120_000_000,
  equitable_share_target: 15_000_000_000,
  additional_allocations: 0,
  local_revenue: 6_000_000_000,
  streams: [
    { stream: 'Own Source Revenue', actual: 4_100_000_000 },
    { stream: 'Facility Improvement Financing', actual: 1_900_000_000 },
  ],
  sources: [{ measure: 'cash_receipts', url: 'https://cob.go.ke/fixture.pdf', page_ref: 'PDF pp. 23, 24' }],
};

function card(page: Page) {
  return page.locator('article[aria-labelledby="county-money-guide-step-heading"]');
}

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/learn/civic-figures', route => route.fulfill({
    json: { figures: { equitable_share: civicFigure } },
  }));
  await page.route('**/api/v1/counties/nairobi/comprehensive', route => route.fulfill({
    json: { id: 'nairobi', name: 'Nairobi', revenue },
  }));
});

test('step links open a specific lesson and move keyboard focus', async ({ page }) => {
  await page.goto('/learn');
  await page.getByRole('link', { name: title }).click();
  await expect(page).toHaveTitle(`${title} | AuditGava`);
  await expect(card(page).getByText('Step 1 of 4')).toBeVisible();
  await expect(card(page).getByRole('link', { name: 'Previous' })).toHaveCount(0);
  await expect(card(page).getByRole('link', { name: 'Read Article 218' })).toHaveAttribute('href', '/learn?article=218');

  await card(page).getByRole('link', { name: 'Next' }).press('Enter');
  await expect(page).toHaveURL(`${path}?step=county-allocation`);
  const heading = card(page).getByRole('heading', { name: 'How counties split the equitable share' });
  await expect(heading).toBeFocused();

  await card(page).getByRole('link', { name: 'Next' }).press('Enter');
  await expect(page).toHaveURL(`${path}?step=additional`);
  await page.goBack();
  await expect(heading).toBeFocused();
  await page.reload();
  await expect(card(page).getByText('Step 2 of 4')).toBeVisible();
  await expect(heading).toBeFocused();
});

test('shows the amount, basis and citation from each matching report', async ({ page }) => {
  const steps = [
    ['national-share', 'KES 313 billion', 'FY 2026/27 · Treasury Budget Summary, approved column', 'https://www.treasury.go.ke/fixture.pdf#page=17'],
    ['county-allocation', 'KES 14.12 billion', 'FY 2025/26 · Reported receipts', 'https://cob.go.ke/fixture.pdf#page=23'],
    ['additional', 'KES 0', 'FY 2025/26 · Reported receipts', 'https://cob.go.ke/fixture.pdf#page=23'],
    ['own-revenue', 'KES 4.1 billion', 'FY 2025/26 · Reported receipts', 'https://cob.go.ke/fixture.pdf#page=23'],
  ] as const;

  for (const [step, value, period, source] of steps) {
    await page.goto(`${path}?step=${step}`);
    await expect(card(page).locator('dd')).toHaveText([value]);
    await expect(card(page).getByText(period)).toBeVisible();
    await expect(card(page).locator('a[href^="https://"]')).toHaveAttribute('href', source);
  }
  await expect(card(page).getByRole('link', { name: 'Next' })).toHaveCount(0);
  await card(page).getByRole('link', { name: 'Back to Learn' }).click();
  await expect(page).toHaveURL('/learn#guided-paths');
});

test('withholds amounts when approval basis or county report evidence is missing', async ({ page }) => {
  await page.route('**/api/v1/learn/civic-figures', route => route.fulfill({
    json: { figures: { equitable_share: { ...civicFigure, citation: { ...civicFigure.citation, column: 'Projection' } } } },
  }));
  await page.route('**/api/v1/counties/nairobi/comprehensive', route => route.fulfill({
    json: { id: 'nairobi', name: 'Nairobi', revenue: { ...revenue, sources: [] } },
  }));

  for (const step of ['national-share', 'county-allocation']) {
    await page.goto(`${path}?step=${step}`);
    await expect(card(page).getByRole('status')).toHaveText('A figure with a report citation is unavailable for this step.');
    await expect(card(page).locator('dd')).toHaveCount(0);
    await expect(card(page).getByRole('link', { name: 'Next' })).toBeVisible();
  }
});

test('shows an older approved framework figure with its original fiscal year and legacy Treasury citation', async ({ page }) => {
  await page.route('**/api/v1/learn/civic-figures', route => route.fulfill({
    json: { figures: { equitable_share: {
      ...civicFigure, period: '2025/26',
      citation: {
        column: 'Approved', url: 'https://treasury.go.ke/synthetic-test-fixture.pdf',
        page: 'Annex Table 2a, PDF p.63', title: 'SYNTHETIC TEST EVIDENCE',
      },
    } } },
  }));
  await page.goto(path);
  await expect(card(page).getByText('2025/26 · Treasury Budget Summary, approved column')).toBeVisible();
  await expect(card(page).locator('dd')).toHaveText('KES 313 billion');
  await expect(card(page).locator('a[href^="https://"]')).toHaveAttribute('href', 'https://treasury.go.ke/synthetic-test-fixture.pdf#page=63');
});

test('shows an explicitly available zero with its approved Treasury citation', async ({ page }) => {
  await page.route('**/api/v1/learn/civic-figures', route => route.fulfill({
    json: { figures: { equitable_share: { ...civicFigure, value: 0 } } },
  }));
  await page.goto(path);
  await expect(card(page).locator('dd')).toHaveText('KES 0');
  await expect(card(page).locator('a[href^="https://"]')).toHaveAttribute('href', 'https://www.treasury.go.ke/fixture.pdf#page=17');
});

test('withholds unavailable figures and contradictory sources from the Treasury example', async ({ page }) => {
  const unqualified = [
    { available: false, value: 0 },
    { source: 'Division of Revenue Bill' },
    { source: 'Controller of Budget' },
    { citation: { ...civicFigure.citation, publisher: 'Controller of Budget' } },
    { citation: { ...civicFigure.citation, publisher: undefined, url: 'https://www.cob.go.ke/fixture.pdf' } },
    { citation: { ...civicFigure.citation, url: 'https://cob.go.ke/fixture.pdf' } },
  ];
  for (const override of unqualified) {
    await page.route('**/api/v1/learn/civic-figures', route => route.fulfill({
      json: { figures: { equitable_share: { ...civicFigure, ...override } } },
    }));
    await page.goto(path);
    await expect(card(page).getByRole('status')).toHaveText('A figure with a report citation is unavailable for this step.');
    await expect(card(page).locator('dd')).toHaveCount(0);
  }
});
