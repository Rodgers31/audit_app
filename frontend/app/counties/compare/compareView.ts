import { countyIdOf, type CountyFigures } from '@/lib/counties/figures';
import type { Say } from '@/lib/counties/words';
import type { COUNTY_COMPARE_WORDS } from '@/lib/i18n/messages/countyCompare';
import { resolveCountyMetadataRoute } from '../[id]/countyMetadata';
import { FIRST_PAIR } from '../countiesQueries';

export const MOST_COUNTIES = 3;

/** The counties in the address, by name or by the older numbers. There are always two or three. */
export function idsFrom(asked: string | null | undefined, last?: string | null): string[] {
  const known = (asked ?? '').split(',').flatMap(value => {
    const name = resolveCountyMetadataRoute(value.trim())?.name ?? value;
    return value ? countyIdOf(name) ?? [] : [];
  });
  const ids = Array.from(new Set(known.length ? known : last ? [last] : [])).slice(0, MOST_COUNTIES);
  for (const id of FIRST_PAIR) if (ids.length < 2 && !ids.includes(id)) ids.push(id);
  return ids;
}

type Row = Pick<CountyFigures, 'name' | 'money'>;

/** What differs most, in one or two sentences. Null while there are no figures. */
export function difference(say: Say<typeof COUNTY_COMPARE_WORDS>, rows: readonly Row[]): string | null {
  const known = rows.flatMap(({ name, money }) => money && money.spending.spent_pct !== null
    ? [{ name, spent: money.spending.spent_pct, bills: money.unpaid_bills.total_kes }] : []);
  if (known.length < rows.length) return null;
  const [more, ...rest] = [...known].sort((a, b) => b.spent - a.spent);
  const [other] = rest;
  if (known.length > 2) {
    if (known.some(row => row.bills === null)) return null;
    const owes = [...known].sort((a, b) => b.bills! - a.bills!)[0];
    return owes === more ? say('mostBoth', { more: more.name }) : say('most', { more: more.name, other: owes.name });
  }
  const names = { more: more.name, other: other.name };
  if (more.bills === null) return say('noBillsOwn', names);
  if (other.bills === null) return say('noBills', names);
  if (more.spent.toFixed(0) === other.spent.toFixed(0)) return say('spentSame', { percent: more.spent.toFixed(0), other: more.bills > other.bills ? more.name : other.name });
  const ratio = Math.max(more.bills, other.bills) / Math.max(1, Math.min(more.bills, other.bills));
  const times = ratio >= 100 ? say('over', { number: 100 }) : Math.round(ratio);
  if (more.bills > other.bills) return ratio >= 1.95 ? say('timesAsMuch', { ...names, times }) : say('owesMore', names);
  return ratio >= 1.95 ? say('otherTimes', { ...names, times }) : say('owesLess', names);
}
