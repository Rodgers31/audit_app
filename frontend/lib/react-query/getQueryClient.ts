/**
 * Shared QueryClient factory for both server (RSC prefetch) and client renders.
 *
 * Pattern (per TanStack's Next.js App Router guide):
 *   - On the server, every request gets a fresh client so one user's
 *     prefetch cache doesn't leak into another's.
 *   - In the browser, we hold onto a singleton so navigations can reuse
 *     cached queries and HydrationBoundary finds the same client that
 *     our `QueryProvider` registered.
 *
 * The shared config here is the single source of truth — `QueryProvider`
 * also calls `getQueryClient()` instead of new-ing up its own, so the
 * server-dehydrated cache hydrates cleanly into the client-provided one.
 */
import { QueryCache, QueryClient, isServer, isCancelledError } from '@tanstack/react-query';
import { isAxiosError, isCancel } from 'axios';
import { capacityRetryAfterMs } from '@/lib/api/retryAfter';
import { isPublicDataFamily } from '@/lib/monitoring/sentry';

function makeQueryClient() {
  return new QueryClient({
    // QueryCache runs once when the logical read has exhausted all retries.
    queryCache: new QueryCache({
      onError(error, query) {
        const family = query.queryKey[0];
        if (!process.env.NEXT_PUBLIC_SENTRY_DSN || !isPublicDataFamily(family)) return;
        if (isCancelledError(error) || isCancel(error) || error?.name === 'AbortError') return;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
        const httpError = isAxiosError(error) ? error : undefined;
        const status = httpError?.response?.status;
        // A bare 503 is the API's ordinary signal for an unpublished dataset.
        if (status !== undefined && status < 500) return;
        if (status === 503 && httpError && capacityRetryAfterMs(httpError) === undefined) return;
        const { captureException } = require('@sentry/nextjs') as typeof import('@sentry/nextjs');
        captureException(error, { tags: { data_family: family, http_status: status } });
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 10 * 60 * 1000,
        gcTime: 60 * 60 * 1000,
        // Axios owns the three-attempt GET budget for browser, SSR and direct calls.
        // Retrying here would repeat that entire request and multiply HTTP traffic.
        retry: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
      mutations: { retry: false },
    },
  });
}

let browserQueryClient: QueryClient | undefined = undefined;

export function getQueryClient(): QueryClient {
  if (isServer) return makeQueryClient();
  if (!browserQueryClient) browserQueryClient = makeQueryClient();
  return browserQueryClient;
}
