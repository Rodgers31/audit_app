/**
 * Unaccounted Funds (/accountability/unaccounted-funds, formerly /missing-funds)
 *
 * Lists findings the Auditor-General's report itself heads "Unaccounted …" or
 * "Loss of Funds", each linked to its page (issues #233 and #939).
 * Synthetic responses exercise legacy, unavailable and reviewed states.
 */
import { expect, test } from '@playwright/test';
import { pageShell, waitForAppReady } from './utils/selectors';

const PATH = '/accountability/unaccounted-funds';

async function findings(page: import('@playwright/test').Page, populated: boolean) {
  const cases = populated ? [{ finding_id: 901, entity: 'Synthetic County Assembly', entity_type: 'county',
    county_name: 'Synthetic County', county_slug: 'synthetic-county',
    title: 'Unaccounted test assets', excerpt: 'Explicit synthetic browser finding.',
    heading: 'Basis for Qualified Opinion', fiscal_year: 'FY2025/26', page_ref: 'p.2',
    source: { document_id: 901, title: 'SYNTHETIC-OFFICE-OF-THE-AUDITOR-GENERAL-REPORT.pdf',
      publisher: 'Office of the Auditor-General', url: 'https://example.invalid/report.pdf',
      page_url: 'https://example.invalid/report.pdf#page=2' } }] : [];
  await page.route('**/api/v1/accountability/missing-funds*', r => r.fulfill({ json: {
    basis: 'oag_finding_title', total_amount: null, total_amount_reason: 'no_amount_extracted',
    total_cases: cases.length, affected_counties: cases.length, affected_national_entities: 0,
    fiscal_years: populated ? ['FY2025/26'] : [], cases,
    reason: populated ? null : 'no_matching_findings', withheld: { count: 0, by_reason: {} },
  } }));
}

test.describe(PATH, () => {
  test('the old URL redirects here', async ({ page }) => {
    await page.goto('/accountability/missing-funds');
    await expect(page).toHaveURL(new RegExp(`${PATH}$`));
  });

  test('renders the headline stats', async ({ page }) => {
    await page.goto(PATH);
    await waitForAppReady(page);
    await expect(pageShell.h1(page)).toContainText(/Unaccounted Funds/i);
    await expect(page.getByText('Findings', { exact: true })).toBeVisible();
    await expect(page.getByText('Amount questioned', { exact: true })).toBeVisible();
  });

  test('never renders a money total, and never the word "missing"', async ({ page }) => {
    await page.goto(PATH);
    await waitForAppReady(page);
    await expect(page.getByText('Reviewed total unavailable', { exact: true })).toBeVisible();
    await expect(page.getByText(/^KES\s*0$/)).toHaveCount(0);
    const body = await page.locator('main').innerText();
    expect(body).not.toMatch(/missing/i);
  });

  test('every listed finding links to a page of its report', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await findings(page, true);
    await page.goto(PATH);
    await waitForAppReady(page);
    await expect(page.locator('article')).toHaveCount(1, { timeout: 15_000 });
    const link = page.getByRole('link', { name: 'OAG · FY2025/26 · p.2', exact: true });
    await expect(link).toHaveAttribute('href', 'https://example.invalid/report.pdf#page=2');
    expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await expect(page.locator('article')).not.toContainText('.pdf');
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(async () => (await link.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(1440);
  });

  test('reviewed coverage follows filters and keeps amounts beyond the first ten', async ({ page }) => {
    const quote = 'Kshs. 25,000.25 was unsupported.';
    const withheldQuote = 'The report lists Kshs. 40,000 in payments against a Kshs. 55,000 balance.';
    const cases = Array.from({ length: 12 }, (_, index) => {
      const county = index < 10 ? 'Fixture North' : 'Fixture South';
      const review = index === 0 || index === 3 || index === 10 || index === 11;
      return {
        finding_id: index + 1, entity: county + ' County Assembly', entity_type: 'county',
        county_name: county, county_slug: county.toLowerCase().replace(' ', '-'),
        title: 'Unaccounted fixture expenditure ' + (index + 1),
        excerpt: index === 0 ? 'An account-line total was reported. ' + quote : 'Synthetic evidence.',
        heading: 'Basis for Qualified Opinion', fiscal_year: 'FY2020/21', page_ref: 'p.2',
        source: { document_id: 901, title: 'County Assemblies Vol. 1', publisher: 'Office of the Auditor-General',
          url: 'https://example.invalid/report.pdf', page_url: 'https://example.invalid/report.pdf#page=2' },
        amount_questioned_status: index === 1 || index === 2 ? 'withheld' : index === 11 ? 'not_stated' : review ? 'reviewed' : 'unreviewed',
        amount_questioned: index === 0 ? '25000.25' : index === 10 ? '9007199254740999.50' : index === 3 ? '25000.25' : null,
        amount_questioned_reviewed_at: review || index === 2 ? '2026-11-15T18:02:00Z' : null,
        amount_questioned_source_page: index <= 2 ? 3 : null,
        amount_questioned_source_quote: index === 2 ? withheldQuote : index === 11 ? 'Supporting documents were unavailable.' : review ? quote : null,
      };
    });
    await page.route('**/api/v1/accountability/missing-funds*', r => r.fulfill({ json: {
      basis: 'oag_finding_title', total_amount: null, total_cases: cases.length,
      affected_counties: 2, affected_national_entities: 0, fiscal_years: ['FY2020/21'], cases,
      withheld: { count: 0, by_reason: {} },
      reviewed_amount_summary: { currency: 'KES', total: '9007199254765999.75', reviewed_count: 2, finding_count: 12,
        subtotal_basis: 'county_assembly_sitting_allowances_fy2020_21', subtotal_finding_ids: [1, 11] },
    } }));
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto(PATH);
    await waitForAppReady(page);

    const reader = page.locator('[data-unaccounted-reader]');
    const articles = reader.getByRole('article');
    const total = reader.locator('[data-reviewed-total]');
    const coverage = reader.locator('[data-reviewed-coverage]');
    await expect(articles).toHaveCount(10);
    await expect(reader.getByText('Sitting allowance payments cited in FY2020/21 county assembly findings')).toBeVisible();
    await expect(total).toHaveText('KES 9,007,199,254,765,999.75');
    await expect(coverage).toHaveText('Subtotal includes 2 of 12 findings');
    await expect(articles.first().locator('[data-reviewed-amount]')).toHaveText('KES 25,000.25');
    await expect(articles.first().getByText('“' + quote + '”')).toBeVisible();
    const quoteLink = articles.first().getByRole('link', { name: 'Read the quote on PDF page 3' });
    await expect(quoteLink).toHaveAttribute('href', 'https://example.invalid/report.pdf#page=3');
    await expect(articles.first().getByRole('link', { name: /OAG.*p\.2/ }))
      .toHaveAttribute('href', 'https://example.invalid/report.pdf#page=2');
    await expect(reader.getByRole('link', { name: 'Read the quote on PDF page 3' })).toHaveCount(2);
    await expect(articles.nth(1).getByText('Reviewed amount withheld')).toBeVisible();
    await expect(articles.nth(1).getByRole('link', { name: 'Read the quote on PDF page 3' })).toHaveCount(0);
    await expect(reader.getByText('Amount review pending').first()).toBeVisible();

    for (const width of [360, 390, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      const heights = await reader.locator('a, button, input, select').evaluateAll(
        elements => elements.map(element => element.getBoundingClientRect().height),
      );
      expect(heights.every(height => height >= 44)).toBe(true);
    }
    const quotedFinding = articles.nth(2);
    await expect(quotedFinding.getByText('Reviewed amount withheld')).toBeVisible();
    await expect(quotedFinding.getByText(withheldQuote, { exact: false })).toBeVisible();
    await expect(quotedFinding.getByRole('link', { name: 'Read the quote on PDF page 3' }))
      .toHaveAttribute('href', 'https://example.invalid/report.pdf#page=3');
    await reader.getByRole('button', { name: 'Show all 12' }).click();
    await expect(articles).toHaveCount(12);
    await expect(coverage).toHaveText('Subtotal includes 2 of 12 findings');

    await reader.getByRole('combobox', { name: 'County' }).selectOption('Fixture South');
    await expect(articles).toHaveCount(2);
    await expect(reader.getByText('No amount stated in the report')).toBeVisible();
    await expect(total).toHaveText('KES 9,007,199,254,740,999.50');
    await expect(coverage).toHaveText('Subtotal includes 1 of 2 findings');
    await reader.getByRole('searchbox', { name: 'Search findings' }).fill('expenditure 12');
    await expect(articles).toHaveCount(1);
    await expect(total).toHaveText('Reviewed total unavailable');
    await expect(coverage).toHaveText('Subtotal includes 0 of 1 findings');
  });

  test('the empty state explains itself and does not imply a clean bill of health', async ({ page }) => {
    await findings(page, false);
    await page.goto(PATH);
    await waitForAppReady(page);
    await expect(page.getByText(/not a finding that public money is fully accounted for/i)).toBeVisible();
    await expect(page.getByPlaceholder(/Search by county/i)).toHaveCount(0);
  });

  test('no hand-written case is named on the page', async ({ page }) => {
    // Regression fixture for F5.3: three cases shipped from a hardcoded file
    // citing no document. The file was deleted in issue #233.
    await page.goto(PATH);
    await waitForAppReady(page);
    const body = await page.locator('body').innerText();
    for (const id of ['MF_001', 'MF_002', 'MF_003']) expect(body).not.toContain(id);
  });
});
