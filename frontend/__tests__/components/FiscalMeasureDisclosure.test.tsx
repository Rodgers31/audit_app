import { render, screen, within } from '@testing-library/react';
import FiscalMeasureDisclosure from '@/components/budget/FiscalMeasureDisclosure';
import BudgetFlowHero from '@/components/budget/BudgetFlowHero';
import type { TreasuryPlanEdition } from '@/lib/api/fiscal';
import { LangProvider } from '@/lib/i18n/LangProvider';

jest.mock('framer-motion', () => ({ motion: new Proxy({}, { get: () => ({ children, initial, animate, whileInView, viewport, transition, ...props }: any) => <div {...props}>{children}</div> }) }));

test('withheld revenue and debt service are explained without invented zero', () => {
  render(<FiscalMeasureDisclosure absentReasons={{ total_revenue: 'measure_source_unconfirmed', debt_service_cost: 'measure_source_unconfirmed' }} />);
  expect(screen.getByText(/Ordinary revenue, excluding A-i-A and grants: withheld/)).toBeInTheDocument();
  expect(screen.getByText(/Debt service, interest and principal: withheld/)).toBeInTheDocument();
  expect(screen.queryByText(/KES 0/)).not.toBeInTheDocument();
});

test('qualified positive control shows the source, vintage and printed precision', () => {
  render(<FiscalMeasureDisclosure qualifications={{ total_revenue: {
    value_kes: 2041119000000, fiscal_year: 'FY 2022/23', basis: 'ordinary_revenue_excl_aia',
    vintage: 'Preliminary', precision_kes: 1000000,
    source: { title: 'APDMR September 2023', url: 'https://www.treasury.go.ke/source.pdf', page: 'Table 4.1-1, PDF p.37', sha256: 'a'.repeat(64) },
  } }} />);
  expect(screen.getByText(/Preliminary; printed precision KES 1,000,000/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /APDMR September 2023/ })).toHaveAttribute('href', 'https://www.treasury.go.ke/source.pdf');
});

const approvedPlan = {
  stage: 'original_approved', basis: 'cob_gross', unit: 'KES',
  gross_budget_kes: 4690569079605, planned_debt_service_kes: 1901389947018,
  document_date: '2026-04', document_date_precision: 'month',
  locator: { voted: 11, cfs: 902 },
  source: { title: 'Programme Based Budget', url: 'https://www.treasury.go.ke/programme-budget.pdf' },
} satisfies TreasuryPlanEdition;

const frameworkCells = { expenditure: 4785200000000, interest: 1130000000000 };
const frameworkPlan = {
  stage: 'framework_budget', unit: 'KES', cells_kes: frameworkCells,
  document_date: '2026-04-30', document_date_precision: 'day', locator: { page: 63 },
  source: { title: 'Budget Summary', url: 'https://www.treasury.go.ke/budget-summary.pdf' },
} satisfies TreasuryPlanEdition;

test.each([
  ['en', 'Document date', 'April', 'Planned debt service'],
  ['sw', 'Tarehe ya hati', 'Aprili', 'Malipo ya deni yaliyopangwa'],
  ['plain', 'Document date', 'April', 'Planned loan repayments and interest'],
])('shows native plan details at their source precision in %s', (lang, dateLabel, month, debtLabel) => {
  window.localStorage.setItem('auditgava-lang', lang);
  render(<LangProvider><FiscalMeasureDisclosure plans={[approvedPlan, frameworkPlan]} /></LangProvider>);
  window.localStorage.removeItem('auditgava-lang');

  const [approved, framework] = screen.getAllByRole('listitem', { hidden: true });
  expect(within(approved).getByText(`${dateLabel}: ${month} 2026`, { exact: true })).toBeInTheDocument();
  expect(within(approved).getByText(`${debtLabel}: KES 1,901,389,947,018`, { exact: true })).toBeInTheDocument();
  expect(within(framework).getByText(`${dateLabel}: 30 ${month} 2026`, { exact: true })).toBeInTheDocument();
  expect(within(framework).queryByText(new RegExp(debtLabel))).not.toBeInTheDocument();
  expect(within(approved).getAllByRole('link', { hidden: true }).map(link => link.getAttribute('href'))).toEqual([
    `${approvedPlan.source.url}#page=11`, `${approvedPlan.source.url}#page=902`,
  ]);
  expect(within(framework).getByRole('link', { hidden: true })).toHaveAttribute('href', `${frameworkPlan.source.url}#page=63`);
});

test('keeps edition figures and citations when native plan details are absent or unqualified', () => {
  render(<FiscalMeasureDisclosure plans={[
    { ...approvedPlan, planned_debt_service_kes: null, document_date_precision: null },
    { ...approvedPlan, stage: 'supplementary_i', unit: null, document_date: '2026-04-31', document_date_precision: 'day' },
    { ...frameworkPlan, document_date: null },
  ]} absentReasons={{ debt_service_cost: 'measure_source_unconfirmed' }} />);

  expect(screen.getByText(/Original approved gross budget · KES 4,690,569,079,605/)).toBeInTheDocument();
  expect(screen.getByText(/Supplementary I gross budget · KES 4,690,569,079,605/)).toBeInTheDocument();
  expect(screen.getByText(/Fiscal framework plan for expenditure and net lending · KES 4,785,200,000,000/)).toBeInTheDocument();
  expect(screen.getAllByRole('link', { hidden: true })).toHaveLength(5);
  expect(screen.getByText(/Debt service, interest and principal: withheld/)).toBeInTheDocument();
  expect(screen.queryByText(/Document date:|Planned debt service|KES 1,901,389,947,018|KES 0/)).not.toBeInTheDocument();
});

test('hero preserves a withheld ratio even when raw numerator and denominator exist', () => {
  const { container } = render(<BudgetFlowHero data={{ fiscal_year: 'FY 2022/23', total_revenue: 2041.119, debt_service_cost: 1201.033, debt_service_per_shilling: null }} />);
  expect(container.textContent).not.toContain('58.8');
  expect(container.textContent).not.toMatch(/KES\s+59/);
  expect(container.textContent).toContain('compatible source evidence unconfirmed');
  expect(container.textContent).toContain('Approved budget for FY 2022/23 withheld');
});


test('debt chart and headline retain an explicitly withheld server ratio', () => {
  const { buildDebtServiceSeries } = require('@/lib/debt/debtServiceSeries');
  const { computeRevenueAllocation } = require('@/lib/debt/revenueAllocation');
  const row = { fiscal_year: 'FY 2026/27', debt_service_cost: 2315.9, total_revenue: 2985.7, debt_service_per_shilling: null };
  expect(buildDebtServiceSeries([row])[0].ratio).toBeNull();
  expect(computeRevenueAllocation(row)).toBeNull();
});
