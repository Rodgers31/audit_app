import '@testing-library/jest-dom';
import { renderHook } from '@testing-library/react';
import { dehydrate, hashKey, HydrationBoundary, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

import {
  federalAuditsHomeSummaryKey,
  federalAuditsHomeSummaryQuery,
  useFederalAuditsHomeSummary,
} from '@/lib/react-query/useAudits';

/* The Audits page's own prefetch is checked in hydratedStaleRefetch.test.tsx, from the page itself. */

const FEDERAL = { report_title: 'Report of the Auditor-General', findings: [{ id: 1 }] };
const getFederalAudits = jest.fn();
jest.mock('@/lib/api/audits', () => ({
  __esModule: true,
  ...jest.requireActual('@/lib/api/audits'),
  getFederalAudits: (...a: unknown[]) => getFederalAudits(...a),
}));

beforeEach(() => { getFederalAudits.mockReset().mockResolvedValue(FEDERAL); });

/**
 * `/audits` no longer prefetches `['audits','federal']`, but `/` prefetches
 * national audit data for `AuditReportsSection`.
 *
 * `app/page.tsx` used to write the key out as a literal while the hook read
 * `QUERY_KEYS.federal`. The two matched only because they happened to be
 * equal — the same coincidence that stopped holding on `/counties` (#222).
 * Since #221 finding #4 the homepage ships a TRIMMED summary under its own
 * key, and the page and the hook both build the query from
 * `federalAuditsHomeSummaryQuery()` (see homeAuditsPayload.test.tsx for the
 * trim itself).
 */
describe('homepage federal audits prefetch', () => {
  it('serves the SSR-prefetched federal summary to AuditReportsSection — no loading state', async () => {
    const server = new QueryClient();
    await server.prefetchQuery(federalAuditsHomeSummaryQuery());
    const state = dehydrate(server);
    getFederalAudits.mockClear();

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 15 * 60 * 1000 } },
    });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>
        <HydrationBoundary state={state}>{children}</HydrationBoundary>
      </QueryClientProvider>
    );

    const { result } = renderHook(() => useFederalAuditsHomeSummary(), { wrapper });

    // `AuditReportsSection` gates on this. If the homepage prefetch key ever
    // drifts from the hook's, the summary sits unread in the document and the
    // component re-fetches the full ~886KB response over the network.
    expect(result.current.isLoading).toBe(false);
    expect(result.current.data).toEqual(FEDERAL);
    expect(getFederalAudits).not.toHaveBeenCalled();
  });

  it('pins the serialised key, which the hook and the prefetch must share', () => {
    expect(hashKey(federalAuditsHomeSummaryKey())).toBe('["audits","federal","home-summary"]');
    expect(hashKey(federalAuditsHomeSummaryQuery().queryKey)).toBe(hashKey(federalAuditsHomeSummaryKey()));
  });
});
