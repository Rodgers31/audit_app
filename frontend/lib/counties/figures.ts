/**
 * One row for each county, from the three answers the county pages share: the
 * Controller of Budget's figures, the auditor's verdicts, and the number of findings.
 * A part that has not loaded, or that no report gives, is null. It is never 0.
 */
import { COUNTY_SHAPES } from '@/components/kit/countyShapes';
import type { MapTone } from '@/components/kit/CountyMap';
import type { Tone } from '@/components/kit/tones';
import type { AuditFinding, AuditVerdict, CountyVerdicts, FindingCounts, FindingLevel, FindingsAsked, LevelCounts } from '@/lib/api/auditRecords';
import type { CountiesBudget, CountyBudgetRow } from '@/lib/api/budgetRecords';
import type { Lang } from '@/lib/i18n/messages';
import { COUNTY_LINKS } from './lookup';
import { getCountyRegion, normalizeCountyName, type CountyRegion } from './regions';

/** The newest full year in the Controller of Budget's reports. */
export const SPENDING_YEAR = '2025-26';
/** The newest audits. The money year above has none yet. */
export const AUDIT_YEAR = '2024/25';
export const FIRST_AUDIT_YEAR = '2020/21';

/** Over this share of a year's budget, unpaid bills get no points in our own score. */
export const HEAVY_BILLS = 25;

export interface CountyFigures {
  /** The id in every contract, such as `tana-river` */
  id: string;
  name: string;
  /** Its page on this site */
  href: string;
  region: CountyRegion | null;
  money: CountyBudgetRow | null;
  verdict: { is: AuditVerdict; year: string; report: { title: string; page: number | null; url: string | null } } | null;
  /** Every year we hold */
  findings: LevelCounts | null;
  /** The newest audit */
  newest: LevelCounts | null;
  years: readonly ({ year: string } & LevelCounts)[];
}

/** Each county's name, by its id, written the way the Controller of Budget and the auditor write it. */
export const COUNTY_NAMES: Readonly<Record<string, string>> = Object.fromEntries(COUNTY_SHAPES.map(({ id, name }) => [id, name.replace('-', ' ')]));

const LINK_BY_KEY = new Map(COUNTY_LINKS.map(link => [normalizeCountyName(link.name), link]));

/** `nairobi`, `Tana River`, `Murang%27a` or `muranga`: the same county, or null. */
export function countyIdOf(value: string): string | null {
  let name = value;
  try { name = decodeURIComponent(value); } catch { /* a stray % is not a county */ }
  const key = normalizeCountyName(name);
  return COUNTY_SHAPES.find(shape => normalizeCountyName(shape.id) === (key === 'nairobicity' ? 'nairobi' : key))?.id ?? null;
}

export function countyHref(id: string, query = '') {
  return `/counties/${LINK_BY_KEY.get(normalizeCountyName(id))?.slug ?? id}${query}`;
}

export const compareHref = (ids: readonly string[]) => `/counties/compare?ids=${ids.join(',')}`;

export function countyFigures(budget?: CountiesBudget, verdicts?: CountyVerdicts, counts?: FindingCounts): CountyFigures[] {
  const money = new Map(budget?.counties.map(row => [row.id, row]));
  const said = new Map(verdicts?.places.map(place => [place.key, place]));
  const found = new Map(counts?.places.map(place => [place.key, place]));
  return COUNTY_SHAPES.map(({ id, name }) => {
    const newest = said.get(id)?.verdicts.find(item => item.year === AUDIT_YEAR);
    const place = found.get(id);
    return {
      id, name: money.get(id)?.name ?? name, href: countyHref(id), region: getCountyRegion(name),
      money: money.get(id) ?? null,
      verdict: newest?.verdict ? { is: newest.verdict, year: newest.year, report: newest.report } : null,
      findings: place?.counts ?? null,
      newest: place?.years.find(year => year.year === AUDIT_YEAR) ?? null,
      years: place ? [...place.years].sort((a, b) => a.year.localeCompare(b.year)) : [],
    };
  });
}

/* ── The four questions ── */

export const QUESTIONS = ['verdict', 'spent', 'bills', 'person'] as const;
export type Question = typeof QUESTIONS[number];
export const isQuestion = (value: unknown): value is Question => QUESTIONS.includes(value as Question);

const VERDICT_ORDER: Record<AuditVerdict, number> = { wrong: 0, unjudged: 1, parts: 2, clean: 3 };

/** What a question ranks by, first to last. Null means there is no figure to rank. */
function rankOf(question: Question, row: CountyFigures): readonly number[] | null {
  if (question === 'verdict') return row.verdict && row.findings && [VERDICT_ORDER[row.verdict.is], -row.findings.serious, -row.findings.total];
  if (!row.money) return null;
  if (question === 'spent') return row.money.spending.spent_pct === null ? null : [row.money.spending.spent_pct];
  if (question === 'bills') return row.money.unpaid_bills.share_of_budget_pct === null ? null : [-row.money.unpaid_bills.share_of_budget_pct];
  return row.money.people.budget_per_person_kes === null ? null : [row.money.people.budget_per_person_kes];
}

/** Every county, worst first (or lowest, or least). Those with no figure are last, whichever way round. */
export function inOrder(question: Question, rows: readonly CountyFigures[], reversed = false): CountyFigures[] {
  const ranked = rows.flatMap(row => { const rank = rankOf(question, row); return rank ? [{ row, rank }] : []; });
  ranked.sort((a, b) => {
    const at = a.rank.findIndex((value, i) => value !== b.rank[i]);
    return at < 0 ? a.row.name.localeCompare(b.row.name) : a.rank[at] - b.rank[at];
  });
  if (reversed) ranked.reverse();
  return [...ranked.map(({ row }) => row), ...rows.filter(row => !rankOf(question, row))];
}

export const hasFigure = (question: Question, row: CountyFigures) => rankOf(question, row) !== null;

/** The colors on the map, in the order of the legend. */
export const MAP_STEPS = {
  verdict: ['red', 'amberDark', 'amber', 'amberPale', 'clean'],
  spent: ['red', 'amber', 'greenPale', 'greenMid'],
  bills: ['red', 'amber', 'amberPale', 'sand', 'none'],
  person: ['green1', 'green2', 'green3', 'green4'],
} as const satisfies Record<Question, readonly MapTone[]>;

/** `mark` is false for part of a year: no county passes or fails then. */
export function mapTone(question: Question, row: CountyFigures, mark = true): MapTone {
  if (question === 'verdict') {
    if (!row.verdict || row.verdict.is === 'unjudged' || !row.findings) return 'none';
    if (row.verdict.is !== 'parts') return row.verdict.is === 'wrong' ? 'red' : 'clean';
    return row.findings.serious >= 20 ? 'amberDark' : row.findings.serious ? 'amber' : 'amberPale';
  }
  if (!hasFigure(question, row)) return 'none';
  const { spending, unpaid_bills, people } = row.money!;
  if (question === 'spent') {
    const spent = spending.spent_pct!;
    return !mark ? 'green2' : spent < 65 ? 'red' : spent < 70 ? 'amber' : spent < 80 ? 'greenPale' : 'greenMid';
  }
  if (question === 'bills') {
    const share = unpaid_bills.share_of_budget_pct!;
    return share > HEAVY_BILLS ? 'red' : share >= 10 ? 'amber' : share >= 5 ? 'amberPale' : 'sand';
  }
  const each = people.budget_per_person_kes!;
  return each < 12_000 ? 'green1' : each < 16_000 ? 'green2' : each < 20_000 ? 'green3' : 'green4';
}

/** The color of a county's spending. Only a full year is held to the mark. */
export const spentTone = (percent: number | null, mark = true): Tone =>
  !mark || percent === null || percent >= 70 ? 'green' : percent < 65 ? 'red' : 'amber';

/** Above the line where unpaid bills are shown as wrong. A share no report gives is not above it. */
export const isHeavy = (percent: number | null | undefined) => typeof percent === 'number' && percent > HEAVY_BILLS;

/** The largest of the figures there are, to draw the others beside. Never below 1, so nothing is divided by nil. */
export const largest = (values: readonly (number | null | undefined)[]) =>
  Math.max(1, ...values.filter(value => typeof value === 'number'));

/* ── Words and amounts ── */

/** 86.90B, and 672M under ten million, where billions would print as 0.00: for an amount beside its own picture. */
export const billions = (kes: number) => kes >= 1e7 ? `${(kes / 1e9).toFixed(2)}B` : amount(kes)!;

/** 86.9B, 5.80B, 672M: shorter than the kit's amounts, for figures set large or beside a picture. */
export function amount(kes: number | null | undefined): string | null {
  if (typeof kes !== 'number' || !Number.isFinite(kes)) return null;
  const size = Math.abs(kes);
  const sign = kes < 0 ? '−' : '';
  if (size >= 9.995e9) return `${sign}${(size / 1e9).toFixed(1)}B`;
  if (size >= 999.5e6) return `${sign}${(size / 1e9).toFixed(2)}B`;
  if (size >= 1e6) return `${sign}${(size / 1e6).toFixed(0)}M`;
  return `${sign}${whole(size)}`;
}

/** 30 June 2026, from the date in a contract. */
export function longDate(date: string | null | undefined, lang: Lang): string {
  if (!date || !/^\d{4}-\d{2}-\d{2}/.test(date)) return date ?? '';
  return new Intl.DateTimeFormat(lang === 'sw' ? 'sw-KE' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date.slice(0, 10)}T00:00:00Z`));
}

export const whole = (value: number) => Math.round(value).toLocaleString('en-KE');

/** 195%, 23%, and one decimal where a whole number would hide which side of a step it is on. */
export function share(percent: number): string {
  return `${percent < 10 || Math.abs(percent - HEAVY_BILLS) < 1 ? percent.toFixed(1) : percent.toFixed(0)}%`;
}

/** The county that is most of something, when it is more than all the others together. */
export function moreThanTheRest(rows: readonly CountyFigures[]): CountyFigures | null {
  const owed = rows.flatMap(row => row.money?.unpaid_bills.total_kes ? [{ row, kes: row.money.unpaid_bills.total_kes }] : []).sort((a, b) => b.kes - a.kes);
  const rest = owed.slice(1).reduce((sum, { kes }) => sum + kes, 0);
  return owed.length > 1 && owed[0].kes > rest ? owed[0].row : null;
}

/** The finding a county's card quotes: from the newest audit, the most serious there is, and the biggest amount among those. */
export function quoteAsked(row: Pick<CountyFigures, 'id' | 'newest'>): FindingsAsked | null {
  if (!row.newest) return null;
  const level = (['serious', 'warning', 'note'] as const satisfies readonly FindingLevel[]).find(which => row.newest![which] > 0);
  return level ? { scope: 'county', county: row.id, year: AUDIT_YEAR, level, sort: 'amount', limit: 5 } : null;
}

/** Long passages are hard to read in half a phone's width, so the biggest amount with a short quote comes first. */
export const SHORT_QUOTE = 200;

export function quoteFrom(findings: readonly AuditFinding[] | undefined): AuditFinding | null {
  const quoted = findings?.filter(item => item.plain?.quote) ?? [];
  const sized = quoted.filter(item => item.amount);
  return sized.find(item => item.plain!.quote!.length <= SHORT_QUOTE) ?? sized[0] ?? quoted[0] ?? null;
}
