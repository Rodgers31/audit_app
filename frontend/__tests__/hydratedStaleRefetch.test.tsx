/**
 * A cached page must not re-download, after hydration, the data it shipped.
 *
 * #221 follow-up. OBSERVED on production: `/` served from the Vercel cache
 * (`x-vercel-cache: HIT`, `age: 1467`) re-downloaded `/api/v1/audits/federal`
 * client-side after hydration — 139,329 B gzip — and `/counties` at
 * `age: 2920` re-downloaded `/api/v1/counties`.
 *
 * The mechanism these tests pin: a server-prefetched query is dehydrated with
 * `dataUpdatedAt` = the moment the page was rendered. An ISR document is
 * served unchanged for up to `revalidate` seconds, so the hydrated entry is
 * as old as the document. React Query refetches on mount any entry older than
 * the reading hook's `staleTime`. Every hook below `revalidate` therefore
 * refetches on most visits inside each ISR window, and a route with no
 * `revalidate` at all (a static page, rendered once per deploy) refetches on
 * every visit once the deploy is older than the shortest `staleTime`.
 *
 * The harness drives each real server component (`await Page()`) with the
 * HTTP client mocked, takes the `state` it hands to `HydrationBoundary` —
 * what Next serialises into the document — ages it, hydrates it into the real
 * browser `QueryClient`, mounts the hooks the page's client reads on first
 * render, and records which endpoints are requested. Nothing here is a
 * hand-written copy of a page's prefetch list; the keys come from the page.
 */
import '@testing-library/jest-dom';
import { act, renderHook } from '@testing-library/react';
import {
  DehydratedState,
  hashKey,
  HydrationBoundary,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query';
import { readFileSync } from 'fs';
import { join } from 'path';
import React, { isValidElement, ReactElement, ReactNode } from 'react';
import { unstable_cache } from 'next/cache';

import { JUNE_2026_DEBT_HEADLINE } from '../test/fixtures/debtHeadline';
import { answering } from '../test/moneyPages';
import { debtPageQueries } from '@/lib/debt/pageQueries';
import { homeQueries } from '@/components/dashboard/homeQueries';
import { homeRecords } from '../test/fixtures/homeRecords';
import { getQueryClient } from '@/lib/react-query/getQueryClient';
import { ISR_REVALIDATE_SECONDS, SSR_HYDRATED_STALE_TIME_MS } from '@/lib/react-query/isr';
import {
} from '@/lib/react-query/useAudits';
import { auditRecordQueries, useAuditReportList, useCountyVerdicts, useFindingCounts, useMinistryGroups, useNationalVerdicts } from '@/lib/react-query/useAuditRecords';
import { useNationalBudgetSummary } from '@/lib/react-query/useBudget';
import { useBudgetPeriods, useNationalBudget } from '@/lib/react-query/useBudgetRecords';
import { useCounties, } from '@/lib/react-query/useCounties';
import {
  useDebtHeadline,
  useDebtTimeline,
  useNationalDebtOverview,
  useNationalLoans,
} from '@/lib/react-query/useDebt';
import {
  useDebtBonds,
  useDebtHistory,
  useDebtLenders,
  useDebtOverview,
  useDebtPayments,
} from '@/lib/react-query/useDebtRecords';
import { useFiscalYear, useFiscalYears } from '@/lib/react-query/useFiscalYears';
import { useFiscalSummary } from '@/lib/react-query/useFiscal';

/* ── the network ────────────────────────────────────────────────────── */

/**
 * Every fetcher in `lib/api/*` goes
 * through this one axios instance, so mocking it records every request the
 * hooks make without naming any fetcher.
 */
const mockGet = jest.fn();
jest.mock('@/lib/api/axios', () => {
  const client = {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockGet(...args),
  };
  return { __esModule: true, apiClient: client, default: client };
});

// `/debt` imports its Download button → AuthProvider, which builds a
// Supabase browser client at module load. Nothing here signs anyone in.
jest.mock('@/lib/supabase/client', () => ({
  __esModule: true,
  createClient: () => ({}),
}));

jest.mock('next/server', () => ({ connection: () => Promise.resolve() }));
jest.mock('next/cache', () => ({ unstable_cache: jest.fn((read: () => Promise<DehydratedState>) => read) }));

const FY = 'FY 2024/25';

/** The audit pages check the shape of what they read, so they get real answers. */
const RECORDS: [string, string][] = [
  ['/audit-records/verdicts?scope=county', 's2-verdicts-tana-river'],
  ['/audit-records/verdicts?scope=national', 's2-verdicts-national-cut-to-3-accounts'],
  ['/audit-records/counts', 's2-counts-all-counties-cut-to-3'],
  ['/audit-records/ministries', 's2-ministries-cut-to-3-groups'],
  ['/audit-reports', 's1-report-list'],
];
const record = (url: string) => {
  const name = RECORDS.find(([start]) => url.startsWith(start))?.[1];
  return name && JSON.parse(readFileSync(join(__dirname, 'fixtures/records', `${name}.json`), 'utf8'));
};

/** Server phase: answer everything, so every prefetch lands in the state. */
function serveEverything(route: Route) {
  if (route.answers) { mockGet.mockImplementation(answering()); return; }
function serveEverything(answers?: Route['answers']) {
  mockGet.mockImplementation((url: string, config?: { params?: Record<string, unknown> }) => {
    if (answers) return Promise.resolve({ data: answers(url, config?.params) });
    const known = record(url);
    if (known) return Promise.resolve({ data: known });
    if (url === '/debt/headline') return Promise.resolve({ data: JUNE_2026_DEBT_HEADLINE });
    if (url === '/debt/national') {
      return Promise.resolve({ data: { status: 'success', data: { total_outstanding: 12_000_000_000_000 } } });
    }
    return Promise.resolve({
      data: url.includes('fiscal-years')
        ? { years: [{ label: FY }], default: FY }
        : // `getCounties` maps over the body; every other fetcher passes it through.
          /^\/counties(\?|$)/.test(url)
          ? []
          : { data: [], placeholder: url },
    });
  });
}

/** Client phase: record, never answer — we only care whether it was asked. */
function recordOnly(refuse = false) {
  mockGet.mockReset();
  // Home reads five at a time, so a read has to end before the sixth can be asked.
  mockGet.mockImplementation(() => refuse ? Promise.reject(new Error('refused by the test')) : new Promise(() => {}));
}

const requested = () => mockGet.mock.calls.map((c) => String(c[0]));

/* ── the routes ─────────────────────────────────────────────────────── */

interface Reader {
  /** What the page's client component calls on its first render. */
  useReader: () => unknown;
  /** How many endpoints it asks. One, unless said. */
  requests?: number;
}

interface Route {
  path: string;
  load: () => Promise<{
    default: () => Promise<ReactElement>;
    revalidate?: number;
  }>;
  snapshotRevalidate?: () => number | false | undefined;
  /** The page checks the shape of its answers, so it is given the ones the server really sent. */
  answers?: boolean;
  /**
   * The hooks the page's client tree calls on first render, keyed by the
   * serialised query key each one reads. A dehydrated key with no entry here
   * fails the coverage test below rather than being silently skipped.
   */
  readers: Record<string, Reader>;
  /** Real answers, for a page whose readers check the shape of what they get. */
  answers?: (url: string, params?: Record<string, unknown>) => unknown;
  /** Dehydrated keys no client component reads. Each needs a reason. */
  unread?: Record<string, string>;
}

/** How long `pageSnapshot` keeps this page's figures. */
const snapshotWindow = (name: string) => jest.mocked(unstable_cache).mock.calls.find(([, key]) => key?.[0] === name)?.[2]?.revalidate;

const ROUTES: Route[] = [
  {
    path: '/',
    load: () => import('@/app/page') as never,
    // The page's sections call `useQuery` with these same objects.
    readers: Object.fromEntries([
      homeQueries.debt(), homeQueries.lenders(), homeQueries.payments(), homeQueries.history(), homeQueries.plan(),
      homeQueries.verdicts(), homeQueries.counts(), homeQueries.budgets(), homeQueries.national(),
      homeQueries.auditLetters(), homeQueries.moneyLetters(), homeQueries.county('nairobi', '2024/25', 'warning'),
    ].map(query => [hashKey(query.queryKey), { useReader: () => useQuery(query as never) }])),
    answers: homeRecords,
  },
  {
    path: '/audits',
    load: () => import('@/app/audits/page') as never,
    readers: {
      [hashKey(auditRecordQueries.countyVerdicts().queryKey)]: { useReader: () => useCountyVerdicts() },
      [hashKey(auditRecordQueries.counts({ scope: 'county' }).queryKey)]: { useReader: () => useFindingCounts({ scope: 'county' }) },
      [hashKey(auditRecordQueries.nationalVerdicts().queryKey)]: { useReader: () => useNationalVerdicts() },
      [hashKey(auditRecordQueries.reports().queryKey)]: { useReader: () => useAuditReportList() },
    },
  },
  {
    path: '/audits/ministries',
    load: () => import('@/app/audits/ministries/page') as never,
    readers: { [hashKey(auditRecordQueries.ministries().queryKey)]: { useReader: () => useMinistryGroups() } },
  },
  {
    path: '/accountability/unaccounted-funds',
    load: () => import('@/app/accountability/unaccounted-funds/page') as never,
    readers: { [hashKey(auditRecordQueries.reports().queryKey)]: { useReader: () => useAuditReportList() } },
  },
  {
    path: '/debt',
    load: () => import('@/app/debt/page') as never,
    snapshotRevalidate: () => snapshotWindow('debt-page'),
    answers: true,
    readers: {
      '["debt","records","overview"]': { useReader: useDebtOverview },
      '["debt","records","lenders"]': { useReader: useDebtLenders },
      '["debt","records","payments"]': { useReader: useDebtPayments },
      '["debt","records","bonds"]': { useReader: useDebtBonds },
      '["debt","records","history"]': { useReader: useDebtHistory },
      '["debt","page","loans"]': { useReader: () => useQuery(debtPageQueries.loans()) },
      '["debt","page","unpaid-bills"]': { useReader: () => useQuery(debtPageQueries.unpaid()), requests: 2 },
    },
  },
  {
    path: '/budget',
    load: async () => {
      const { default: page } = await import('@/app/budget/page');
      return { default: () => page({ searchParams: Promise.resolve({ year: '2025-26' }) }) } as never;
    },
    snapshotRevalidate: () => snapshotWindow('budget-page-2025-26'),
    answers: true,
    readers: {
      '["fiscal","years"]': { useReader: useFiscalYears },
      '["fiscal","years","2025-26"]': { useReader: () => useFiscalYear('2025-26') },
      '["budget","records","periods"]': { useReader: useBudgetPeriods },
      '["budget","records","national","2025-26","full-year"]': { useReader: () => useNationalBudget({ year: '2025-26' }) },
    },
  },
];

/* ── harness ────────────────────────────────────────────────────────── */

/** The `state` a server component hands to `HydrationBoundary`. */
function findHydrationState(node: ReactNode): DehydratedState | undefined {
  if (!isValidElement(node)) return undefined;
  const props = node.props as { state?: DehydratedState; children?: ReactNode };
  if (node.type === HydrationBoundary) return props.state;
  for (const child of React.Children.toArray(props.children)) {
    const found = findHydrationState(child);
    if (found) return found;
  }
  return undefined;
}

async function renderServerState(route: Route) {
  getQueryClient().clear();
  serveEverything(route);
  serveEverything(route.answers);
  const mod = await route.load();
  const state = findHydrationState(await mod.default());
  if (!state) throw new Error(`${route.path}: no HydrationBoundary state`);
  return { state, revalidate: route.snapshotRevalidate?.() ?? mod.revalidate };
}

/** The document as it is served `ageMs` after it was rendered. */
function aged(state: DehydratedState, ageMs: number): DehydratedState {
  const copy: DehydratedState = JSON.parse(JSON.stringify(state));
  for (const q of copy.queries) q.state.dataUpdatedAt = Date.now() - ageMs;
  return copy;
}

/**
 * Hydrate `state` into the real browser QueryClient (the `getQueryClient()`
 * singleton `QueryProvider` uses, with its real defaults), mount every reader,
 * and return the endpoints the mount asked for.
 */
async function refetchesOnMount(route: Route, state: DehydratedState): Promise<string[]> {
  const client = getQueryClient();
  client.clear();
  recordOnly(!!route.answers);

  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <HydrationBoundary state={state}>{children}</HydrationBoundary>
    </QueryClientProvider>
  );
  const readers = Object.values(route.readers);
  const { unmount } = renderHook(() => readers.map((r) => r.useReader()), {
    wrapper,
  });
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  unmount();
  client.clear();
  return requested();
}

const MIN = 60 * 1000;

/* ── 1. the key inventory comes from the page, and is fully covered ──── */

describe.each(ROUTES)('$path', (route) => {
  it('every query the page dehydrates is read by a mounted hook, or its absence is explained', async () => {
    const { state } = await renderServerState(route);
    const dehydrated = state.queries.map((q) => q.queryHash).sort();
    const accounted = [...Object.keys(route.readers), ...Object.keys(route.unread ?? {})].sort();
    expect(dehydrated).toEqual(accounted);
  });

  /* ── 2. control: the mechanism, both ways ─────────────────────────── */

  it('control: a freshly rendered document hydrates with no request', async () => {
    const { state } = await renderServerState(route);
    expect(await refetchesOnMount(route, aged(state, 0))).toEqual([]);
  });

  it('control: a document older than a day re-requests every query it hydrated', async () => {
    // Pins that hydrated data does go stale — the fix must not be
    // `staleTime: Infinity`. A day is past any revalidate window here.
    const { state } = await renderServerState(route);
    const reqs = await refetchesOnMount(route, aged(state, 24 * 60 * MIN));
    expect(reqs).toHaveLength(Object.values(route.readers).reduce((sum, { requests = 1 }) => sum + requests, 0));
  });

  /* ── 3. the defect ────────────────────────────────────────────────── */

  it('declares the shared window for its server-rendered data', async () => {
    const { revalidate } = await renderServerState(route);
    expect(revalidate).toBe(ISR_REVALIDATE_SECONDS);
  });

  it('data served inside the revalidation window hydrates with no request', async () => {
    const { state, revalidate } = await renderServerState(route);
    // The oldest a document can be while still inside the window. (Past it,
    // Vercel serves it STALE while regenerating — the day-old control covers
    // that the client then does refetch.)
    expect(revalidate).toBe(ISR_REVALIDATE_SECONDS);
    expect(await refetchesOnMount(route, aged(state, ISR_REVALIDATE_SECONDS * 1000 - MIN))).toEqual([]);
  });
});
