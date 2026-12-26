/** The five years' fiscal frameworks, as the server sent them. */
import mockPacket from '@/test/fixtures/deploymentFiscalFiveYears20261105.json';
import { frameworkOf, frameworkSources, frameworkUses } from '@/lib/fiscal/framework';

const expected = [
  { year: 'FY 2022/23', vintage: 'Approved', expenditure: 3342.8, recurrent: 2255,
    development: 676.7, counties: 407, financing: 862.5,
    ordinary: 2041.119, frameworkOrdinary: 2141.6, debtServiceRatio: 58.8 },
  { year: 'FY 2023/24', vintage: 'Actual', expenditure: 3605.2, recurrent: 2678.4,
    development: 546.4, counties: 380.4, financing: 818.3,
    ordinary: 2288.9, frameworkOrdinary: 2288.9, debtServiceRatio: null },
  { year: 'FY 2024/25', vintage: 'Preliminary', expenditure: 3975.9, recurrent: 2948.4,
    development: 582.9, counties: 444.6, financing: 1034.2,
    ordinary: 2420.2, frameworkOrdinary: 2420.2, debtServiceRatio: null },
  { year: 'FY 2025/26', vintage: 'Supplementary I', expenditure: 4638.4, recurrent: 3393.2,
    development: 758.4, counties: 484.8, financing: 1199.4,
    ordinary: 2784.4, frameworkOrdinary: 2784.4, debtServiceRatio: null },
  { year: 'FY 2026/27', vintage: 'Approved', expenditure: 4785.2, recurrent: 3538.7,
    development: 749, counties: 495.5, financing: 1111.8,
    ordinary: 2985.7, frameworkOrdinary: 2985.7, debtServiceRatio: null },
] as const;

test.each(expected)('$year keeps its own source column and quantities', e => {
  const row: any = (mockPacket as any).fiscal.history.find((r: any) => r.fiscal_year === e.year);
  const ff = frameworkOf(row);
  expect(ff).not.toBeNull();
  expect(ff!.total_expenditure_billion).toBe(e.expenditure);
  expect(ff!.recurrent_billion).toBe(e.recurrent);
  expect(ff!.development_billion).toBe(e.development);
  expect(ff!.county_transfers_billion).toBe(e.counties);
  expect(frameworkUses(ff)!.total).toBe(e.expenditure);
  expect(frameworkSources(ff)!.borrowing).toBe(e.financing);
  expect(frameworkSources(ff)!.ordinaryRevenue).toBe(e.frameworkOrdinary);
  expect(row.total_revenue).toBe(e.ordinary * 1e9);
  expect(row.debt_service_per_shilling).toBe(e.debtServiceRatio);
  expect(row.appropriated_budget).toBeNull();
  const budget = mockPacket.overview.fiscal_history.find(r => r.fiscal_year === e.year)!;
  expect(budget.total_revenue).toBe(e.ordinary);
  expect(mockPacket.outturns.series.find(r => r.period === e.year)!.expenditure).toBe(e.expenditure);
  expect(ff!.source!.edition).toBeTruthy();
  expect(ff!.source!.page).toBeTruthy();
});

test('the public-only copy leaves out five unproven years instead of sending zeros', () => {
  expect(mockPacket.code_only_fiscal.history).toHaveLength(0);
  expect(mockPacket.code_only_overview.fiscal_history_withheld).toHaveLength(5);
});
