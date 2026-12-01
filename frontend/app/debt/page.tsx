/**
 * National Debt — Server Component with SSR data prefetching.
 *
 * Pre-fetches the queries `DebtPageClient` reads and renders a snapshot
 * at request time. A build-time backend timeout must not publish a
 * loading-only document for the hourly revalidation window.
 *
 * Only what the client reads: every key here is serialised into the HTML.
 * `['debt','debt-sustainability']` used to be prefetched too, after its only
 * reader went in #148, so it rode in every /debt document unread.
 * `__tests__/debtSsrPrefetch.test.tsx` fails if a prefetched key has no
 * mounted reader.
 */
import {
  getDebtTimeline,
  getNationalDebtOverview,
  getNationalLoans,
  getPendingBills,
  getPendingBillsSummary,
} from '@/lib/api/debt';
import { getFiscalSummary } from '@/lib/api/fiscal';
import { getQueryClient } from '@/lib/react-query/getQueryClient';
import { ISR_REVALIDATE_SECONDS } from '@/lib/react-query/isr';
import { prefetchWithTimeout } from '@/lib/react-query/prefetchWithTimeout';
import { dehydrate, HydrationBoundary, type DehydratedState } from '@tanstack/react-query';
import { Metadata } from 'next';
import { unstable_cache } from 'next/cache';
import { connection } from 'next/server';
import NationalDebtPage from './DebtPageClient';

export const metadata: Metadata = {
  title: 'National Debt — AuditGava',
  description:
    "Track Kenya's public debt, external vs domestic debt, debt-to-GDP ratio, loan details, and sustainability indicators.",
};

const SSR_TIMEOUT_MS = 5000;
const nationalDebtKey = ['debt', 'national'] as const;
const emptySnapshot: DehydratedState = { mutations: [], queries: [] };

class MissingDebtOverview extends Error {
  declare readonly snapshot: DehydratedState;

  constructor(snapshot: DehydratedState) {
    super('No national debt response was available for server rendering');
    Object.defineProperty(this, 'snapshot', { value: snapshot });
  }
}

const getDebtSnapshot = unstable_cache(async () => {
  const queryClient = getQueryClient();

  await prefetchWithTimeout(
    queryClient,
    Promise.allSettled([
      queryClient.prefetchQuery({
        queryKey: nationalDebtKey,
        queryFn: ({ signal }) => getNationalDebtOverview(signal),
      }),
      queryClient.prefetchQuery({
        queryKey: ['debt', 'national-loans'],
        queryFn: ({ signal }) => getNationalLoans(signal),
      }),
      queryClient.prefetchQuery({
        queryKey: ['debt', 'national-timeline'],
        queryFn: ({ signal }) => getDebtTimeline(signal),
      }),
      queryClient.prefetchQuery({
        queryKey: ['fiscal', 'summary'],
        queryFn: ({ signal }) => getFiscalSummary(signal),
      }),
      queryClient.prefetchQuery({
        queryKey: ['debt', 'pending-bills'],
        queryFn: ({ signal }) => getPendingBills(signal),
      }),
      queryClient.prefetchQuery({
        queryKey: ['debt', 'pending-bills-summary'],
        queryFn: ({ signal }) => getPendingBillsSummary(signal),
      }),
    ]),
    SSR_TIMEOUT_MS
  );

  const snapshot = dehydrate(queryClient);
  const overview = queryClient.getQueryData<{
    status?: unknown;
    data?: { total_outstanding?: unknown } | null;
  }>(nationalDebtKey);
  const headline = overview?.data?.total_outstanding;
  if (overview?.status !== 'success' || typeof headline !== 'number' || !Number.isFinite(headline) || headline < 0) {
    // Keep useful fallback data on the first visit while allowing fresher
    // client observations to survive navigation from another page.
    snapshot.queries = snapshot.queries.map(query => ({
      ...query,
      state: { ...query.state, dataUpdatedAt: 0 },
    }));
    throw new MissingDebtOverview(snapshot);
  }
  return snapshot;
}, ['debt-page-snapshot', process.env.VERCEL_GIT_COMMIT_SHA ?? 'local'], {
  revalidate: ISR_REVALIDATE_SECONDS,
});

export default async function DebtPage() {
  // Cache successful public data within this release. A failed request can
  // recover on the next visit without first expiring a prerendered page.
  await connection();
  let snapshot = emptySnapshot;
  try {
    snapshot = await getDebtSnapshot();
  } catch (error) {
    // Render the successful prefetches without caching the failed headline.
    if (error instanceof MissingDebtOverview) snapshot = error.snapshot;
  }

  return (
    <HydrationBoundary state={snapshot}>
      <NationalDebtPage />
    </HydrationBoundary>
  );
}
