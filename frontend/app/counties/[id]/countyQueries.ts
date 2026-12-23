import type { QueryClient } from '@tanstack/react-query';
import type { FindingCounts, FindingLevel, FindingsAsked } from '@/lib/api/auditRecords';
import { AUDIT_YEAR, SPENDING_YEAR } from '@/lib/counties/figures';
import { countyRecordQueries } from '@/lib/counties/records';
import type { RecordQueries } from '@/lib/react-query/recordsQuery';
import { auditRecordQueries } from '@/lib/react-query/useAuditRecords';
import { budgetRecordQueries } from '@/lib/react-query/useBudgetRecords';
import { AUDIT_YEARS, type CountyTab } from './countyView';

export const countyQueries = {
  ...countyRecordQueries,
  budget: (id: string) => budgetRecordQueries.county(id, { year: SPENDING_YEAR }),
  verdicts: () => auditRecordQueries.countyVerdicts(),
  counts: (id: string) => auditRecordQueries.counts({ scope: 'county', county: id }),
  /** Only its total is used: how many findings are about the executive. */
  executive: (id: string) => auditRecordQueries.findings({ scope: 'county', county: id, office: 'executive', limit: 1 }),
  /** The biggest amounts of any year. Notes are remarks, so they are left out of what was questioned. */
  biggest: (id: string) => auditRecordQueries.findings({ scope: 'county', county: id, sort: 'amount', limit: 20 }),
  findings: (id: string, year: string) => auditRecordQueries.everyFinding({ scope: 'county', county: id, year }),
};

/** The most serious findings of the newest audit, biggest amounts first. */
export function newestAsked(id: string, counts: FindingCounts | undefined): FindingsAsked | null {
  const newest = counts?.years.find(year => year.year === AUDIT_YEAR);
  const level = newest && (['serious', 'warning', 'note'] as const satisfies readonly FindingLevel[]).find(which => newest[which] > 0);
  return level ? { scope: 'county', county: id, year: AUDIT_YEAR, level, sort: 'amount', limit: 10 } : null;
}

export const yearsAsked = (year: string) => year === 'all' ? AUDIT_YEARS : [year];

export function firstQueries(id: string, tab: CountyTab, year: string): RecordQueries {
  const all = [countyQueries.budget(id), countyQueries.about(id)];
  if (tab === 'overview') return [...all, countyQueries.verdicts(), countyQueries.counts(id), countyQueries.executive(id), countyQueries.biggest(id), countyQueries.auditGrade(id)];
  if (tab === 'auditor') return [...all, countyQueries.verdicts(), countyQueries.counts(id), ...yearsAsked(year).map(one => countyQueries.findings(id, one))];
  if (tab === 'scores') return [...all, countyQueries.verdicts(), countyQueries.auditGrade(id), countyQueries.moneyLetters(), countyQueries.auditLetters()];
  return all;
}

/** What can only be asked once the counts are in. */
export function thenQueries(client: QueryClient, id: string, tab: CountyTab): RecordQueries {
  const asked = tab === 'overview' ? newestAsked(id, client.getQueryData(countyQueries.counts(id).queryKey)) : null;
  return asked ? [auditRecordQueries.findings(asked)] : [];
}
