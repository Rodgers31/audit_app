import type { QueryClient } from '@tanstack/react-query';
import type { FindingCounts, FindingLevel, FindingsAsked } from '@/lib/api/auditRecords';
import { countyRecordQueries } from '@/lib/counties/records';
import type { RecordQueries } from '@/lib/react-query/recordsQuery';
import { auditRecordQueries } from '@/lib/react-query/useAuditRecords';
import { budgetRecordQueries } from '@/lib/react-query/useBudgetRecords';
import { auditYears, type Years } from '@/lib/years';
import type { CountyTab } from './countyView';

export const countyQueries = {
  ...countyRecordQueries,
  budget: (id: string, { county_spending }: Years) => budgetRecordQueries.county(id, { year: county_spending }),
  verdicts: () => auditRecordQueries.countyVerdicts(),
  counts: (id: string) => auditRecordQueries.counts({ scope: 'county', county: id }),
  /** Only its total is used: how many findings are about the executive. */
  executive: (id: string) => auditRecordQueries.findings({ scope: 'county', county: id, office: 'executive', limit: 1 }),
  /** The biggest amounts of any year. Notes are remarks, so they are left out of what was questioned. */
  biggest: (id: string) => auditRecordQueries.findings({ scope: 'county', county: id, sort: 'amount', limit: 20 }),
  findings: (id: string, year: string) => auditRecordQueries.everyFinding({ scope: 'county', county: id, year }),
};

/** The most serious findings of the newest audit, biggest amounts first. */
export function newestAsked(id: string, counts: FindingCounts | undefined, auditYear: string): FindingsAsked | null {
  const newest = counts?.years.find(year => year.year === auditYear);
  const level = newest && (['serious', 'warning', 'note'] as const satisfies readonly FindingLevel[]).find(which => newest[which] > 0);
  return level ? { scope: 'county', county: id, year: auditYear, level, sort: 'amount', limit: 10 } : null;
}

export const yearsAsked = (year: string, newest: string) => year === 'all' ? auditYears(newest) : [year];

export function firstQueries(years: Years, id: string, tab: CountyTab, year: string): RecordQueries {
  const all = [countyQueries.budget(id, years), countyQueries.about(id)];
  if (tab === 'overview') return [...all, countyQueries.verdicts(), countyQueries.counts(id), countyQueries.executive(id), countyQueries.biggest(id), countyQueries.auditGrade(id)];
  if (tab === 'auditor') return [...all, countyQueries.verdicts(), countyQueries.counts(id), ...yearsAsked(year, years.county_audit).map(one => countyQueries.findings(id, one))];
  if (tab === 'scores') return [...all, countyQueries.auditGrade(id), countyQueries.moneyLetters(), countyQueries.auditLetters()];
  return all;
}

/** What can only be asked once the counts are in. */
export function thenQueries(client: QueryClient, years: Years, id: string, tab: CountyTab): RecordQueries {
  const asked = tab === 'overview' ? newestAsked(id, client.getQueryData(countyQueries.counts(id).queryKey), years.county_audit) : null;
  return asked ? [auditRecordQueries.findings(asked)] : [];
}
