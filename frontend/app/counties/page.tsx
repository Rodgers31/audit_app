/**
 * County Explorer — Server Component with SSR data prefetching.
 *
 * Pre-fetches the counties list on the server so the page renders
 * immediately with data — no loading spinner on first paint.
 *
 * Mirrors the homepage SSR pattern. On subsequent client-side navigations
 * React Query reuses the same one-hour freshness window as the server.
 */
import { Metadata } from 'next';
import { unstable_cache } from 'next/cache';
import { connection } from 'next/server';
import { promisify } from 'node:util';
import { gzip, gunzip } from 'node:zlib';
import { ISR_REVALIDATE_SECONDS } from '@/lib/react-query/isr';
import { getCounties } from '@/lib/api/counties';
import { getQueryClient } from '@/lib/react-query/getQueryClient';
import { prefetchWithTimeout } from '@/lib/react-query/prefetchWithTimeout';
import { countiesFilteredKey } from '@/lib/react-query/useCounties';
import { dehydrate, type DehydratedState, HydrationBoundary } from '@tanstack/react-query';
import CountyExplorerPage from './CountiesPageClient';

export const metadata: Metadata = {
  title: 'County Explorer — AuditGava',
  description:
    'Compare all 47 Kenyan counties by budget, spending efficiency, audit findings, and financial health. County budget/debt figures are modelled estimates (CRA equitable-share formula); audit findings are from the Office of the Auditor-General.',
};

const SSR_TIMEOUT_MS = 5000;

const compress = promisify(gzip);
const decompress = promisify(gunzip);

// Keep the checked county receipts in the snapshot. The underlying 47-row
// response exceeds the Next data cache limit when stored as escaped JSON.
const getCountySnapshot = unstable_cache(async () => {
  const queryClient = getQueryClient();
  const counties = await prefetchWithTimeout(
    queryClient,
    queryClient.fetchQuery({
      queryKey: countiesFilteredKey(),
      queryFn: ({ signal }) => getCounties(undefined, signal),
    }),
    SSR_TIMEOUT_MS
  );
  if (counties === undefined) throw new Error('County list prefetch timed out');
  const bytes = await compress(JSON.stringify(dehydrate(queryClient)));
  return bytes.toString('base64');
}, ['county-explorer-snapshot', process.env.VERCEL_GIT_COMMIT_SHA ?? 'local'], {
  revalidate: ISR_REVALIDATE_SECONDS,
});

export default async function CountiesPage() {
  // An unavailable source can recover on the next visit. Only completed
  // reads enter the shared cache, including a valid empty county list.
  await connection();
  let state: DehydratedState = { mutations: [], queries: [] };
  try {
    const snapshot = await getCountySnapshot();
    const json = await decompress(Buffer.from(snapshot, 'base64'));
    state = JSON.parse(json.toString('utf8'));
  } catch {
    // The client retains its existing loading, retry and error behavior.
  }

  return (
    <HydrationBoundary state={state}>
      <CountyExplorerPage />
    </HydrationBoundary>
  );
}
