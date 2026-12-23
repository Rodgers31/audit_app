import { queryOptions, type FetchQueryOptions, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { SSR_HYDRATED_STALE_TIME_MS } from './isr';
import { prefetchWithTimeout } from './prefetchWithTimeout';

/**
 * One records query. The server's prefetch and the page's hook are both given
 * this same object, so they can't drift apart: same key, same read.
 */
export const recordQuery = <T, const K extends QueryKey>(queryKey: K, read: (signal?: AbortSignal) => Promise<T>) =>
  queryOptions({ queryKey, queryFn: ({ signal }) => read(signal), staleTime: SSR_HYDRATED_STALE_TIME_MS });

/** Queries of different answers, in one list. */
export type RecordQueries = readonly FetchQueryOptions<any, any, any, any>[];

/**
 * Reads these on the server, so the page arrives with its figures. Give it
 * every query the page needs at once: they share one time limit. What fails or
 * is too slow is left out, and the page's own hook then reads it.
 */
export async function prefetchRecords(queryClient: QueryClient, queries: RecordQueries, timeoutMs = 5000): Promise<void> {
  await prefetchWithTimeout(queryClient, Promise.allSettled(queries.map(query => queryClient.prefetchQuery(query))), timeoutMs);
}
