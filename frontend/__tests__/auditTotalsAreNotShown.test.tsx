/** Audit amounts are not added up. Every page that showed a total must say so or show a gap, never a zero. */
import { render, screen } from '@testing-library/react';
import AccountabilityTab from '@/app/counties/[id]/tabs/AccountabilityTab';
import AuditTab from '@/app/counties/[id]/tabs/AuditTab';
import CountySpendingList from '@/components/transparency/CountySpendingList';
import MoneyFlowOverview from '@/components/transparency/MoneyFlowOverview';
import { LangProvider } from '@/lib/i18n/LangProvider';
import type { AccountabilityScorecard, CountyComprehensive } from '@/types';

let mockScorecard: Record<string, unknown>;
jest.mock('@/lib/react-query/useCounties', () => ({
  useCountyAccountability: () => ({ data: mockScorecard, isLoading: false, error: null }),
}));
jest.mock('@/app/counties/CountyAuditRecord', () => ({ CountyScoreStanding: () => null }));

const NOT_ADDED_UP = 'audit_amounts_are_not_added_up';
const scorecard: Partial<Record<keyof AccountabilityScorecard, unknown>> & Record<string, unknown> = {
  county_id: '047', county_name: 'Nairobi', audit_opinion_history: [], audit_severity_history: [],
  total_flagged_amount: null, total_flagged_amount_reason: NOT_ADDED_UP,
  flagged_periods: ['FY2024/25'], flagged_budget_period: null, flagged_pct_of_budget: null,
  budget_period: 'FY2025/26', budget_allocation: 43_000_000_000, total_findings: 272,
  critical_findings: 0, warning_findings: 200, recurring_findings_count: 3,
  unresolved_findings_count: null, absorption_rate: 0.7, accountability_grade: 'C',
  accountability_score: 62, evidence_basis: 'publishable_findings', withheld: { count: 0, reason: null },
  grade_factors: [],
  peer_comparison: {
    region: 'Nairobi', region_avg_flagged_amount: null, region_avg_grade: null,
    population_bracket: '>2M', population_bracket_avg: null, absent_reason: NOT_ADDED_UP,
  },
};

const show = (node: React.ReactNode) => render(<LangProvider>{node}</LangProvider>);
const noMadeUpMoney = (container: HTMLElement) =>
  expect(container.textContent).not.toMatch(/KES\s*0(\D|$)|NaN|undefined/);

afterEach(() => localStorage.clear());

describe('the Total Flagged tile', () => {
  const tile = () => screen.getByText('Total Flagged').parentElement!.parentElement!;

  it('says there is no total, and why', () => {
    mockScorecard = scorecard;
    const { container } = show(<AccountabilityTab data={{ id: '047' } as CountyComprehensive} />);
    expect(tile()).toHaveTextContent('No total');
    expect(tile()).toHaveTextContent('We don’t add up audit amounts');
    expect(container.textContent).not.toMatch(/Not yet published|No sourced finding carries an amount/);
    noMadeUpMoney(container);
  });

  it('gives the same reason when some findings were held back, as in Nairobi', () => {
    mockScorecard = { ...scorecard, withheld: { count: 2, reason: 'publication_requirements_not_met' } };
    show(<AccountabilityTab data={{ id: '047' } as CountyComprehensive} />);
    expect(tile()).toHaveTextContent('No total');
    expect(tile()).toHaveTextContent('We don’t add up audit amounts');
    expect(tile()).not.toHaveTextContent('did not meet publication requirements');
  });

  it('says it in Kiswahili too', () => {
    localStorage.setItem('auditgava-lang', 'sw');
    mockScorecard = scorecard;
    const { container } = show(<AccountabilityTab data={{ id: '047' } as CountyComprehensive} />);
    expect(container).toHaveTextContent('Hakuna jumla');
    expect(container).toHaveTextContent('Hatujumlishi kiasi cha ukaguzi');
    expect(container).not.toHaveTextContent('We don’t add up');
  });
});

it('the comparison rows say why there is nothing to compare', () => {
  mockScorecard = scorecard;
  const { container } = show(<AccountabilityTab data={{ id: '047' } as CountyComprehensive} />);
  expect(screen.getAllByText('We don’t add up audit amounts, so there is nothing to compare')).toHaveLength(2);
  expect(container).not.toHaveTextContent('Not enough sourced data');
});

it('a missing spending rate is not called a missing total', () => {
  show(<MoneyFlowOverview fiscalYear='2024/25' projected={false}
    insights={{ allocated: 100, spent: null, flagged: null, gap: null, unspentPct: null, efficiency: null }} />);
  expect(screen.getAllByText('No total')).toHaveLength(1);
  expect(screen.getByText('We don’t add up audit amounts. Read the findings one by one.')).toBeInTheDocument();
});

it('the county audit tab shows a gap where the total was', () => {
  const data = {
    id: '047', name: 'Nairobi', missing_funds: { cases: [], total_amount: null },
    audit: {
      ingested: true, entity_id: 1, findings_count: 1, total_amount_involved: null,
      total_amount_involved_reason: NOT_ADDED_UP, period_labels: ['FY2024/25'],
      amount_coverage: { status: 'unavailable', reason: NOT_ADDED_UP, total_findings: 1,
        findings_with_amount: 1, findings_without_amount: 0, findings_with_invalid_amount: 0, withheld_findings: 0 },
      by_severity: { critical: 0, warning: 1, info: 0 }, by_category: {},
      findings: [{ id: 1, severity: 'warning', finding: 'Late bills', description: 'Late bills', category: 'x',
        status: null, reference: 'r', source: null, amount_involved: null }],
    },
  } as unknown as CountyComprehensive;
  const { container } = show(<AuditTab data={data} />);
  expect(screen.getByText('We don’t add up audit amounts')).toBeInTheDocument();
  expect(container).not.toHaveTextContent('The total adds up');
  noMadeUpMoney(container);
});

it('the money pages show a gap where the total was', () => {
  const coverage = { status: 'unavailable', reason: NOT_ADDED_UP, total_findings: 9, findings_with_amount: 3,
    findings_without_amount: 6, findings_with_invalid_amount: 0, withheld_findings: 0 };
  const overview = show(
    <MoneyFlowOverview fiscalYear='2024/25' projected={false}
      insights={{ allocated: 100, spent: 80, flagged: null, audit_amount_coverage: coverage, gap: 20,
        unspentPct: 20, efficiency: 80 } as unknown as React.ComponentProps<typeof MoneyFlowOverview>['insights']} />
  );
  noMadeUpMoney(overview.container);
  overview.unmount();
  const props = {
    rows: [{ county_id: '1', county_name: 'Nairobi', efficiency_score: 80, flagged_amount: null,
      audit_amount_coverage: coverage, total_gap: 20, allocated: 100, spent: 80, rank: 1 }],
    fiscalYear: '2024/25', countiesWithData: 1, distribution: [], distributionNational: null,
    nationalEfficiency: 80, nationalAllocated: 100, projected: false, loading: false, error: null,
    auditUnavailable: true, search: '', onSearch: jest.fn(), sortKey: 'efficiency', reversed: false,
    onSort: jest.fn(), onReverse: jest.fn(),
  } as unknown as React.ComponentProps<typeof CountySpendingList>;
  noMadeUpMoney(show(<CountySpendingList {...props} />).container);
});
