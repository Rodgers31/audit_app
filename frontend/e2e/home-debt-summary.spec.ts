import { expect, test } from '@playwright/test';

const stockSource = 'https://www.centralbank.go.ke/synthetic-statement.pdf';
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

test('Home keeps the register, WEO ratio and dated DSA distinct in their receipts', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 840 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date(Date.now() + 2 * 60 * 60 * 1000));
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
  await expect(region.getByRole('heading', { level: 3 })).toHaveText(['Debt in the loans register', 'Debt-to-GDP', 'Debt distress risk']);
  await expect(region.locator('[data-summary-debt]')).toContainText('KES 13.00T');
  await expect(region.locator('[data-summary-debt]')).toContainText('Sum of 49 loan rows, pending bills excluded · No single reporting date');
  await expect(region.locator('[data-summary-ratio]')).toContainText('KES 71.3 for every KES 100 of 2025 economic output');
  await expect(region.locator('[data-summary-dsa]')).toContainText('18 October 2024 · current status unverified');
  await expect(region).not.toContainText('55%');
  await expect(region.locator('[data-summary-ratio] .audit-figure')).toHaveCSS('color', 'rgb(16, 27, 20)');
  await expect(region.locator('[data-summary-dsa] .audit-figure')).toHaveCSS('color', 'rgb(158, 47, 38)');

  const register = region.getByRole('button', { name: /Evidence for debt register operands/i });
  await register.press('Enter');
  const registerReceipt = page.getByRole('dialog', { name: /debt register operands/i });
  await expect(registerReceipt.getByText(/Exact total KES 12,996,438,428,526.28/)).toBeVisible();
  await expect(registerReceipt.getByText(/separately reports KES 13,097,471,100,000 for June 2026/)).toBeVisible();
  await expect(registerReceipt.getByRole('link', { name: /Central Bank debt observation/ })).toHaveAttribute('href', stockSource + '#page=56');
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
  await expect(published).toContainText('Central Bank of Kenya · June 2026.');
  await expect(published.getByRole('link', { name: 'Central Bank debt observation · Table 4.1.3' }))
    .toHaveAttribute('href', stockSource + '#page=56');
  await expect(explanation).toContainText('Difference between the two figures: KES 101.0B.');
  await expect(explanation).not.toContainText(/April 2025|December/);
});


const modes = [
  {
    lang: 'en', title: 'Why do the debt figures differ?', register: 'Loan register', history: 'Published debt series',
    date: 'Reporting date: 30 June 2026.', publication: 'Central Bank of Kenya · June 2026.',
    source: 'Central Bank debt observation · Table 4.1.3', dismiss: 'Got it',
  },
  {
    lang: 'sw', title: 'Kwa nini takwimu za deni zinatofautiana?', register: 'Rejesta ya mikopo', history: 'Takwimu za deni zilizochapishwa',
    date: 'Tarehe ya taarifa: 30 Juni 2026.', publication: 'Benki Kuu ya Kenya · Juni 2026.',
    source: 'Takwimu ya deni ya Benki Kuu · Table 4.1.3', dismiss: 'Nimeelewa',
  },
  {
    lang: 'plain', title: 'Why are there two debt totals?', register: 'Debt in the loan records', history: 'Published debt total',
    date: 'Reported for 30 June 2026.', publication: 'Central Bank of Kenya report for June 2026.',
    source: 'Central Bank source for this debt amount · Table 4.1.3', dismiss: 'Done',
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
