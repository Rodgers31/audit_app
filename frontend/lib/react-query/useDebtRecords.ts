/** What Kenya owes. On the server: `prefetchRecords(client, [debtRecordQueries.overview()])`. */
import { useQuery } from '@tanstack/react-query';
import { getDebtBonds, getDebtHistory, getDebtLenders, getDebtOverview, getDebtPayments } from '../api/debtRecords';
import { recordQuery } from './recordsQuery';

export const debtRecordQueries = {
  overview: () => recordQuery(['debt', 'records', 'overview'], getDebtOverview),
  lenders: () => recordQuery(['debt', 'records', 'lenders'], getDebtLenders),
  payments: () => recordQuery(['debt', 'records', 'payments'], getDebtPayments),
  bonds: () => recordQuery(['debt', 'records', 'bonds'], getDebtBonds),
  history: () => recordQuery(['debt', 'records', 'history'], getDebtHistory),
};

export const useDebtOverview = () => useQuery(debtRecordQueries.overview());
export const useDebtLenders = () => useQuery(debtRecordQueries.lenders());
export const useDebtPayments = () => useQuery(debtRecordQueries.payments());
export const useDebtBonds = () => useQuery(debtRecordQueries.bonds());
export const useDebtHistory = () => useQuery(debtRecordQueries.history());
