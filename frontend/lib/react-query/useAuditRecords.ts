/** Findings, verdicts and ministry audits. On the server: `prefetchRecords(client, [auditRecordQueries.ministries()])`. */
import { useQuery } from '@tanstack/react-query';
import {
  getAuditReportList, getCountyVerdicts, getDailyWords, getEveryFinding, getFindingCounts, getFindings, getMinistryGroup,
  getMinistryGroups, getNationalVerdicts, type CountsAsked, type FindingsAsked, type FindingsPlace,
} from '../api/auditRecords';
import { recordQuery } from './recordsQuery';

export const auditRecordQueries = {
  findings: (asked: FindingsAsked = {}) => recordQuery(['audits', 'records', 'findings', asked], signal => getFindings(asked, signal)),
  everyFinding: (place: FindingsPlace) => recordQuery(['audits', 'records', 'every-finding', place], signal => getEveryFinding(place, signal)),
  counts: (asked: CountsAsked = {}) => recordQuery(['audits', 'records', 'counts', asked], signal => getFindingCounts(asked, signal)),
  countyVerdicts: (asked: { county?: string; year?: string } = {}) =>
    recordQuery(['audits', 'records', 'verdicts', 'county', asked], signal => getCountyVerdicts(asked, signal)),
  nationalVerdicts: (asked: { group?: string; year?: string } = {}) =>
    recordQuery(['audits', 'records', 'verdicts', 'national', asked], signal => getNationalVerdicts(asked, signal)),
  ministries: () => recordQuery(['audits', 'records', 'ministries'], getMinistryGroups),
  ministry: (group: string) => recordQuery(['audits', 'records', 'ministries', group], signal => getMinistryGroup(group, signal)),
  dailyWords: () => recordQuery(['audits', 'records', 'daily-words'], getDailyWords),
  reports: () => recordQuery(['audits', 'records', 'reports'], getAuditReportList),
};

/** One page of findings, for a search or a short list. */
export const useFindingsPage = (asked: FindingsAsked = {}, enabled = true) => useQuery({ ...auditRecordQueries.findings(asked), enabled });
/** Every finding for one place and year. This is what `FindingsList` needs. */
export const useEveryFinding = (place: FindingsPlace, enabled = true) => useQuery({ ...auditRecordQueries.everyFinding(place), enabled });
export const useFindingCounts = (asked: CountsAsked = {}) => useQuery(auditRecordQueries.counts(asked));
export const useCountyVerdicts = (asked: { county?: string; year?: string } = {}) => useQuery(auditRecordQueries.countyVerdicts(asked));
export const useNationalVerdicts = (asked: { group?: string; year?: string } = {}) => useQuery(auditRecordQueries.nationalVerdicts(asked));
export const useMinistryGroups = () => useQuery(auditRecordQueries.ministries());
export const useMinistryGroup = (group: string) => useQuery({ ...auditRecordQueries.ministry(group), enabled: !!group });
export const useDailyWords = () => useQuery(auditRecordQueries.dailyWords());
export const useAuditReportList = () => useQuery(auditRecordQueries.reports());
