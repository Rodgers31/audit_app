/**
 * The parts of the older county routes that the county pages still print: the two
 * grades, who runs the county, and what is known about its loans.
 *
 * Those answers are large, so only what a page shows is kept. Like the newer
 * readers, a part that is missing or not as expected fails as "did not load".
 */
import { readRecord } from '@/lib/api/records';
import { listOf, maybe, number, object, oneOf, orNull, text, type Of } from '@/lib/api/shape';
import type { BorrowingCoverage } from '@/lib/countyBorrowingCoverage';
import { recordQuery } from '@/lib/react-query/recordsQuery';
import { countyIdOf } from './figures';
import { COUNTY_LINKS } from './lookup';
import { normalizeCountyName } from './regions';

const letter = oneOf('A', 'B', 'C', 'D', 'F');
export type Letter = Of<typeof letter>;
export const LETTERS = ['A', 'B', 'C', 'D', 'F'] as const satisfies readonly Letter[];

const PARTS = ['budget_absorption', 'own_source_revenue', 'pending_bills', 'audit_opinion'] as const;
export type MoneyPart = typeof PARTS[number];

const health = object({
  letter: orNull(letter), score: orNull(number),
  components: listOf(object({ name: oneOf(...PARTS), score: number, share_pct: number })),
});
const official = orNull(object({ publisher: orNull(text), source_url: text, fetched_at: orNull(text) }));
const comprehensive = object({
  name: text, governor: orNull(text), deputy_governor: orNull(text),
  officials_source: object({ governor: official, deputy_governor: official }),
  financial_health: orNull(health),
  debt: object({ total_debt: orNull(number), total_debt_absent_reason: orNull(text), debt_as_at: orNull(text) }),
});
const scorecard = object({
  accountability_grade: orNull(letter), accountability_score: orNull(number),
  grade_factors: listOf(object({ label: text, points: number })),
});
const everyCounty = listOf(object({ name: text, financial_health: maybe(orNull(object({ letter: orNull(letter) }))) }));
const comparison = object({ counties: listOf(object({ county_name: text, grade: orNull(letter) })) });

export interface Official { name: string; publisher: string | null; url: string; checked: string }
export interface MoneyGrade { letter: Letter; score: number; parts: { name: MoneyPart; score: number; share: number }[] }
export interface CountyAbout {
  governor: Official | null;
  deputy: Official | null;
  grade: MoneyGrade | null;
  loans: { balance: number | null; absentReason: string | null; asAt: string | null; coverage: BorrowingCoverage | undefined };
}
export interface AuditGrade { letter: Letter; score: number; lost: { label: string; points: number }[] }
/** Each county's letter. A county with too few figures for a grade has none. */
export type CountyLetters = Partial<Record<string, Letter>>;

/** The older routes know Murang'a only by its name, with the apostrophe. */
function routeName(id: string) {
  const slug = COUNTY_LINKS.find(link => normalizeCountyName(link.name) === normalizeCountyName(id))?.slug ?? id;
  return encodeURIComponent(decodeURIComponent(slug));
}

/** A name is only printed when we know where it came from and when that was checked. */
function named(name: string | null, source: Of<typeof official>): Official | null {
  return name && source?.fetched_at ? { name, publisher: source.publisher, url: source.source_url, checked: source.fetched_at } : null;
}

async function readAbout(id: string, signal?: AbortSignal): Promise<CountyAbout> {
  const { governor, deputy_governor: deputy, officials_source: from, financial_health: grade, debt } =
    await readRecord(`/counties/${routeName(id)}/comprehensive`, comprehensive, undefined, signal);
  return {
    governor: named(governor, from.governor), deputy: named(deputy, from.deputy_governor),
    grade: grade && grade.letter && grade.score !== null
      ? { letter: grade.letter, score: grade.score, parts: grade.components.map(part => ({ name: part.name, score: part.score, share: part.share_pct })) } : null,
    loans: {
      balance: debt.total_debt, absentReason: debt.total_debt_absent_reason, asAt: debt.debt_as_at,
      coverage: (debt as { debt_source_coverage?: BorrowingCoverage }).debt_source_coverage,
    },
  };
}

async function readAuditGrade(id: string, signal?: AbortSignal): Promise<AuditGrade | null> {
  const card = await readRecord(`/counties/${routeName(id)}/accountability`, scorecard, undefined, signal);
  if (!card.accountability_grade || card.accountability_score === null) return null;
  return {
    letter: card.accountability_grade, score: card.accountability_score,
    lost: card.grade_factors.filter(({ points }) => points !== 0).map(({ label, points }) => ({ label, points })),
  };
}

function letters(rows: readonly { name: string; letter: Letter | null | undefined }[]): CountyLetters {
  return Object.fromEntries(rows.flatMap(row => {
    const id = countyIdOf(row.name);
    return id && row.letter ? [[id, row.letter]] : [];
  }));
}

export const countyRecordQueries = {
  about: (id: string) => recordQuery(['counties', 'records', 'about', id], signal => readAbout(id, signal)),
  auditGrade: (id: string) => recordQuery(['counties', 'records', 'audit-grade', id], signal => readAuditGrade(id, signal)),
  moneyLetters: () => recordQuery(['counties', 'records', 'money-letters'], async signal =>
    letters((await readRecord('/counties', everyCounty, undefined, signal)).map(row => ({ name: row.name, letter: row.financial_health?.letter })))),
  auditLetters: () => recordQuery(['counties', 'records', 'audit-letters'], async signal =>
    letters((await readRecord('/counties/accountability/comparison', comparison, undefined, signal)).counties.map(row => ({ name: row.county_name, letter: row.grade })))),
};
