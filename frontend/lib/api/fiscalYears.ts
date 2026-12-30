/**
 * Treasury's budget totals for each year. `*_kes` is whole shillings. The
 * server sends the printed figure and pages round it. Null means no figure.
 */
import { readRecord, yearInAddress } from './records';
import { listOf, maybe, number, object, oneOf, orNull, text, type Of } from './shape';

const PATH = '/fiscal/years';

/** `early` is a figure that may still change. */
export const figureStatus = oneOf('early', 'final', 'planned');

/** `page` is the PDF page and `link` opens it. When `kept_because` is a sentence, show it and `last_read_on`. */
export const publisherSource = object({
  publisher: text, title: text, page: orNull(number), url: text, link: text, as_of: orNull(text), last_read_on: text, kept_because: orNull(text),
});

export const PEOPLE_SHARE = {
  per_person_kes: number, per_household_kes: number, population: number, population_year: number, household_size: number, household_size_year: number,
  sources: object({ people: publisherSource, household: publisherSource }),
};

const years = object({
  years: listOf(object({ year: text, path: text, status: figureStatus })),
  /** "Raised" leaves out ministry fees and grants. */
  raised_and_borrowed: listOf(object({ year: text, status: figureStatus, raised_kes: number, borrowed_kes: number, sources: listOf(publisherSource) })),
  raised_basis: text,
});

/** `of_100` is exact to one decimal, so whole numbers may not add up to 100. */
const PART = { name: text, amount_kes: number, of_100: number };

const year = object({
  year: text, status: figureStatus,
  spending: object({
    amount_kes: number, basis: text, target_kes: orNull(number), target_kes_absent_reason: orNull(text), below_target_kes: orNull(number),
    unexplained_kes: orNull(number), timing_kes: orNull(number),
  }),
  with_old_loans: orNull(object({ amount_kes: number, basis: text, sources: listOf(publisherSource) })),
  with_old_loans_absent_reason: orNull(text),
  comes_from: listOf(object({ key: oneOf('taxes', 'fees', 'other', 'borrowing'), ...PART })),
  fees_and_other_income_kes: number, grants_kes: number,
  goes_to: listOf(object({ key: oneOf('interest', 'running_costs', 'development', 'counties', 'contingency'), ...PART })),
  borrowing: object({ domestic_kes: number, external_kes: number }),
  share: object(PEOPLE_SHARE),
  taxes: object({
    status: figureStatus, rows: listOf(object({ key: oneOf('income', 'vat', 'excise', 'imports', 'other'), ...PART })),
    total_kes: number, paye_kes: orNull(number), paye_kes_absent_reason: orNull(text),
  }),
  prices: object({ rate_pct: number, from_month: text, to_month: text, thousand_becomes: number, source: publisherSource }),
  growth: object({ pct: number, year: number, source: publisherSource }),
  /** The plan has `main`. Past years have the others. */
  sources: object({
    main: maybe(publisherSource), income: maybe(publisherSource), spending: maybe(publisherSource),
    borrowing: maybe(publisherSource), target: maybe(publisherSource),
  }),
});

export type FigureStatus = Of<typeof figureStatus>;
export type PublisherSource = Of<typeof publisherSource>;
export type FiscalYears = Of<typeof years>;
export type FiscalYear = Of<typeof year>;

/** The year menu, and what was raised and borrowed each year. */
export const getFiscalYears = (signal?: AbortSignal) => readRecord(PATH, years, undefined, signal);

/** One year: `2026-27`, or `2026/27`. */
export const getFiscalYear = (which: string, signal?: AbortSignal) =>
  readRecord(`${PATH}/${encodeURIComponent(yearInAddress(which))}`, year, undefined, signal);
