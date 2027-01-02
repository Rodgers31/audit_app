/**
 * The Controller of Budget's figures, by county and by ministry.
 *
 * `*_kes` is whole shillings and `*_pct` is per cent. Null means no figure, and
 * the nearest `absent_reason` is a sentence to print as it is. A real nil is 0.
 */
import { readRecord, yearInAddress } from './records';
import { listOf, maybe, needsReason, number, object, oneOf, orNull, text, yesNo, type Of, type Shape } from './shape';

const PATH = '/budget-records';
const reason = orNull(text);
const money = orNull(number);

/** `page` is the PDF page, and `link` opens it. */
const source = object({
  publisher: text, title: text, table: orNull(text), page: orNull(number), url: text, link: text,
  published_on: orNull(text), as_of: orNull(text), sha256: orNull(text),
});

/** Part of a year, by its name in the address and in the answer. */
const PARTS = ['first-3-months', 'first-6-months', 'first-9-months'] as const;
export type YearPart = typeof PARTS[number];

const PERIOD = {
  year: text, part: orNull(oneOf(...PARTS)), label: text, covers_from: text, covers_to: text, is_full_year: yesNo,
};
const period = object(PERIOD);
/** `published_on` is a day, only a month (`2026-05`), or null when the report doesn't say. */
const reportPeriod = object({ ...PERIOD, published_on: orNull(text), title: text, url: text });

const periods = object({
  counties: listOf(reportPeriod), national: listOf(reportPeriod), default_county_year: text,
  /** The years our pages show first. Read with `yearsFrom`: an older server doesn't send them. */
  years: (value: unknown) => value,
  earlier_national_totals: listOf(object({ year: text, amount_kes: number, stage: orNull(text), stage_absent_reason: reason, source })),
});

const SPENT = { given_kes: number, spent_kes: number, spent_pct: orNull(number) };
const aimed = object({ aim_kes: money, raised_kes: money });
const AGES = { under_1_year_kes: money, from_1_to_2_years_kes: money, from_2_to_3_years_kes: money, over_3_years_kes: money, absent_reason: reason };

/** The blocks that one county and the line for all counties share. */
const BLOCKS = {
  spending: object({
    ...SPENT, not_spent_kes: number, spent_pct_printed: orNull(number),
    building: object({ ...SPENT, share_of_budget_pct: orNull(number) }), salaries_and_running_costs: object(SPENT),
    salaries_kes: money, running_costs_kes: money, source, kinds_source: source,
  }),
  own_income: object({
    aim_kes: money, raised_kes: money, raised_pct: orNull(number), fees_and_taxes: aimed, hospital_fees: aimed,
    /** True when bills that were sent count as well as cash, so it can be more than the cash in `money_in`. */
    counts_bills_sent: yesNo, source,
  }),
  /** What was owed on `source.as_of`. Never add two dates together. */
  unpaid_bills: object({
    total_kes: money, executive_kes: money, assembly_kes: money, share_of_budget_pct: orNull(number),
    absent_reason: reason, assembly_absent_reason: reason, source,
  }),
  unpaid_bills_by_age: object({
    ...AGES, aged_kes: money, no_age_given_kes: money,
    executive: orNull(object({ ...AGES, total_kes: money, source })), assembly: orNull(object({ ...AGES, total_kes: money, source })),
    /** 2024/25 only, when the report doesn't split the two. */
    executive_and_assembly_together: orNull(object({ ...AGES, source })),
  }),
  money_in: object({
    from_national_kes: money, raised_here_kes: money, grants_kes: money, left_from_last_year_kes: money, other_kes: money,
    total_kes: money, never_came_kes: money, absent_reason: reason, source: orNull(source),
  }),
  stopped_projects: object({
    projects: orNull(number), cost_kes: money, paid_kes: money, absent_reason: reason, projects_absent_reason: maybe(reason),
    reported_by: maybe(text), source: orNull(source),
  }),
  people: object({ people: number, people_counted_in: number, budget_per_person_kes: money, source }),
};

/** Show a note beside the figure it is about. */
const notes = listOf(object({ about: text, text, source }));
const MARK = { value: number, set_by: text, is_legal_target: yesNo, applies: yesNo, why_not: reason };

const counties = object({
  period, all_counties: object(BLOCKS), counties: listOf(object({ id: text, name: text, ...BLOCKS, notes })),
  /** When `applies` is false, draw no mark, no pass or fail colors and no count. */
  spending_mark: object({ ...MARK, counties_below: orNull(listOf(text)) }),
  report_disagrees_with_itself: listOf(object({ column: text, rows_minus_total: number })),
});

const HAND_READ = { quotes: listOf(text), source };
const county = object({
  period, id: text, name: text, ...BLOCKS, notes, spending_mark: object(MARK),
  income_streams: object({
    groups: listOf(object({
      key: text, name: orNull(text), aim_kes: money, received_kes: money, absent_reason: reason,
      streams: listOf(object({ name: text, printed_name: text, aim_kes: money, received_kes: money, received_pct: orNull(number), source })),
      source,
    })),
    absent_reason: reason,
  }),
  owed_to_county: object({
    total_kes: money, absent_reason: reason, source: orNull(source),
    lines: listOf(object({ name: text, printed_name: text, amount_kes: number })), lines_absent_reason: reason,
    everything_else_kes: money, lines_source: orNull(source),
  }),
  read_by_hand: object({
    salaries: orNull(object({
      months_paid: number, months_in_year: number, paid_from: text, paid_to: text, months_unpaid: listOf(text), owed_kes: number, ...HAND_READ,
    })),
    overdraft: orNull(object({ amount_kes: number, lender: text, used_for: text, ...HAND_READ })),
    other_spending: orNull(object({ total_kes: number, not_explained_kes: number, ...HAND_READ })),
    travel: orNull(object({
      inside_kenya_kes: number, abroad_kes: number, ...HAND_READ,
      trips: listOf(object({ people: number, place: text, amount_kes: number, purpose: text, printed_dates: text, note: orNull(text) })),
    })),
    absent_reason: reason,
  }),
});

const stages = object({
  stages: listOf(object({ stage: text, name: text, amount_kes: number })), change_kes: money, counts_old_loans_repaid: maybe(yesNo),
  rounded_by_the_report: maybe(yesNo), quotes: maybe(listOf(text)), source: orNull(source), absent_reason: maybe(reason),
});
/** The stages and their amounts, or none of them and why. */
const budgetStages: Shape<Of<typeof stages>> = (value, at) => {
  const found = stages(value, at);
  if (found.stages.length) {
    number(found.change_kes, `${at}.change_kes`);
    source(found.source, `${at}.source`);
  } else needsReason(at, null, found.absent_reason ?? null);
  return found;
};

const national = object({
  period, ministries: object({ ...SPENT, source }),
  groups: listOf(object({
    id: text, name: text, ...SPENT, building: object(SPENT), salaries_and_running_costs: object(SPENT),
    parts: listOf(object({
      name: text, ...SPENT, offices: listOf(text), one_line_of_the_office: orNull(text), worked_out: orNull(text), pages: listOf(number), source,
    })),
    offices: listOf(object({ name: text, ...SPENT, note: orNull(text), /** The note's own page. An older server doesn't send it. */ note_source: maybe(orNull(source)), source })),
    offices_minus_group: object({ given_kes: number, spent_kes: number }),
    promises: listOf(object({
      name: text, printed_name: text, unit: text, promised: number, delivered: orNull(number), delivered_printed: text,
      delivered_absent_reason: reason, delivered_pct: orNull(number), builds_up_over_the_year: yesNo, show_quarter_line: yesNo, source,
    })),
    promises_absent_reason: reason, source,
  })),
  budget_stages: budgetStages,
  /** The national government's own. */
  unpaid_bills: object({
    total_kes: money, ministries_kes: money, state_companies_kes: money, year_before_kes: money, as_of: orNull(text),
    absent_reason: reason, source: orNull(source),
  }),
});

export type BudgetSource = Of<typeof source>;
export type BudgetPeriod = Of<typeof period>;
export type BudgetPeriods = Of<typeof periods>;
export type CountiesBudget = Of<typeof counties>;
export type CountyBudgetRow = CountiesBudget['counties'][number];
export type CountyBudget = Of<typeof county>;
export type NationalBudget = Of<typeof national>;
export type MinistryBudgetGroup = NationalBudget['groups'][number];

export interface BudgetYear {
  /** `2025-26`, or `2025/26` */
  year: string;
  /** Part of a year is never sent as a year, so a year that isn't over needs this. Print `period.label` beside the figures. */
  part?: YearPart;
}
const asked = ({ year, part }: BudgetYear) => ({ year: yearInAddress(year), part });

/** The years, and parts of years, that can be asked for. */
export const getBudgetPeriods = (signal?: AbortSignal) => readRecord(`${PATH}/periods`, periods, undefined, signal);

export const getCountiesBudget = (when: BudgetYear, signal?: AbortSignal) => readRecord(`${PATH}/counties`, counties, asked(when), signal);

export const getCountyBudget = (id: string, when: BudgetYear, signal?: AbortSignal) =>
  readRecord(`${PATH}/counties/${encodeURIComponent(id)}`, county, asked(when), signal);

export const getNationalBudget = (when: BudgetYear, signal?: AbortSignal) => readRecord(`${PATH}/national`, national, asked(when), signal);
