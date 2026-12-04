import { fireEvent, render, screen, within } from '@testing-library/react';
import CountyExplorerSpendingDistribution from '@/app/counties/CountyExplorerSpendingDistribution';
import { useNationalMoneyFlow } from '@/lib/react-query/useMoneyFlow';
import type { County, MoneyFlowData } from '@/types';

jest.mock('@/lib/react-query/useMoneyFlow', () => ({ useNationalMoneyFlow: jest.fn() }));

const counties = [
  { id: '001', name: 'Nairobi' },
  { id: '002', name: 'Kwale' },
  { id: '003', name: 'Kilifi' },
] as County[];
const rates = new Map<string, number | undefined>([['001', 69.96], ['002', 0], ['003', undefined]]);
const year = 'FY2024/25';
const national: MoneyFlowData = {
  county_id: null, county_name: 'National (All Counties)', county_count: 47, fiscal_year: year,
  budget_source: 'cob_cbirr', efficiency_score: 77, total_waste_estimate: null,
  source_document_url: 'https://cob.go.ke/reports/synthetic.pdf',
  stages: [
    { stage: 'Allocated', label: 'Allocation', amount: 100 },
    { stage: 'Spent', label: 'Spending', amount: 77 },
  ],
};

function setNational(data?: MoneyFlowData) {
  jest.mocked(useNationalMoneyFlow).mockReturnValue({ data } as ReturnType<typeof useNationalMoneyFlow>);
}

beforeEach(() => {
  jest.clearAllMocks();
  setNational();
});

test('reads qualified rates including a measured zero and preserves an unavailable county', () => {
  render(<CountyExplorerSpendingDistribution counties={counties} rates={rates} fiscalYear={year} />);
  const chart = screen.getByRole('region', { name: 'County spending distribution' });
  expect(within(chart).getByText('2 of 2 reporting counties spent less than the 70% target.')).toBeVisible();
  expect(within(chart).getByText('Reported spending shares for 2 of 47 counties.')).toBeVisible();
  expect(within(chart).getByText('70% target')).toBeVisible();
  const plot = within(chart).getByRole('button', { name: 'Explore county spending shares' });
  expect(plot.querySelectorAll('[data-selected]')).toHaveLength(2);
  fireEvent.keyDown(plot, { key: 'Home' });
  expect(within(chart).getByText('Kwale · 0%')).toBeVisible();
  fireEvent.keyDown(plot, { key: 'ArrowRight' });
  expect(within(chart).getByText('Nairobi · 69.96%')).toBeVisible();
  fireEvent.keyDown(plot, { key: 'Escape' });
  expect(within(chart).queryByText('Nairobi · 69.96%')).toBeNull();
  fireEvent.click(within(chart).getByText('Read chart data'));
  expect(within(chart).getByRole('row', { name: /Kilifi.*Not published/i })).toBeVisible();
});

test('omits the annual rule in a partial-year snapshot and does not query without an observation', () => {
  const { rerender } = render(
    <CountyExplorerSpendingDistribution counties={counties} rates={rates} fiscalYear='FY2024/25 9M' />,
  );
  expect(screen.getByText('Reported spending shares for 2 of 47 counties.')).toBeVisible();
  expect(screen.queryByText('70% target')).toBeNull();
  rerender(<CountyExplorerSpendingDistribution counties={counties} rates={new Map()} fiscalYear={year} />);
  expect(screen.getByText('Reported county spending shares are unavailable for this period.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Explore county spending shares' })).toBeNull();
  expect(useNationalMoneyFlow).toHaveBeenLastCalledWith('2024/25', { enabled: false, retry: false });
});

test('identifies full coverage only when all 47 counties have a published rate', () => {
  const fullCounties = Array.from({ length: 47 }, (_, index) => ({
    id: String(index + 1), name: `County ${index + 1}`,
  } as County));
  const fullRates = new Map(fullCounties.map(county => [county.id, 65]));
  const { rerender } = render(
    <CountyExplorerSpendingDistribution counties={fullCounties} rates={fullRates} fiscalYear={year} />,
  );
  expect(screen.getByRole('region', { name: 'All 47 counties at a glance' })).toBeVisible();
  rerender(<CountyExplorerSpendingDistribution counties={fullCounties} rates={rates} fiscalYear={year} />);
  expect(screen.getByRole('region', { name: 'County spending distribution' })).toBeVisible();
});

test('uses the national benchmark only for a matching full-coverage observed report', () => {
  setNational(national);
  const { rerender } = render(<CountyExplorerSpendingDistribution counties={counties} rates={rates} fiscalYear={year} />);
  expect(screen.getByText('National 77%')).toBeVisible();
  for (const mismatched of [
    { ...national, fiscal_year: 'FY2024/25 9M' },
    { ...national, county_count: 46 },
    { ...national, county_id: 1 },
    { ...national, budget_source: 'cra_model' as const },
    { ...national, source_document_url: null },
    { ...national, stages: [national.stages[0], { ...national.stages[1], data_unavailable: true }] },
  ]) {
    setNational(mismatched);
    rerender(<CountyExplorerSpendingDistribution counties={counties} rates={rates} fiscalYear={year} />);
    expect(screen.queryByText('National 77%')).toBeNull();
  }
});
