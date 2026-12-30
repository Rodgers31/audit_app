import type { QueryClient } from '@tanstack/react-query';
import { countiesQueries } from '@/app/counties/countiesQueries';
import type { BudgetPeriods, BudgetYear } from '@/lib/api/budgetRecords';
import { SPENDING_YEAR } from '@/lib/counties/figures';
import type { RecordQueries } from '@/lib/react-query/recordsQuery';
import { budgetRecordQueries } from '@/lib/react-query/useBudgetRecords';

/** `2025-26`, or `2026-27` with `first-3-months`: what the address says, if it reads like a period. */
export const askedYear = (value: string | null | undefined) => /^\d{4}[-/]\d{2}$/.test(value ?? '') ? value!.replace('/', '-') : '';

/** The period in the address when there is a report for it. If not, the newest full year. */
export function periodFor(periods: BudgetPeriods | undefined, asked: string): BudgetYear {
  const found = periods?.counties.find(period => period.year === asked);
  const { year, part } = found ?? { year: periods?.default_county_year ?? SPENDING_YEAR, part: null };
  return part ? { year, part } : { year };
}

export const moneyQueries = (): RecordQueries => [budgetRecordQueries.periods(), countiesQueries.verdicts(), countiesQueries.counts()];

/** Which figures to ask for depends on the periods there are. */
export const figuresQueries = (client: QueryClient, asked: string): RecordQueries =>
  [budgetRecordQueries.counties(periodFor(client.getQueryData(budgetRecordQueries.periods().queryKey), asked))];
