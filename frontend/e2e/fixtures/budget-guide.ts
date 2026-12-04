import type { FiscalSummaryResponse } from '@/lib/api/fiscal';
import type { FrameworkMeasureProof } from '@/lib/fiscal/framework';

export const budgetFixtureYear = 'FY 2026/27';

export function approvedBudgetFixture() {
  const source = {
    sha256: 'a'.repeat(64), title: 'Synthetic budget fixture', publisher: 'Synthetic Treasury fixture',
    url: 'https://www.treasury.go.ke/synthetic-budget-guide.pdf', page: 'Annex Table 2a, PDF p.7',
    table: 'Annex Table 2a', edition: 'Synthetic approved budget test', column: 'Approved',
  };
  const entries = {
    total_expenditure_billion: [120.5, 'Expenditure and Net Lending'],
    total_revenue_incl_aia_billion: [85, 'Total Revenue including A-i-A'],
    grants_billion: [5.5, 'Grants'],
    fiscal_deficit_incl_grants_billion: [30, 'Fiscal Balance including Grants (sign reversed)'],
    total_financing_billion: [30, 'Total Financing'],
    adjustment_to_cash_basis_billion: [0, 'Adjustment to Cash Basis'],
    statistical_discrepancy_billion: [0, 'Statistical Discrepancy'],
    county_transfers_billion: [12.5, 'County Transfers'],
  } as const;
  const qualifications: Record<string, FrameworkMeasureProof> = {};
  for (const [key, [value, cell]] of Object.entries(entries)) {
    qualifications[key] = {
      value_kes: value * 1e9, fiscal_year: budgetFixtureYear,
      basis: key === 'total_revenue_incl_aia_billion' ? 'revenue_including_aia' : 'treasury_fiscal_framework',
      vintage: 'Approved', precision_kes: 100_000_000, source: { ...source, cell },
    };
  }
  const fiscalFramework = {
    ...Object.fromEntries(Object.entries(entries).map(([key, [value]]) => [key, value])),
    basis: 'treasury_fiscal_framework', fiscal_year: budgetFixtureYear, measure_contract_version: 'fiscal-measures-v1',
    precision_kes: 100_000_000, source, measure_qualifications: qualifications,
  };
  const response = { current: { fiscal_year: budgetFixtureYear, fiscal_framework: fiscalFramework } } as FiscalSummaryResponse;
  return { response, source, fiscalFramework, qualifications };
}
