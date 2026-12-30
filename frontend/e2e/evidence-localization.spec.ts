import { expect, test } from '@playwright/test';
import fixture from '../__tests__/fixtures/figure-qualifications.json';

test('exact observation evidence responds to the actual language controls without changing facts', async ({ page }) => {
  let requests = 0;
  await page.route('**/api/v1/provenance/verify/budget_lines?record_id=1', route => {
    requests += 1;
    return route.fulfill({ json: { ...fixture.budget_lines, value: '0' } });
  });
  await page.goto('/sources/figures/budget_lines/1');
  await expect(page.getByRole('heading', { level: 1, name: 'Budget allocation' })).toBeVisible();
  await expect(page.getByTestId('figure-value')).toHaveText('0');
  const dates = page.locator('dl[aria-label="Source receipt"]');
  await expect(dates.getByText('Describes').locator('..')).toContainText('2024/25');
  await expect(dates.getByText('Source retrieved').locator('..')).toContainText('1 January 2026');
  await page.locator('header summary').filter({ hasText: /^Language$/ }).click();
  for (const [name, title, describes, technical, source, bytes] of [
    ['English', 'Budget allocation: 0', 'Describes', 'Technical details', 'Open the source document', 'Source bytes: checked · Value: matched'],
    ['Kiswahili', 'Mgao wa bajeti: 0', 'Kipindi cha takwimu', 'Maelezo ya kiufundi', 'Fungua hati chanzo', 'Baiti za chanzo: zimekaguliwa · Thamani: imelingana'],
    ['Plain English', 'Budget allocation: 0', 'Describes', 'Technical details', 'Open the source document', 'Source bytes: checked · Value: matched'],
  ]) {
    await page.getByRole('radio', { name, exact: true }).check();
    await expect(page.getByRole('heading', { level: 1, name: title.split(':')[0] })).toBeVisible();
    await expect(page).toHaveTitle(`${title} | AuditGava`);
    await expect(page.getByText(describes, { exact: true })).toBeVisible();
    await expect(page.getByText('2024/25', { exact: true })).toBeVisible();
    const receipt = page.locator('[data-figure-evidence]').getByRole('button');
    await receipt.click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toBeVisible();
    const disclosure = sheet.getByText(technical, { exact: true });
    const technicalDetails = sheet.locator('details');
    if (!await technicalDetails.evaluate(el => (el as HTMLDetailsElement).open)) await disclosure.click();
    await expect(sheet.getByText(bytes, { exact: true })).toBeVisible();
    await expect(sheet.getByText('Nairobi · FY2024/25 · KES · actual', { exact: true }).first()).toBeVisible();
    await expect(sheet.getByText(/^Central Bank of Kenya/).first()).toBeVisible();
    await expect(sheet.getByText(/json path \$\.observation/)).toBeVisible();
    await expect(sheet.getByRole('link', { name: source, exact: true }).first()).toHaveAttribute('href', 'https://www.centralbank.go.ke/data');
    await page.keyboard.press('Escape');
    await expect(receipt).toBeFocused();
  }
  expect(requests).toBe(1);
});

test('names the exact balance and links to the cited PDF page without inventing a retrieval date', async ({ page }) => {
  const source = 'https://example.test/synthetic-treasury-report.pdf';
  await page.route('**/api/v1/provenance/verify/loans?record_id=8', route => route.fulfill({
    json: {
      ...fixture.loans,
      value: 'KES 800,000 (Synthetic bond series A)',
      source_document: 'Synthetic Treasury report',
      source_url: source,
      fetch_date: null,
      reason: null,
      qualifications: {
        outstanding: {
          ...fixture.loans.qualifications.outstanding,
          identity: {
            ...fixture.loans.qualifications.outstanding.identity,
            period: '2026-06-30',
            dimensions: { lender: 'Synthetic bond series A' },
          },
          source_kind: 'pdf',
          source_url: source,
          locator: { table: '7', page: 12 },
        },
      },
    },
  }));
  await page.goto('/sources/figures/loans/8');
  const loadedTitle = 'Synthetic bond series A: KES 800,000';
  await expect(page.getByRole('heading', { level: 1, name: 'Synthetic bond series A' })).toBeVisible();
  await expect(page.getByTestId('figure-value')).toHaveText('KES 800,000');
  await expect(page).toHaveTitle(`${loadedTitle} | AuditGava`);
  await expect(page.locator('title')).toHaveCount(1);
  const receipt = page.locator('dl[aria-label="Source receipt"]');
  await expect(receipt.getByText('Report', { exact: true }).locator('..')).toContainText('Synthetic Treasury report');
  await expect(receipt.getByText('Page', { exact: true }).locator('..')).toContainText('12, Table 7');
  const link = page.getByRole('link', { name: 'Open the report at page 12' });
  await expect(link).toHaveAttribute('href', `${source}#page=12`);
  await expect(receipt.getByText('Describes').locator('..')).toContainText('30 June 2026');
  await expect(receipt.getByText('Source retrieved')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Refresh evidence' })).toHaveCount(0);
});

test('explains a linked source in plain language and keeps the original reason under technical details', async ({ page }) => {
  const reason = 'resolves to a source document; the document itself has not been fetched or validated by this endpoint';
  await page.route('**/api/v1/provenance/verify/budget_lines?record_id=1', route => route.fulfill({
    json: { ...fixture.budget_lines, value: 'KES 1,000', reason, qualifications: {} },
  }));
  await page.goto('/sources/figures/budget_lines/1');
  await expect(page.getByTestId('figure-value')).toHaveText('KES 1,000');
  await expect(page.getByText('The source is linked. A match between the figure and the document has yet to be confirmed.')).toBeVisible();
  const details = page.getByText(reason, { exact: true });
  await expect(details).toBeHidden();
  await page.locator('[data-figure-evidence]').getByRole('button').press('Enter');
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText(reason, { exact: true })).toBeHidden();
  await sheet.getByText('Technical details', { exact: true }).press('Enter');
  await expect(sheet.getByText(reason, { exact: true })).toBeVisible();
});

test('receipt rows stack when enlarged text leaves insufficient space for two columns', async ({ page }) => {
  await page.route('**/api/v1/provenance/verify/loans?record_id=8', route => route.fulfill({
    json: { ...fixture.loans, fetch_date: null },
  }));
  await page.setViewportSize({ width: 360, height: 850 });
  await page.goto('/sources/figures/loans/8');
  const receipt = page.locator('dl[aria-label="Source receipt"]');
  await expect(receipt).toBeVisible();
  const pageFits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  await expect.poll(pageFits).toBe(true);
  const footer = page.getByRole('contentinfo');
  const footerColumns = () => footer.getByRole('link', { name: 'Accessibility', exact: true }).evaluate(link =>
    getComputedStyle(link.closest('nav')!).gridTemplateColumns.split(' ').length,
  );
  expect(await footerColumns()).toBe(2);

  const rows = () => receipt.locator(':scope > div').evaluateAll(elements => elements.map(row => {
    const label = row.querySelector('dt')!.getBoundingClientRect();
    const value = row.querySelector('dd')!.getBoundingClientRect();
    return { labelRight: label.right, labelBottom: label.bottom, valueLeft: value.left, valueTop: value.top };
  }));
  expect((await rows()).every(row => row.labelRight < row.valueLeft)).toBe(true);
  const normal = await receipt.evaluate(element => parseFloat(getComputedStyle(element).fontSize));

  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  await expect.poll(() => receipt.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBe(normal * 2);
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 850 });
    const measurements = await rows();
    expect(measurements.length).toBeGreaterThan(1);
    expect(measurements.every(row => row.labelBottom < row.valueTop)).toBe(true);
    await expect.poll(pageFits).toBe(true);
    expect(await footerColumns()).toBe(1);
  }
});

test('shows the figure first and where it comes from beside it, or under it on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 850 });
  await page.goto('/sources/figures/budget_lines/1');
  const main = page.getByRole('main');
  const figure = main.getByTestId('figure-value');
  const receipt = main.locator('dl[aria-label="Source receipt"]');
  await expect(main.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(main.getByRole('link', { name: /^Open the report/ })).toBeVisible();
  for (const width of [360, 390, 768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const amount = (await figure.boundingBox())!;
    const ledger = (await receipt.boundingBox())!;
    if (width > 960) expect(amount.x + amount.width).toBeLessThan(ledger.x);
    else expect(amount.y + amount.height).toBeLessThan(ledger.y);
  }
});

test('shows the recorded dates without inventing two figures or borrowing another source', async ({ page }) => {
  await page.route('**/api/v1/provenance/verify/loans?record_id=9', route => route.fulfill({
    json: {
      ...fixture.loans,
      source_document: 'Another document',
      source_url: 'https://example.test/different.pdf',
      fetch_date: '2026-07-02T08:00:00Z',
      reason: 'conflicting_reporting_dates',
      provenance_chain: [{ as_at: '2026-06-30' }, { as_of: '2026-03-31' }],
      qualifications: {
        outstanding: {
          ...fixture.loans.qualifications.outstanding,
          status: 'conflicting',
          reason: 'conflicting_reporting_dates',
          identity: {
            ...fixture.loans.qualifications.outstanding.identity,
            period: 'conflicting_reporting_dates',
          },
        },
      },
    },
  }));
  await page.goto('/sources/figures/loans/9');
  const receipt = page.locator('dl[aria-label="Source receipt"]');
  await expect(receipt.getByText('Central Bank of Kenya')).toBeVisible();
  await expect(receipt.getByText(/not recorded/)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Open the report' })).toHaveAttribute('href', 'https://www.centralbank.go.ke/data');
  await expect(receipt.getByText('Another document')).toHaveCount(0);
  const disagreement = page.getByRole('region', { name: 'Comparison unavailable' });
  await expect(disagreement).toContainText('The recorded reporting dates are 31 March 2026 · 30 June 2026.');
  await expect(disagreement).toContainText('A separate reported figure for each date is unavailable.');
  await expect(page.locator('main').getByText('conflicting reporting dates', { exact: true })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Share this figure' })).toHaveCount(0);
  await page.locator('header summary').filter({ hasText: /^Language$/ }).click();
  await page.getByRole('radio', { name: 'Kiswahili', exact: true }).check();
  await expect(page.getByRole('region', { name: 'Ulinganisho haupatikani' }))
    .toContainText('Takwimu ya kila tarehe haipatikani kwa ulinganisho.');
  await page.getByRole('radio', { name: 'English', exact: true }).check();
  await page.locator('[data-figure-evidence]').getByRole('button').click();
  await expect(page.getByRole('dialog').getByText('Sources disagree', { exact: true })).toBeVisible();
});

test('invalid exact references show a localized accessible refusal without a verification request', async ({ page }) => {
  let requests = 0;
  await page.route('**/api/v1/provenance/verify/**', route => { requests += 1; return route.abort(); });
  await page.goto('/sources/figures/unknown/0');
  await page.locator('header summary').filter({ hasText: /^Language$/ }).click();
  await page.getByRole('radio', { name: 'Kiswahili', exact: true }).check();
  await expect(page.getByRole('alert').filter({ hasText: 'Kiungo hiki hakielekezi kwenye takwimu.' })).toHaveText('Kiungo hiki hakielekezi kwenye takwimu.');
  await expect(page.getByRole('link', { name: 'Vyanzo vyote vya takwimu' })).toHaveAttribute('href', '/sources');
  expect(requests).toBe(0);
});
