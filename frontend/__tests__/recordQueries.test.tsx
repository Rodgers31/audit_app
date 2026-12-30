import { dehydrate, HydrationBoundary, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'fs';
import { join } from 'path';
import { apiClient } from '@/lib/api/axios';
import { prefetchRecords, type RecordQueries } from '@/lib/react-query/recordsQuery';
import { auditRecordQueries, useAuditReportList, useCountyVerdicts, useDailyWords, useEveryFinding, useFindingCounts, useFindingsPage, useMinistryGroup, useMinistryGroups, useNationalVerdicts } from '@/lib/react-query/useAuditRecords';
import { budgetRecordQueries, useBudgetPeriods, useCountiesBudget, useCountyBudget, useNationalBudget } from '@/lib/react-query/useBudgetRecords';
import { debtRecordQueries, useDebtBonds, useDebtHistory, useDebtLenders, useDebtOverview, useDebtPayments } from '@/lib/react-query/useDebtRecords';
import { fiscalYearQueries, useFiscalYear, useFiscalYears } from '@/lib/react-query/useFiscalYears';

jest.mock('@/lib/api/axios', () => ({ apiClient: { get: jest.fn() } }));
const get = apiClient.get as jest.Mock;
const sample = (name: string) => JSON.parse(readFileSync(join(__dirname, 'fixtures/records', `${name}.json`), 'utf8'));
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
beforeEach(() => get.mockReset());

type Hook = () => { isError: boolean; isSuccess: boolean };
const place = { scope: 'national', group: 'health', year: '2022/23' } as const;
const when = { year: '2025-26' };
const CASES: [string, string, RecordQueries[number], Hook][] = [
  ['findings', 's2-findings-nairobi-2024-25', auditRecordQueries.findings({ county: 'nairobi' }), () => useFindingsPage({ county: 'nairobi' })],
  ['every finding', 's2-findings-unread-year', auditRecordQueries.everyFinding(place), () => useEveryFinding({ ...place })],
  ['counts', 's2-counts-tana-river', auditRecordQueries.counts({ county: 'tana-river' }), () => useFindingCounts({ county: 'tana-river' })],
  ['county verdicts', 's2-verdicts-tana-river', auditRecordQueries.countyVerdicts(), () => useCountyVerdicts()],
  ['national verdicts', 's2-verdicts-national-cut-to-3-accounts', auditRecordQueries.nationalVerdicts(), () => useNationalVerdicts()],
  ['ministry groups', 's2-ministries-cut-to-3-groups', auditRecordQueries.ministries(), () => useMinistryGroups()],
  ['one ministry group', 's2-ministry-health', auditRecordQueries.ministry('health'), () => useMinistryGroup('health')],
  ['daily words', 's2-daily-words', auditRecordQueries.dailyWords(), () => useDailyWords()],
  ['reports', 's1-report-list', auditRecordQueries.reports(), () => useAuditReportList()],
  ['budget periods', 's3-periods', budgetRecordQueries.periods(), () => useBudgetPeriods()],
  ['all counties’ budgets', 's3-counties-2025-26-cut-to-3-counties', budgetRecordQueries.counties(when), () => useCountiesBudget({ year: '2025/26' })],
  ['one county’s budget', 's3-county-nandi-2025-26', budgetRecordQueries.county('nandi', when), () => useCountyBudget('nandi', { year: '2025/26' })],
  ['the national budget', 's3-national-2025-26', budgetRecordQueries.national(when), () => useNationalBudget({ year: '2025/26' })],
  ['debt', 's4-debt-records', debtRecordQueries.overview(), () => useDebtOverview()],
  ['lenders', 's4-debt-lenders', debtRecordQueries.lenders(), () => useDebtLenders()],
  ['payments', 's4-debt-payments', debtRecordQueries.payments(), () => useDebtPayments()],
  ['bonds', 's4-debt-bonds', debtRecordQueries.bonds(), () => useDebtBonds()],
  ['debt history', 's4-debt-history', debtRecordQueries.history(), () => useDebtHistory()],
  ['budget years', 's4-fiscal-years', fiscalYearQueries.list(), () => useFiscalYears()],
  ['one budget year', 's4-fiscal-2025-26', fiscalYearQueries.year('2025-26'), () => useFiscalYear('2025/26')],
];

function Shown({ hook }: { hook: Hook }) {
  const query = hook();
  return <p>{query.isError ? 'Did not load' : query.isSuccess ? 'Loaded' : 'Waiting'}</p>;
}

it('gives every query a key of its own', () => {
  expect(new Set(CASES.map(([, , query]) => JSON.stringify(query.queryKey))).size).toBe(CASES.length);
});

describe.each(CASES)('%s', (_, name, query, hook) => {
  it('is served from the server’s prefetch, with no second request', async () => {
    get.mockResolvedValue({ data: sample(name) });
    const server = client();
    await prefetchRecords(server, [query]);
    expect(get).toHaveBeenCalledTimes(1);
    const state = JSON.parse(JSON.stringify(dehydrate(server)));
    render(<QueryClientProvider client={client()}><HydrationBoundary state={state}><Shown hook={hook} /></HydrationBoundary></QueryClientProvider>);
    expect(screen.getByText('Loaded')).toBeInTheDocument();
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('says it did not load when the answer has the wrong shape', async () => {
    get.mockResolvedValue({ data: { detail: 'something else' } });
    render(<QueryClientProvider client={client()}><Shown hook={hook} /></QueryClientProvider>);
    expect(await screen.findByText('Did not load')).toBeInTheDocument();
  });
});

it('prefetches several at once, keeps what answered and leaves out what failed', async () => {
  get.mockImplementation(async (url: string) => {
    if (url === '/debt/records') return { data: sample('s4-debt-records') };
    throw new Error('503');
  });
  const server = client();
  await prefetchRecords(server, [debtRecordQueries.overview(), fiscalYearQueries.list()]);
  expect(server.getQueryData(debtRecordQueries.overview().queryKey)).toEqual(sample('s4-debt-records'));
  expect(dehydrate(server).queries).toHaveLength(1);
});

it('gives up at the time limit and stops the request', async () => {
  let stopped = false;
  get.mockImplementation((_url: string, config?: { signal?: AbortSignal }) => new Promise((_, fail) => {
    config?.signal?.addEventListener('abort', () => { stopped = true; fail(new Error('stopped')); });
  }));
  await prefetchRecords(client(), [debtRecordQueries.overview()], 10);
  await waitFor(() => expect(stopped).toBe(true));
});
