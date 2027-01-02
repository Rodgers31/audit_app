import type { QueryClient } from '@tanstack/react-query';
import { countiesQueries } from '@/app/counties/countiesQueries';
import type { BudgetPeriods, BudgetYear } from '@/lib/api/budgetRecords';
import type { RecordQueries } from '@/lib/react-query/recordsQuery';
import { budgetRecordQueries } from '@/lib/react-query/useBudgetRecords';
import { periodOf, yearsFrom } from '@/lib/years';

/** `2025-26`: what the address says, if it reads like a period. */
export const askedYear = (value: string | null | undefined) => /^\d{4}[-/]\d{2}$/.test(value ?? '') ? value!.replace('/', '-') : '';

/** The period in the address when there is a report for it. If not, the newest full year. A part in an old link is not read: the newest part of its year opens. */
export function periodFor(periods: BudgetPeriods | undefined, asked: string): BudgetYear {
  return periodOf(periods?.counties ?? [], asked) ?? { year: periods?.default_county_year ?? yearsFrom(periods).county_spending };
}

export const moneyQueries = (): RecordQueries => [budgetRecordQueries.periods(), countiesQueries.verdicts(), countiesQueries.counts()];

/** Which figures to ask for depends on the periods there are. */
export const figuresQueries = (client: QueryClient, asked: string): RecordQueries =>
  [budgetRecordQueries.counties(periodFor(client.getQueryData(budgetRecordQueries.periods().queryKey), asked))];
