import { getQueryClient } from '@/lib/react-query/getQueryClient';
import { prefetchWithTimeout } from '@/lib/react-query/prefetchWithTimeout';
import { auditsSsrQueries } from '@/lib/react-query/auditsSsrPrefetch';
import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import AuditsPageClient from './AuditsPageClient';

const SSR_TIMEOUT_MS = 5000;

export async function renderAuditsDashboard(countyId?: number) {
  const queryClient = getQueryClient();

  try {
    await prefetchWithTimeout(
      queryClient,
      Promise.allSettled(auditsSsrQueries(countyId).map((q) => queryClient.prefetchQuery(q))),
      SSR_TIMEOUT_MS
    );
  } catch {
    // Timeout or SSR error — client React Query will handle it
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <AuditsPageClient key={countyId ?? 'national'} countyId={countyId} />
    </HydrationBoundary>
  );
}
