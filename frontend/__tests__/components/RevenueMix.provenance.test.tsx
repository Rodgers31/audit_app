import RevenueMix, { type RevFy, type RevSource } from '@/components/budget/RevenueMix';
import { render, screen, within } from '@testing-library/react';
import { publishedObservation, revenueDetails } from '@/tests/revenueMixTestUtils';

const report = { url: 'https://www.kra.go.ke/performance', version: 'dashboard_bundle' };
const heads: RevSource[] = [
  { revenue_type: 'PAYE', amount: 599, basis: 'published', source: report, yoy_growth_pct: 6.7 },
  { revenue_type: 'VAT', measure: 'Domestic VAT', amount: 355, basis: 'published', source: report },
  { revenue_type: 'Customs & Import Duty', measure: 'Customs departmental collections, including agency levies',
    amount: 989, basis: 'published', source: report, yoy_growth_pct: 12.5 },
  { revenue_type: 'Excise Duty', measure: 'Domestic excise', amount: 62, basis: 'published', source: report, yoy_growth_pct: -10.9 },
  { revenue_type: 'Corporation Tax', amount: 347, basis: 'published', source: report },
];

const latest: RevFy = { fiscal_year: 'FY 2025/26', sources: heads };
const rows = () => Array.from(document.querySelectorAll<HTMLElement>('[data-revenue-card]'));

it('ranks the reported measures on one scale and uses the publisher’s signed growth', () => {
  render(<RevenueMix revenueBySource={[latest]} />);
  expect(rows().map(row => row.querySelector('button span')?.textContent)).toEqual([
    'Customs (incl. agency levies)', 'PAYE', 'Domestic VAT', 'Corporation tax', 'Domestic excise',
  ]);
  expect(screen.getByText(/Customs .* is the largest amount shown, at KES 989B/)).toBeVisible();
  expect(screen.getByRole('button', { name: /^Domestic excise/ })).toHaveAccessibleDescription('KES 62,000,000,000 · -10.9% year over year, as reported');
  expect(screen.getByText(/the 16% on most goods/)).toBeVisible();
  expect(screen.getByTestId('revenue-section-source')).toHaveTextContent('Source: KRA annual performance (dashboard edition)');
});

it('keeps zero, separate publisher totals and exact qualified historical amounts', () => {
  const current = { ...latest, sources: [
    { ...heads[0], amount: 0 },
    { revenue_type: 'Other Tax Revenue', basis: 'residual', amount: 181.2, basis_note: 'Includes withholding tax' },
    { revenue_type: 'Total Agency Revenue', amount: 7.4, basis: 'published', category: 'total' },
  ] };
  render(<RevenueMix revenueBySource={[
    { fiscal_year: 'FY 2022/23', sources: [{ ...heads[0], amount: 495.235, basis: 'derived', basis_note: 'Derived from published growth.' }] },
    current,
  ]} />);
  expect(rows()).toHaveLength(1);
  expect(screen.getByRole('button', { name: /^PAYE.*KES 0B/ })).toBeVisible();
  expect(rows()[0].querySelector('span[aria-hidden]')).toBeNull();
  expect(screen.queryByRole('button', { name: /Total Agency Revenue|Other Tax Revenue/ })).toBeNull();
  const sheet = within(revenueDetails());
  expect(sheet.getByText('KES 7,400,000,000 · Publisher-stated')).toBeVisible();
  expect(publishedObservation('PAYE', 'FY 2022/23').getByText('PAYE · KES 495,235,000,000 · Derived amount')).toBeVisible();
  expect(publishedObservation('Other Tax Revenue').queryByText(/181|Includes withholding tax/)).toBeNull();
});

it('uses the actual release independently of projections and labels compatible adjacent comparisons', () => {
  render(<RevenueMix revenueBySource={[
    { fiscal_year: 'FY 2026/27', sources: [{ ...heads[1], amount: 998, basis: 'projected' }] },
    { fiscal_year: 'FY 2024/25', sources: [
      { ...heads[1], amount: 325 },
      { ...heads[2], amount: 1 },
      { ...heads[4], amount: 340, absent_reason: 'UNAVAILABLE' },
      { ...heads[3], amount: 1, measure: 'Different excise coverage', yoy_growth_pct: null },
    ] },
    latest,
  ]} />);
  expect(screen.getByText(/KRA collections, FY 2025\/26/)).toBeVisible();
  expect(screen.getByRole('button', { name: /^Domestic VAT/ })).toHaveAccessibleDescription(/\+9.2% year over year, calculated/);
  expect(screen.getByRole('button', { name: /^Customs/ })).toHaveAccessibleDescription(/\+12.5% year over year, as reported/);
  expect(screen.getByRole('button', { name: /^Corporation tax/ })).toHaveAccessibleDescription(/Year-over-year change unavailable/);
});

it('withholds lifetime-gap or incompatible growth and avoids unsupported publisher credit', () => {
  const current = { ...latest, sources: [{ ...heads[1] }, { revenue_type: 'PAYE', amount: 1, basis: null, basis_note: 'KRA Annual Performance old note' }] };
  const { rerender } = render(<RevenueMix revenueBySource={[
    { fiscal_year: 'FY 2023/24', sources: [{ ...heads[1], amount: 325 }] },
    current,
  ]} />);
  expect(screen.getByRole('button', { name: /^Domestic VAT/ })).toHaveAccessibleDescription(/Year-over-year change unavailable/);
  expect(screen.getByTestId('revenue-section-source')).not.toHaveTextContent('KRA');
  expect(rows()[1]).toHaveTextContent('income tax withheld from salaries');
  expect(rows()[1]).not.toHaveTextContent('KRA Annual Performance');

  rerender(<RevenueMix revenueBySource={[
    { fiscal_year: 'FY 2024/25', sources: [{ ...heads[1], measure: 'All VAT', amount: 325 }] },
    current,
  ]} />);
  expect(screen.getByRole('button', { name: /^Domestic VAT/ })).toHaveAccessibleDescription(/Year-over-year change unavailable/);
});

it('retains the accepted year and links both issuer figures for a disputed new edition', () => {
  const pdf = 'https://www.kra.go.ke/images/publications/annual.pdf';
  render(<RevenueMix revenueBySource={[
    { fiscal_year: 'FY 2024/25', sources: [{ ...heads[0], amount: 560 }] },
    { fiscal_year: 'FY 2025/26', sources: [
      { revenue_type: 'Total Government Revenue', amount: 900, category: 'total', basis: 'published' },
      { revenue_type: 'PAYE', amount: null, annual_publication: {
        status: 'disputed',
        dashboard: { url: report.url, sha256: 'a'.repeat(64), locator: { cell: 'PAYE' }, amount_billion_kes: '598.807' },
        report: { url: pdf, sha256: 'b'.repeat(64), locator: { cell: 'PAYE', page: 13 }, amount_billion_kes: '598.803' },
      } },
    ] },
  ]} />);
  expect(screen.getByRole('button', { name: /PAYE.*KES 560B/ })).toBeVisible();
  expect(screen.getByText(/KRA figures for FY 2025\/26 are still being checked/)).toBeVisible();
  revenueDetails();
  const pending = publishedObservation('PAYE', 'FY 2025/26');
  expect(pending.getByRole('link', { name: /598\.807 billion/ })).toHaveAttribute('href', report.url);
  expect(pending.getByRole('link', { name: /598\.803 billion/ })).toHaveAttribute('href', `${pdf}#page=13`);
});

it('distinguishes recorded PAYE precision from the two actual FY 2025/26 source amounts', () => {
  const official = 'https://www.kra.go.ke/annual-revenue-performance-fy-2025-2026';
  const dashboard = 'https://krarevenue2526testingdashboard.bolt.host/assets/index-n9eGcpF_.js';
  const pdf = 'https://www.kra.go.ke/images/publications/FY25-26_Annual-Revenue-Performance_.pdf';
  render(<RevenueMix revenueBySource={[{ ...latest, sources: [
    {
      ...heads[0], amount: 598.81,
      source: { url: official, period: latest.fiscal_year, stated_amount_billion_kes: '598.807' },
      annual_publication: {
        status: 'disputed',
        dashboard: { url: dashboard, sha256: 'a'.repeat(64), locator: { cell: 'PAYE' }, amount_billion_kes: '598.807' },
        report: { url: pdf, sha256: 'b'.repeat(64), locator: { cell: 'PAYE', page: 13 }, amount_billion_kes: '598.803' },
      },
    },
    ...heads.slice(1),
    {
      revenue_type: 'Total Agency Revenue', amount: 276.14, category: 'total', basis: 'published',
      source: { url: official, period: latest.fiscal_year, stated_amount_billion_kes: '276.139' },
      annual_publication: {
        status: 'disputed',
        dashboard: { url: dashboard, sha256: 'a'.repeat(64), locator: { cell: 'agency.collected' }, amount_billion_kes: '276.139' },
        report: { url: pdf, sha256: 'b'.repeat(64), locator: { cell: 'Agency Revenue, current year collected', page: 11 }, amount_billion_kes: '276.135' },
      },
    },
    {
      revenue_type: 'Total Exchequer Revenue', amount: 2568, category: 'total', basis: 'published',
      source: { url: official, period: latest.fiscal_year, stated_amount_billion_kes: '2568' },
    },
  ] }]} />);
  expect(rows()[1]).toHaveTextContent('PAYE');
  expect(screen.getByRole('button', { name: /^PAYE.*KES 599B/ })).toHaveAccessibleDescription(/KES 598\.81B.*Recorded amount/);
  const paye = publishedObservation('PAYE');
  expect(paye.getByText('PAYE · KES 598.81B · Recorded amount')).toBeVisible();
  expect(paye.getByText('Stated KES 598.807B')).toBeVisible();
  expect(paye.getByRole('link', { name: 'KRA dashboard · KES 598.807 billion' })).toHaveAttribute('href', dashboard);
  expect(paye.getByRole('link', { name: 'KRA annual report · KES 598.803 billion' })).toHaveAttribute('href', `${pdf}#page=13`);
  expect(paye.queryByText(/598,810,000,000|Publisher-stated/)).not.toBeInTheDocument();
  const summary = within(revenueDetails());
  expect(summary.getByRole('heading', { name: 'Collection totals' })).toBeVisible();
  expect(summary.getByText('KES 276.14B · Recorded amount')).toBeVisible();
  expect(summary.getByText('KES 2,568,000,000,000 · Publisher-stated')).toBeVisible();
  const agency = publishedObservation('Total Agency Revenue');
  expect(agency.getByText('Stated KES 276.139B')).toBeVisible();
  expect(agency.getByRole('link', { name: 'KRA dashboard · KES 276.139 billion' })).toHaveAttribute('href', dashboard);
  expect(agency.getByRole('link', { name: 'KRA annual report · KES 276.135 billion' })).toHaveAttribute('href', `${pdf}#page=11`);
});

it('shows both matched historical receipts with the issuer’s original precision', () => {
  const pressUrl = 'https://www.kra.go.ke/news-center/press-release/2122-kra-records-11-1-growth-in-revenue-collection';
  const printUrl = 'https://www.kra.go.ke/images/publications/ANNUAL-REVENUE-PERFORMANCE-FY-2023-2024.-080724.pdf';
  render(<RevenueMix revenueBySource={[{
    fiscal_year: 'FY 2023/24', sources: [{
      ...heads[0], amount: 543.19, source: {
        url: printUrl, version: 'annual_pdf', period: 'FY 2023/24', stated_amount_billion_kes: '543.186',
      },
      annual_publication: {
        status: 'matched',
        press: { url: pressUrl, sha256: 'a'.repeat(64), locator: { cell: 'PAYE', publication_date: '2024-07-08' }, amount_billion_kes: '543.186' },
        report: { url: printUrl, sha256: 'b'.repeat(64), locator: { cell: 'PAYE', page: 1 }, amount_billion_kes: '543.186' },
      },
    }],
  }]} />);
  revenueDetails();
  const paye = publishedObservation('PAYE', 'FY 2023/24');
  expect(paye.getByText('PAYE · KES 543.19B · Recorded amount')).toBeVisible();
  expect(paye.getByText('Stated KES 543.186B')).toBeVisible();
  expect(paye.getByRole('link', { name: 'KRA press release (2024-07-08) · KES 543.186 billion' })).toHaveAttribute('href', pressUrl);
  expect(paye.getByRole('link', { name: 'KRA annual infographic · KES 543.186 billion' })).toHaveAttribute('href', `${printUrl}#page=1`);
  expect(paye.queryByText(/KRA dashboard/)).not.toBeInTheDocument();
});

it.each([
  ['an exact matching KRA token', 'https://www.kra.go.ke/performance', '598.810'],
  ['a non-KRA source', 'https://www.treasury.go.ke/report.pdf', '598.807'],
])('preserves the previous presentation for %s', (_case, url, stated) => {
  render(<RevenueMix revenueBySource={[{ ...latest, sources: [{
    ...heads[0], amount: 598.81,
    source: { url, period: latest.fiscal_year, stated_amount_billion_kes: stated },
  }] }]} />);
  expect(publishedObservation('PAYE').getByText('PAYE · KES 598,810,000,000 · Publisher-stated')).toBeVisible();
});
