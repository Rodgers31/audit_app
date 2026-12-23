import type { Lang } from '@/lib/i18n/messages';
import { COMMON_PROBLEMS, COUNTED_BY_HAND, OLD_PROBLEMS } from './ministryFacts';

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
const COMMON = new Map(COMMON_PROBLEMS.flatMap(({ en, sw, headings }) => headings.map(heading => [plainKey(heading), { en, sw }] as const)));

/** One old problem, ready to print. `finding` is the paragraph that raises it again, when it was matched by hand. */
export interface OldProblemLine { title: string; again: boolean; finding?: string; heading?: string }

/** The old problems of one account, in the server's plain words, then ours, then the auditor's. The hand-checked order comes first. */
export function oldProblems(account: string, issues: readonly { title: string; raised_again: boolean | null; plain?: string | null }[], lang: Lang): OldProblemLine[] {
  const byHand = OLD_PROBLEMS[account] ?? [];
  if (!issues.length) return COUNTED_BY_HAND[account] ? byHand.map(({ plain, again }) => ({ title: plain, again: !!again, finding: again })) : [];
  const lines = issues.map(issue => {
    const key = plainKey(issue.title);
    const at = byHand.findIndex(({ heading }) => key.includes(plainKey(heading)));
    const known = byHand[at];
    const common = COMMON.get(key);
    return {
      at: at < 0 ? byHand.length : at,
      title: issue.plain ?? known?.plain ?? common?.[lang === 'sw' ? 'sw' : 'en'] ?? mendHeading(issue.title),
      again: !!known?.again || issue.raised_again === true, finding: known?.again, heading: issue.title,
    };
  });
  return lines.sort((a, b) => a.at - b.at).map(({ at: _at, ...line }) => line);
}
