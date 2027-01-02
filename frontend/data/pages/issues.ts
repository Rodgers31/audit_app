import type { Lang } from '@/lib/i18n/messages';
import { COMMON_PROBLEMS_SW, FACTS_YEAR, LISTED_BY_HAND, RAISED_BY_HAND } from './ministryFacts';

/**
 * Does a finding this year name the same problem as an old heading? The same
 * rule as `same_issue` in backend/seeding/extractors/oag_accounts.py, which
 * decides what is "raised again". Unsure is false.
 */
const FILLER = new Set('the of and for in to a an on by with from under its at is was not lack failure non compliance during over'.split(' '));
const ENDINGS = ['ation', 'ments', 'ment', 'ings', 'ing', 'ies', 'ed', 'es', 's', 'y', 'e'];

const stem = (word: string) => {
  const ending = ENDINGS.find(end => word.endsWith(end) && word.length - end.length >= 4);
  return ending ? word.slice(0, -ending.length) : word;
};
const stems = (title: string) => new Set((title.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter(word => !FILLER.has(word)).map(stem));

export function sameIssue(one: string, other: string): boolean {
  const a = stems(one), b = stems(other);
  const shared = Array.from(a).filter(word => b.has(word)).length;
  return shared >= 2 && (shared === Math.min(a.size, b.size) || shared / (a.size + b.size - shared) >= 0.5);
}

/** The report's text breaks some first letters off: "I naccuracy", "In the p rior year". */
export const mendHeading = (heading: string) => heading.replace(/\s+/g, ' ').trim()
  .replace(/^\d+(?:\.\d+)*\.?\s+(?=[A-Z])/, '').replace(/^([B-HJ-Z]|I(?= n[a-z]{3})) ([a-z]{2,})/, '$1$2');

const plainKey = (heading: string) => (mendHeading(heading).toLowerCase().match(/[a-z0-9]+/g) ?? []).join(' ');
const IN_KISWAHILI = new Map(COMMON_PROBLEMS_SW.flatMap(({ sw, headings }) => headings.map(heading => [plainKey(heading), sw] as const)));

/** One old problem, ready to print. `finding` is the paragraph that raises it again, when it was matched by hand. */
export interface OldProblemLine { title: string; again: boolean; finding?: string; heading?: string }

/** The old problems of one account, in the server's plain words, or the auditor's where it has none. The ones raised again come first. What was matched by hand is about one year's report. */
export function oldProblems(account: string, issues: readonly { title: string; raised_again: boolean | null; plain: string | null }[], lang: Lang, year: string = FACTS_YEAR): OldProblemLine[] {
  if (!issues.length) return ((year === FACTS_YEAR && LISTED_BY_HAND[account]) || []).map(({ plain, again }) => ({ title: plain, again: !!again, finding: again }));
  const byHand = Object.entries((year === FACTS_YEAR && RAISED_BY_HAND[account]) || {});
  const lines = issues.map(({ title, plain, raised_again }): OldProblemLine => {
    const key = plainKey(title);
    const finding = byHand.find(([heading]) => key.includes(plainKey(heading)))?.[1];
    return { title: (lang === 'sw' ? IN_KISWAHILI.get(key) : undefined) ?? plain ?? mendHeading(title), again: !!finding || raised_again === true, finding, heading: title };
  });
  return [...lines.filter(({ again }) => again), ...lines.filter(({ again }) => !again)];
}
