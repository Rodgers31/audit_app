/**
 * What Home reads. The server and the page are given the same queries, so the
 * page arrives with its figures and reads nothing twice.
 *
 * The routes send far more than Home shows (342 KB for the counties' budgets),
 * so each answer is cut down here before it goes into the page.
 */
import { getCountyVerdicts, getDailyWords, getFindingCounts, getFindings, type AuditFinding, type AuditVerdict } from '@/lib/api/auditRecords';
import { getBudgetPeriods, getCountiesBudget } from '@/lib/api/budgetRecords';
import { getDebtHistory, getDebtLenders, getDebtOverview, getDebtPayments } from '@/lib/api/debtRecords';
import { getFiscalYear } from '@/lib/api/fiscalYears';
import { readRecord } from '@/lib/api/records';
import { listOf, maybe, object, oneOf, orNull, text } from '@/lib/api/shape';
import { normalizeCountyName } from '@/lib/counties/regions';
import { debtRecordQueries } from '@/lib/react-query/useDebtRecords';
import { fiscalYearQueries } from '@/lib/react-query/useFiscalYears';
import { budgetRecordQueries } from '@/lib/react-query/useBudgetRecords';
import type { Years } from '@/lib/years';
import { recordQuery } from '@/lib/react-query/recordsQuery';

/** The county the page opens on, as drawn. */
export const FIRST_COUNTY = 'nairobi';

/** Runs at most this many at once. The server refuses a sixth request from one reader. */
export function atMost(limit: number) {
  let open = 0;
  const waiting: (() => void)[] = [];
  return async <T>(read: () => Promise<T>): Promise<T> => {
    if (open >= limit) await new Promise<void>(resolve => waiting.push(resolve));
    else open += 1;
    try {
      return await read();
    } finally {
      // The next one takes this place, so the count only falls when nobody waits.
      const next = waiting.shift();
      if (next) next(); else open -= 1;
    }
  };
}
const five = atMost(5);

export interface HomeCounty {
  id: string; name: string;
  given: number; spent: number; rest: number; spentPct: number | null;
  owed: number | null; owedPct: number | null; owedReason: string | null;
  people: number; counted: number;
}

export async function readCountyBudgets(year: string, signal?: AbortSignal) {
  const answer = await getCountiesBudget({ year }, signal);
  const { spending, unpaid_bills: bills } = answer.all_counties;
  return {
    year: answer.period.label, until: answer.period.covers_to,
    mark: answer.spending_mark.applies ? answer.spending_mark.value : null,
    spentSource: { page: spending.source.page, link: spending.source.link },
    billsSource: { page: bills.source.page, link: bills.source.link, asOf: bills.source.as_of ?? answer.period.covers_to },
    counties: answer.counties.map((county): HomeCounty => ({
      id: county.id, name: county.name,
      given: county.spending.given_kes, spent: county.spending.spent_kes, rest: county.spending.not_spent_kes, spentPct: county.spending.spent_pct,
      owed: county.unpaid_bills.total_kes, owedPct: county.unpaid_bills.share_of_budget_pct, owedReason: county.unpaid_bills.absent_reason,
      people: county.people.people, counted: county.people.people_counted_in,
    })),
  };
}

export async function readVerdicts(signal?: AbortSignal) {
  const answer = await getCountyVerdicts({}, signal);
  const newest = answer.years[0];
  const rows = answer.places.map(place => ({ id: place.key, row: place.verdicts.find(verdict => verdict.year === newest.year) }));
  const pages = rows.map(({ row }) => row?.report.page).filter((page): page is number => typeof page === 'number');
  const first = pages.length ? Math.min(...pages) : null;
  return {
    year: newest.year, counts: newest.counts,
    pages: first === null ? null : { from: first, to: Math.max(...pages) },
    link: rows.find(({ row }) => row?.report.page === first)?.row?.report.url ?? null,
    of: Object.fromEntries(rows.map(({ id, row }) => [id, row?.verdict ?? null])) as Record<string, AuditVerdict | null>,
  };
}

export async function readCounts(signal?: AbortSignal) {
  const answer = await getFindingCounts({ scope: 'county' }, signal);
  return {
    absent: answer.counts === null,
    of: Object.fromEntries(answer.places.map(place => [place.key, {
      total: place.counts.total, serious: place.counts.serious,
      /** Oldest first, as drawn. */
      years: place.years.map(({ year, serious, warning, note }) => ({ year, serious, warning, note })).sort((a, b) => a.year.localeCompare(b.year)),
    }])),
  };
}

const LETTERS = ['A', 'B', 'C', 'D', 'F'] as const;
export type HomeLetter = typeof LETTERS[number];
const letter = maybe(orNull(oneOf(...LETTERS)));
type Letters = Record<string, HomeLetter>;
const lettersOf = (rows: { name: string; letter: HomeLetter | null | undefined }[]): Letters =>
  Object.fromEntries(rows.flatMap(row => row.letter ? [[normalizeCountyName(row.name), row.letter]] : []));

const moneyScores = listOf(object({ name: text, financial_health: maybe(orNull(object({ letter }))) }));
const auditScores = object({ counties: listOf(object({ county_name: text, grade: letter })) });

/** The money score's letter. Only today's county route sends it. */
export const readMoneyLetters = async (signal?: AbortSignal) =>
  lettersOf((await readRecord('/counties', moneyScores, undefined, signal)).map(row => ({ name: row.name, letter: row.financial_health?.letter })));
export const readAuditLetters = async (signal?: AbortSignal) =>
  lettersOf((await readRecord('/counties/accountability/comparison', auditScores, undefined, signal)).counties.map(row => ({ name: row.county_name, letter: row.grade })));
export const letterFor = (letters: Letters | undefined, name: string) => letters?.[normalizeCountyName(name)] ?? null;

/** A card shows the auditor's key words. The whole text is only kept when there are none. */
const forCard = (finding: AuditFinding): AuditFinding => ({
  ...finding, text: finding.plain?.quote ? '' : finding.text.slice(0, 600),
  plain: finding.plain && { ...finding.plain, happened: '', second: null, answer: null, parts: null },
});

export type CardLevel = 'serious' | 'warning';
/** Serious ones first. With fewer than two of those, the biggest warnings. */
export const levelFor = (serious: number): CardLevel => serious >= 2 ? 'serious' : 'warning';

const PAIRS = 5;
const ROUNDS = 10;
/** One checked finding of the day, and nine more of the biggest. Which nine changes every day. */
export async function readNationalWords(signal?: AbortSignal) {
  const daily = await getDailyWords(signal);
  if (!daily.national) return null;
  const page = (Math.floor(Date.parse(`${daily.day}T00:00:00Z`) / 86_400_000) % ROUNDS) + 1;
  // The day's own finding still shows if the others don't come.
  const more = await getFindings({ scope: 'national', year: daily.year, sort: 'amount', limit: PAIRS * 2, page }, signal).catch(() => null);
  const others = (more?.findings ?? []).filter(finding => finding.key !== daily.national!.key && finding.plain?.quote);
  const findings = [daily.national, ...others].slice(0, PAIRS * 2);
  return { findings: (findings.length > 1 ? findings.slice(0, findings.length - (findings.length % 2)) : findings).map(forCard) };
}

export const homeQueries = {
  // The same keys as the Debt and Budget pages, so moving between them reads nothing again.
  debt: () => recordQuery(debtRecordQueries.overview().queryKey, signal => five(() => getDebtOverview(signal))),
  lenders: () => recordQuery(debtRecordQueries.lenders().queryKey, signal => five(() => getDebtLenders(signal))),
  payments: () => recordQuery(debtRecordQueries.payments().queryKey, signal => five(() => getDebtPayments(signal))),
  history: () => recordQuery(debtRecordQueries.history().queryKey, signal => five(() => getDebtHistory(signal))),
  /** Which years to ask for. Only the server reads these. */
  periods: () => recordQuery(budgetRecordQueries.periods().queryKey, signal => five(() => getBudgetPeriods(signal))),
  /** The newest plan, and the newest full year of the counties' money. */
  plan: ({ plan }: Years) => recordQuery(fiscalYearQueries.year(plan).queryKey, signal => five(() => getFiscalYear(plan, signal))),
  budgets: ({ county_spending }: Years) => recordQuery(['budget', 'home', 'counties', county_spending], signal => five(() => readCountyBudgets(county_spending, signal))),
  verdicts: () => recordQuery(['audits', 'home', 'verdicts'], signal => five(() => readVerdicts(signal))),
  counts: () => recordQuery(['audits', 'home', 'counts'], signal => five(() => readCounts(signal))),
  moneyLetters: () => recordQuery(['counties', 'home', 'money-letters'], signal => five(() => readMoneyLetters(signal))),
  auditLetters: () => recordQuery(['counties', 'home', 'audit-letters'], signal => five(() => readAuditLetters(signal))),
  national: () => recordQuery(['audits', 'home', 'national-words'], signal => five(() => readNationalWords(signal))),
  county: (county: string, year: string, level: CardLevel) => recordQuery(['audits', 'home', 'county-words', county, year, level], signal => five(async () =>
    (await getFindings({ scope: 'county', county, year, level, sort: 'amount', limit: 2 }, signal)).findings.map(forCard))),
};

export type CountyBudgets = Awaited<ReturnType<typeof readCountyBudgets>>;
export type Verdicts = Awaited<ReturnType<typeof readVerdicts>>;
export type Counts = Awaited<ReturnType<typeof readCounts>>;
