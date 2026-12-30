/** The Controller of Budget's figures. On the server: `prefetchRecords(client, [budgetRecordQueries.periods()])`. */
import { useQuery } from '@tanstack/react-query';
import { getBudgetPeriods, getCountiesBudget, getCountyBudget, getNationalBudget, type BudgetYear } from '../api/budgetRecords';
import { yearInAddress } from '../api/records';
import { recordQuery } from './recordsQuery';

/** "2025/26" and "2025-26" are one year, so they are one key. */
const key = ({ year, part }: BudgetYear) => [yearInAddress(year), part ?? 'full-year'] as const;

export const budgetRecordQueries = {
  periods: () => recordQuery(['budget', 'records', 'periods'], getBudgetPeriods),
  counties: (when: BudgetYear) => recordQuery(['budget', 'records', 'counties', ...key(when)], signal => getCountiesBudget(when, signal)),
  county: (id: string, when: BudgetYear) => recordQuery(['budget', 'records', 'county', id, ...key(when)], signal => getCountyBudget(id, when, signal)),
  national: (when: BudgetYear) => recordQuery(['budget', 'records', 'national', ...key(when)], signal => getNationalBudget(when, signal)),
};

export const useBudgetPeriods = () => useQuery(budgetRecordQueries.periods());
export const useCountiesBudget = (when: BudgetYear) => useQuery({ ...budgetRecordQueries.counties(when), enabled: !!when.year });
export const useCountyBudget = (id: string, when: BudgetYear) => useQuery({ ...budgetRecordQueries.county(id, when), enabled: !!id && !!when.year });
export const useNationalBudget = (when: BudgetYear) => useQuery({ ...budgetRecordQueries.national(when), enabled: !!when.year });
