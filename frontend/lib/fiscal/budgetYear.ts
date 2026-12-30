import type { BudgetPeriods, BudgetYear } from '@/lib/api/budgetRecords';
import type { FiscalYears } from '@/lib/api/fiscalYears';

/** The year in the address, as `2025-26`. Anything that is not a budget year is ignored. */
export function askedYear(value: string | string[] | null | undefined): string | null {
  const text = Array.isArray(value) ? value[0] : value;
  const found = /^(20\d\d)[-/](\d\d)$/.exec(text?.trim() ?? '');
  return found && (Number(found[1]) + 1) % 100 === Number(found[2]) ? `${found[1]}-${found[2]}` : null;
}

/** The asked year if we have it, else the newest. Null until the list is here and nothing was asked for. */
export function yearToShow(asked: string | null, years: FiscalYears | undefined): string | null {
  if (!years) return asked;
  return years.years.find(({ path }) => path === asked)?.path ?? years.years[0]?.path ?? null;
}

/** The Controller of Budget's report for a year: the whole year, or the months so far. Null when we hold none. */
export function ministryReport(year: string, periods: BudgetPeriods): BudgetYear | null {
  const reports = periods.national.filter(report => report.year === year);
  const report = reports.find(({ is_full_year }) => is_full_year) ?? reports[0];
  return report ? { year, part: report.part ?? undefined } : null;
}
