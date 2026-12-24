/** Treasury's budget totals. On the server: `prefetchRecords(client, [fiscalYearQueries.list()])`. */
import { useQuery } from '@tanstack/react-query';
import { getFiscalYear, getFiscalYears } from '../api/fiscalYears';
import { yearInAddress } from '../api/records';
import { recordQuery } from './recordsQuery';

export const fiscalYearQueries = {
  list: () => recordQuery(['fiscal', 'years'], getFiscalYears),
  year: (which: string) => recordQuery(['fiscal', 'years', yearInAddress(which)], signal => getFiscalYear(which, signal)),
};

export const useFiscalYears = () => useQuery(fiscalYearQueries.list());
export const useFiscalYear = (which: string) => useQuery({ ...fiscalYearQueries.year(which), enabled: !!which });
