import type { QueryClient } from '@tanstack/react-query';
import { countyFigures, quoteAsked } from '@/lib/counties/figures';
import type { RecordQueries } from '@/lib/react-query/recordsQuery';
import { auditRecordQueries } from '@/lib/react-query/useAuditRecords';
import { budgetRecordQueries } from '@/lib/react-query/useBudgetRecords';
import type { Years } from '@/lib/years';

/** The two counties beside each other before the reader picks. */
export const FIRST_PAIR = ['nairobi', 'kiambu'] as const;

export const countiesQueries = {
  budget: ({ county_spending }: Years) => budgetRecordQueries.counties({ year: county_spending }),
  verdicts: () => auditRecordQueries.countyVerdicts(),
  counts: () => auditRecordQueries.counts({ scope: 'county' }),
};

export const firstQueries = (years: Years): RecordQueries => [countiesQueries.budget(years), countiesQueries.verdicts(), countiesQueries.counts()];

/** The auditor's words for some counties. Which finding to ask for depends on the counts. */
export function quoteQueries(client: QueryClient, years: Years, ids: readonly string[]): RecordQueries {
  const counts = client.getQueryData(countiesQueries.counts().queryKey);
  return countyFigures(undefined, undefined, counts, years.county_audit).filter(row => ids.includes(row.id)).flatMap(row => {
    const asked = quoteAsked(row);
    return asked ? [auditRecordQueries.findings(asked)] : [];
  });
}
