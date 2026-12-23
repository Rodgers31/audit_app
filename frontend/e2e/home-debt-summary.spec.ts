import { expect, test } from '@playwright/test';
import { JUNE_2026_DEBT_HEADLINE, SEPTEMBER_2026_DEBT_HEADLINE } from '../test/fixtures/debtHeadline';

const stockSource = JUNE_2026_DEBT_HEADLINE.observation.source.url;
const dsaSource = 'https://www.imf.org/synthetic-dsa.pdf';
const publishedStock = {
  status: 'success', timeline: [{
    year: 2026, unit: 'KES', total: 13_097_471_100_000, domestic: 7e12, external: 6097471100000,
    gdp_ratio: null, gdp: null, qualifications: { total: {
      status: 'verified', document_bytes_checked: true, value_checked: true, source_kind: 'pdf',
      source_document_id: 1, receipt_id: 1, digest: 'a'.repeat(64),
      identity: { measure: 'total', entity_id: null, geography: 'KEN', period: '2026', unit: 'KES', basis: 'actual' },
      source_url: stockSource, locator: { cell: '2026-06 / total', page: 56, table: 'Table 4.1.3' },
    } },
  }],
};

test('Home keeps published debt, the register, WEO ratio and dated DSA distinct in their receipts', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 840 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date(Date.now() + 2 * 60 * 60 * 1000));
  await page.route('**/api/v1/debt/headline', route => route.fulfill({ json: JUNE_2026_DEBT_HEADLINE }));
  await page.route(url => url.pathname === '/api/v1/debt/timeline', route => route.fulfill({ json: publishedStock }));
  await page.route(url => url.pathname === '/api/v1/debt/national', route => route.fulfill({ json: {
    status: 'success', data: {
      total_outstanding: 12_996_438_428_526.28, loan_count: 51,
      categories: { external_bilateral: { loan_count: 49, total_outstanding: 12_996_438_428_526.28 },
        pending_bills: { loan_count: 2, total_outstanding: 475500000000 } },
      debt_to_gdp_ratio: 71.3, debt_to_gdp_year: 2025, debt_to_gdp_source: 'IMF World Economic Outlook',
      debt_to_gdp_basis: 'IMF General Government Gross Debt (GGXWDG_NGDP)', debt_to_gdp_vintage: '2026-10-27T04:38:48Z',
      figure_qualifications: { derived_ratio: { status: 'qualified', reason: 'published_imf_ratio_outside_seven_table_contract' } },
      debt_sustainability: { imf_dsa: { overall_risk_of_debt_distress: 'High', risk_of_external_debt_distress: 'High',
        source: { series: 'Synthetic IMF Country Report', url: dsaSource, dsa_date: '2024-10-18', page: 132 },
        freshness: { status: 'confirmation_aging' },
      } },
    },
  } }));
  await page.goto('/');
  const region = page.getByRole('region', { name: 'Headline public finance figures' });
  await expect(region.getByRole('heading', { level: 3 })).toHaveText(['Published public debt', 'Debt-to-GDP', 'Debt distress risk']);
  await expect(region.locator('[data-summary-debt]')).toContainText('KES 13.10T');
  await expect(region.locator('[data-summary-debt]')).toContainText('30 June 2026 · Central Bank of Kenya · Provisional');
  await expect(region.locator('[data-summary-ratio]')).toContainText('KES 71.3 for every KES 100 of 2025 economic output');
  await expect(region.locator('[data-summary-dsa]')).toContainText('18 October 2024 · current status unverified');
  await expect(region).not.toContainText('55%');
  await expect(region.locator('[data-summary-ratio] .audit-figure')).toHaveCSS('color', 'rgb(16, 27, 20)');
  await expect(region.locator('[data-summary-dsa] .audit-figure')).toHaveCSS('color', 'rgb(158, 47, 38)');

  const register = region.getByRole('button', { name: /Evidence for Published public debt/i });
  await register.press('Enter');
  const registerReceipt = page.getByRole('dialog', { name: /Published public debt/i });
  await expect(registerReceipt.getByText(/Exact total KES 13,097,471,100,000/)).toBeVisible();
  await expect(registerReceipt.getByText(/Debt in the loans register.*Sum of 49 loan rows.*No single reporting date/)).toBeVisible();
  await expect(registerReceipt.getByRole('link', { name: /Statistical Bulletin, June 2026/ })).toHaveAttribute('href', stockSource + '#page=56');
  await registerReceipt.press('Escape');
  await expect(register).toBeFocused();
  await region.getByRole('button', { name: /Evidence for Debt distress risk/ }).click();
  const riskReceipt = page.getByRole('dialog', { name: 'Debt distress risk' });
  await expect(riskReceipt.getByRole('link', { name: 'IMF–World Bank DSA, Oct 2024' })).toHaveAttribute('href', dsaSource + '#page=132');

  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Why do the debt figures differ?', exact: true }).press('Enter');
  const explanation = page.getByRole('dialog', { name: 'Why do the debt figures differ?', exact: true });
  await expect(explanation.getByRole('region', { name: 'Loan register' })).toContainText('A common reporting date is unavailable.');
  const published = explanation.getByRole('region', { name: 'Published debt series' });
  await expect(published).toContainText('Reporting date 30 June 2026');
  await expect(published.getByRole('link', { name: 'Statistical Bulletin, June 2026 · PDF page 56' }))
    .toHaveAttribute('href', stockSource + '#page=56');
  await expect(explanation).not.toContainText(/Difference between the two figures/);
  await expect(explanation).not.toContainText(/April 2025|December/);
});


const modes = [
  {
    lang: 'en', title: 'Why do the debt figures differ?', register: 'Loan register', history: 'Published debt series',
    date: 'Reporting date: 30 June 2026.', publication: 'Reporting date 30 June 2026',
    source: 'Statistical Bulletin, June 2026 · PDF page 56', dismiss: 'Got it',
  },
  {
    lang: 'sw', title: 'Kwa nini takwimu za deni zinatofautiana?', register: 'Rejesta ya mikopo', history: 'Takwimu za deni zilizochapishwa',
    date: 'Tarehe ya taarifa: 30 Juni 2026.', publication: 'Tarehe ya taarifa ni 30 Juni 2026',
    source: 'Statistical Bulletin, June 2026 · Ukurasa wa PDF 56', dismiss: 'Nimeelewa',
  },
  {
    lang: 'plain', title: 'Why are there two debt totals?', register: 'Debt in the loan records', history: 'Published debt total',
    date: 'Reported for 30 June 2026.', publication: 'Reported for 30 June 2026',
    source: 'Statistical Bulletin, June 2026 · PDF page 56', dismiss: 'Done',
  },
] as const;

for (const mode of modes) {
  test(`the Home debt explanation shows supported dates and exact sources in ${mode.lang}`, async ({ page }) => {
    const amount = 12e12;
    const proof = {
      status: 'qualified',
      source_url: stockSource,
      identity: {
        measure: 'outstanding', geography: 'KEN', period: '2026-06-30', unit: 'KES', basis: 'actual',
        dimensions: { debt_category: 'domestic_bonds' },
      },
    };
    await page.setViewportSize({ width: 390, height: 850 });
    await page.addInitScript(lang => localStorage.setItem('auditgava-lang', lang), mode.lang);
    await page.clock.setFixedTime(new Date(Date.now() + 2 * 60 * 60 * 1000));
    await page.route('**/api/v1/debt/headline', route => route.fulfill({ json: JUNE_2026_DEBT_HEADLINE }));
    await page.route('**/api/v1/debt/national', route => route.fulfill({ json: {
      status: 'success',
      data: {
        total_outstanding: amount,
        categories: { domestic_bonds: { loan_count: 2, total_outstanding: amount } },
        figure_qualifications: { loans: { '1': { outstanding: proof }, '2': { outstanding: proof } } },
      },
    } }));
    await page.route('**/api/v1/debt/timeline', route => route.fulfill({ json: publishedStock }));
    await page.goto('/');
    const opener = page.getByRole('button', { name: mode.title, exact: true });
    await opener.press('Enter');
    const dialog = page.getByRole('dialog', { name: mode.title, exact: true });
    await expect(dialog.getByRole('region', { name: mode.register })).toContainText(mode.date);
    const history = dialog.getByRole('region', { name: mode.history });
    await expect(history).toContainText(mode.publication);
    await expect(history.getByRole('link', { name: mode.source, exact: true }))
      .toHaveAttribute('href', stockSource + '#page=56');
    await expect(dialog).not.toContainText(/April 2025|December/);
    await dialog.getByRole('button', { name: mode.dismiss, exact: true }).press('Enter');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  });
}

test('Home and Debt use the September Treasury receipt when it is selected', async ({ page }) => {
  await page.clock.setFixedTime(new Date(Date.now() + 2 * 60 * 60 * 1000));
  await page.route('**/api/v1/debt/headline', route => route.fulfill({ json: SEPTEMBER_2026_DEBT_HEADLINE }));
  await page.route('**/api/v1/debt/loans', route => route.fulfill({ status: 503, json: { status: 'unavailable' } }));
  await page.goto('/');
  const home = page.locator('[data-summary-debt]');
  await expect(home).toContainText('KES 13.53T');
  await expect(home).toContainText('30 September 2026 · The National Treasury · Provisional');
  await home.getByRole('button', { name: /Evidence for Published public debt/ }).click();
  const receipt = page.getByRole('dialog', { name: 'Published public debt' });
  await expect(receipt).toContainText('KES 13,532,780,000,000');
  await expect(receipt).toContainText('The published components differ from the printed total by KES 10,000,000 because of rounding.');
  const { source, corroboration } = SEPTEMBER_2026_DEBT_HEADLINE.observation;
  await expect(receipt.getByRole('link', { name: /September 2026 Monthly Bulletin/ })).toHaveAttribute('href', source.url + '#page=1');
  await expect(receipt.getByRole('link', { name: /First Quarterly Economic and Budgetary Review/ })).toHaveAttribute('href', corroboration.source.url + '#page=36');
  await page.keyboard.press('Escape');
  await page.goto('/debt');
  await expect(page.getByText(/KES 13\.53 trillion on 30 September 2026/)).toBeVisible();
  const lenders = page.locator('#debt-lenders');
  await expect(lenders.getByText('7.78T', { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await expect(lenders.getByText('5.75T', { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await expect(page.locator('#debt-share').getByRole('link', { name: 'The National Treasury, p. 1, 30 September 2026' })).toHaveAttribute('href', source.url + '#page=1');
});
