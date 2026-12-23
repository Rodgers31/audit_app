/** What Kenya owes, to whom, and what paying it back costs. `*_kes` is whole shillings. Null means no figure. */
import { figureStatus as status, PEOPLE_SHARE, publisherSource as source } from './fiscalYears';
import { readRecord } from './records';
import { listOf, maybe, number, object, oneOf, orNull, text, yesNo, type Of } from './shape';

const PATH = '/debt/records';

const overview = object({
  total: object({
    amount_kes: number, domestic_kes: number, external_kes: number, domestic_pct: number, external_pct: number,
    nominal_pct_of_economy: number, as_of: text, status, source,
  }),
  limit: object({
    kenya_pct: number, limit_pct: number, limit_with_margin_pct: number, above_limit: yesNo, above_margin: yesNo, basis: text,
    as_of: text, status, sources: object({ kenya: source, limit: source, margin: source }),
  }),
  risk: object({ level: oneOf('low', 'moderate', 'high', 'in_debt_distress'), assessed_on: text, source }),
  share: object({
    ...PEOPLE_SHARE,
    then: object({ per_person_kes: number, as_of: text, population: number, population_year: number, source }), times_then: number,
  }),
  growth: object({
    per_person_added_kes: number, from: text, to: text, per_day_kes: number, month: text, months_of_economy: number,
    sources: object({ month: source, year: source }),
  }),
  interest: object({ year: text, status, bonds_kes: number, bills_kes: number, source }),
  /** For `loan_list` the amount is null: read `total_outstanding` from the loan list itself. */
  other_totals: listOf(object({
    key: text, amount_kes: orNull(number), amount_kes_absent_reason: maybe(orNull(text)), as_of: orNull(text), why: text, source: orNull(source),
  })),
});

const side = object({
  /** As Treasury prints it. Its own rows can miss this by up to KES 10,000. */
  total_kes: number,
  groups: listOf(object({ key: text, amount_kes: number, lenders: listOf(text) })),
  lenders: listOf(object({
    key: text, name: text, kind: oneOf('domestic', 'country', 'organisation', 'commercial'), amount_kes: number,
    /** A loan Kenya promised to cover for someone else */
    guaranteed: yesNo,
  })),
});
const lenders = object({ total_kes: number, as_of: text, status, home: side, abroad: side, source });

const PAID = { year: text, status, total_kes: number, interest_kes: number, principal_kes: number };
const payments = object({
  years: listOf(object({
    ...PAID, domestic_interest_kes: number, domestic_principal_kes: number, external_interest_kes: number, external_principal_kes: number,
    revenue_kes: number, pct_of_revenue: number, left_of_100: number,
  })),
  /** Treasury's own footnote. Print it. */
  note: text, revenue_basis: text, sources: object({ table: source, revenue_and_note: source }),
  /** Counts Treasury bills, which the years don't. Never draw it beside them. */
  planned: object({ ...PAID, comparable_with_years: yesNo, why_not_comparable: orNull(text), sources: listOf(source) }),
});

const bondYears = listOf(object({ year: number, amount_kes: number, bonds: number }));
const bonds = object({
  /** By the year the last payment is due. `printed_years` is the same by the year in Treasury's column. */
  years: bondYears, largest_years: listOf(number), printed_years: bondYears, printed_largest_years: listOf(number),
  total_kes: number, bond_count: number,
  corrections: listOf(object({ issue: text, amount_kes: number, printed_year: number, last_payment_year: number, why: text, source })),
  planned_by_budget_year: listOf(object({ year: text, amount_kes: number })),
  table_date: orNull(text), table_date_absent_reason: orNull(text), coverage_note: text, sources: listOf(source),
});

const history = object({
  /** On 30 June each year. */
  points: listOf(object({ year: number, as_of: text, status, domestic_kes: number, external_kes: number, total_kes: number, source })),
  change: object({ from_year: number, to_year: number, amount_kes: number, pct: number }), times_first: number,
  economy_share: object({ points: listOf(object({ year: number, pct: number })), basis: text, note: text, source }),
});

export type DebtOverview = Of<typeof overview>;
export type DebtLenders = Of<typeof lenders>;
export type DebtPayments = Of<typeof payments>;
export type DebtBonds = Of<typeof bonds>;
export type DebtHistory = Of<typeof history>;

export const getDebtOverview = (signal?: AbortSignal) => readRecord(PATH, overview, undefined, signal);
export const getDebtLenders = (signal?: AbortSignal) => readRecord(`${PATH}/lenders`, lenders, undefined, signal);
export const getDebtPayments = (signal?: AbortSignal) => readRecord(`${PATH}/payments`, payments, undefined, signal);
export const getDebtBonds = (signal?: AbortSignal) => readRecord(`${PATH}/bonds`, bonds, undefined, signal);
export const getDebtHistory = (signal?: AbortSignal) => readRecord(`${PATH}/history`, history, undefined, signal);
