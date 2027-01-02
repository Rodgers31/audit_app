/**
 * The years the public pages show first.
 *
 * The server works them out from the reports it holds and sends them with the
 * list of periods, so a new report needs no release. A page reads them on the
 * server and passes them to everything it draws (`components/YearsProvider`).
 *
 * This is the only file where a year is typed. `__tests__/typedYears.test.ts`
 * fails when one is typed into a public page.
 */
import type { Lang } from '@/lib/i18n/messages';
import type { BudgetPeriods, BudgetYear } from '@/lib/api/budgetRecords';

export interface Years {
  /** The newest full year of the counties' money, such as `2025-26` */
  county_spending: string;
  /** The newest full year of the ministries' money */
  national_spending: string;
  /** The newest budget plan */
  plan: string;
  /** The newest audit of the counties, written the auditor's way: `2024/25` */
  county_audit: string;
  national_audit: string;
}

/** Used when the server doesn't send the years, or can't be read. */
export const TYPED_YEARS: Years = {
  county_spending: '2025-26', national_spending: '2025-26', plan: '2026-27', county_audit: '2024/25', national_audit: '2024/25',
};

/** Where our records begin. These don't move when a new report is out. */
export const FIRST_AUDIT_YEAR = '2020/21';
export const FIRST_SPENDING_YEAR = '2024/25';

const SHAPE: Record<keyof Years, RegExp> = {
  county_spending: /^\d{4}-\d{2}$/, national_spending: /^\d{4}-\d{2}$/, plan: /^\d{4}-\d{2}$/, county_audit: /^\d{4}\/\d{2}$/, national_audit: /^\d{4}\/\d{2}$/,
};

/** The server's years. One it doesn't send, or sends in a shape we can't read, is the typed one. */
export function yearsFrom(periods: BudgetPeriods | undefined): Years {
  const sent = periods?.years as Partial<Record<keyof Years, unknown>> | null | undefined;
  return Object.fromEntries(Object.entries(SHAPE).map(([name, shape]) => {
    const year = sent?.[name as keyof Years];
    return [name, typeof year === 'string' && shape.test(year) ? year : TYPED_YEARS[name as keyof Years]];
  })) as unknown as Years;
}

/** Every audit we hold, oldest first: 2020/21 to the newest. */
export function auditYears(newest: string): readonly string[] {
  const [first, last] = [FIRST_AUDIT_YEAR, newest].map(year => Number(year.slice(0, 4)));
  return Array.from({ length: last - first + 1 }, (_, i) => `${first + i}/${String(first + i + 1).slice(2)}`);
}

const COUNTS: Record<'en' | 'sw', readonly string[]> = {
  en: ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'],
  sw: ['sifuri', 'mmoja', 'miwili', 'mitatu', 'minne', 'mitano', 'sita', 'saba', 'minane', 'tisa', 'kumi'],
};
/** How many audits we hold, in the words that go with "years" and "miaka": "five", "mitano". */
export function yearsInWords(newest: string, lang: Lang): string {
  const count = auditYears(newest).length;
  return COUNTS[lang === 'sw' ? 'sw' : 'en'][count] ?? String(count);
}

/** The last full year both reports cover, so two sums are for one date. */
export const sharedSpendingYear = ({ county_spending, national_spending }: Years) =>
  county_spending < national_spending ? county_spending : national_spending;

type Listed = BudgetPeriods['counties'][number];

/** What we hold for one year: the whole year, or else the part that goes furthest. */
export function periodOf(reports: readonly Listed[], year: string): BudgetYear | null {
  const held = reports.filter(report => report.year === year);
  const best = held.find(report => report.is_full_year)
    ?? held.reduce<Listed | null>((most, report) => !most || report.covers_to > most.covers_to ? report : most, null);
  if (!best) return null;
  return best.part ? { year, part: best.part } : { year };
}
