/**
 * Two answers only the Debt page needs, cut down to what it draws. Both routes
 * send far more, and everything read on the server travels inside the page.
 */
import { getCountiesBudget, getNationalBudget, type BudgetSource } from '@/lib/api/budgetRecords';
import { getNationalLoans, type NationalLoan } from '@/lib/api/debt';
import { displayLenderName } from '@/lib/debt/lenderName';
import { evidenceUrl } from '@/lib/evidence/qualification';
import { recordQuery } from '@/lib/react-query/recordsQuery';
import { sharedSpendingYear, type Years } from '@/lib/years';

export type LoanKind = 'home' | 'multilateral' | 'bilateral' | 'commercial';

export interface LoanRow {
  id: string;
  /** As the publisher writes it, such as "Bilateral (Japan)". Search and old links use it. */
  lender: string;
  kind: LoanKind;
  /** Treasury prints the interest on these two for all of them together, in its yearly debt report. */
  treasury: 'bonds' | 'bills' | null;
  left_kes: number | null;
  as_of: string | null;
  rate_pct: number | null;
  /** Null when no publisher gives one. A modelled figure is not a payment, so it is null too. */
  interest_kes: number | null;
  interest_year: string | null;
  interest_link: string | null;
  source: { publisher: string; link: string | null; page: number | null };
}

const KINDS: Record<string, LoanKind> = { external_multilateral: 'multilateral', external_bilateral: 'bilateral', external_commercial: 'commercial' };
const TREASURY: Record<string, LoanRow['treasury']> = { domestic_bonds: 'bonds', domestic_bills: 'bills' };
const finite = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

export function loanRow(loan: NationalLoan, i: number): LoanRow {
  const proof = loan.qualifications?.outstanding;
  const page = proof?.locator && 'page' in proof.locator ? finite(proof.locator.page) : null;
  const url = evidenceUrl(proof?.source_url);
  const paid = loan.annual_service_basis === 'published' ? finite(loan.annual_service_cost) : null;
  return {
    id: String(loan.record_id ?? loan.id ?? `row-${i}`),
    lender: displayLenderName(loan.lender),
    kind: KINDS[loan.lender_type] ?? 'home',
    treasury: TREASURY[loan.lender_type] ?? null,
    left_kes: finite(loan.outstanding_numeric),
    as_of: loan.reporting_date || loan.issue_date || null,
    rate_pct: finite(loan.interest_rate_pct),
    interest_kes: paid,
    interest_year: paid === null ? null : /\b(20\d\d)\b/.exec(loan.annual_service_label ?? '')?.[1] ?? null,
    interest_link: paid === null ? null : evidenceUrl(loan.annual_service_source?.url) ?? null,
    source: { publisher: proof?.publisher ?? '', link: url ? `${url}${page ? `#page=${page}` : ''}` : null, page },
  };
}

async function readLoans(signal?: AbortSignal) {
  const { loans, total_outstanding } = await getNationalLoans(signal);
  // Kenya always has loans. An empty list is a server without its records, so the page asks again.
  if (!loans.length) throw new Error('The loan list came back empty');
  // Biggest first. A loan with no figure goes last, never as a zero.
  return { total_kes: finite(total_outstanding), loans: loans.map(loanRow).sort((a, b) => (b.left_kes ?? -1) - (a.left_kes ?? -1)) };
}

/** `kes` is null when the report gives no sum. `why` then says so in its own words. */
export interface UnpaidBills { kes: number | null; as_of: string | null; why: string | null; source: BudgetSource | null }

async function readUnpaidBills(year: string, signal?: AbortSignal) {
  const [nation, all] = await Promise.all([getNationalBudget({ year }, signal), getCountiesBudget({ year }, signal)]);
  const national = nation.unpaid_bills;
  const { total_kes, absent_reason, source } = all.all_counties.unpaid_bills;
  const biggest = all.counties.reduce<{ name: string; kes: number } | null>((most, county) => {
    const kes = county.unpaid_bills.total_kes;
    return kes !== null && kes > (most?.kes ?? 0) ? { name: county.name, kes } : most;
  }, null);
  return {
    national: { kes: national.total_kes, as_of: national.as_of, why: national.absent_reason, source: national.source } satisfies UnpaidBills,
    counties: { kes: total_kes, as_of: source.as_of, why: absent_reason, source, biggest } satisfies UnpaidBills & { biggest: typeof biggest },
  };
}

export type Loans = Awaited<ReturnType<typeof readLoans>>;
export type Unpaid = Awaited<ReturnType<typeof readUnpaidBills>>;

export const debtPageQueries = {
  loans: () => recordQuery(['debt', 'page', 'loans'], readLoans),
  /** For the last full year both reports cover, so the two sums are for one date. */
  unpaid: (years: Years) => {
    const year = sharedSpendingYear(years);
    return recordQuery(['debt', 'page', 'unpaid-bills', year], signal => readUnpaidBills(year, signal));
  },
};
