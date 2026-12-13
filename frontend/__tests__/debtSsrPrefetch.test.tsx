/**
 * `/debt` must not ship a query in its HTML that nothing on the page reads.
 *
 * `app/debt/page.tsx` prefetched `['debt','debt-sustainability']` and
 * dehydrated it into the document. Its only reader, `useDebtSustainability()`
 * in `DebtPageClient`, went with the gauges and the peer strip in #148; the
 * prefetch stayed. So every /debt document carried the sustainability payload
 * and every render paid for the request on the server, for no pixel. Same
 * class as #222 (`/counties`) and #224 (`/audits`).
 *
 * The test does not hand-copy either list. It runs the real server component
 * with the HTTP client mocked, takes the `state` it hands to
 * `HydrationBoundary` (what Next serialises into the document), hydrates it
 * into a client QueryClient, mounts the real `DebtPageClient` tree, and asks
 * the cache which of the dehydrated queries has a mounted observer. A key with
 * none is bytes in the document that nothing renders.
 *
 * It fails against the pre-fix page: `["debt","debt-sustainability"]` is
 * dehydrated and has zero observers.
 */
import '@testing-library/jest-dom';
import { act, render, screen, waitFor } from '@testing-library/react';
import {
  DehydratedState,
  HydrationBoundary,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import React, { isValidElement, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { JUNE_2026_DEBT_HEADLINE } from '../test/fixtures/debtHeadline';
import DebtPage from '@/app/debt/page';
import NationalDebtPage from '@/app/debt/DebtPageClient';
import { getQueryClient } from '@/lib/react-query/getQueryClient';

/* ── the network ────────────────────────────────────────────────────── */

/**
 * Every fetcher in `lib/api/*` and the inline `queryFn`s on this page go
 * through this one axios instance, so mocking it covers every request
 * without naming any fetcher.
 */
const mockGet = jest.fn();
jest.mock('@/lib/api/axios', () => {
  const client = {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockGet(...args),
  };
  return { __esModule: true, apiClient: client, default: client };
});

// PDFExportButton reads `useAuth()`; nothing here signs anyone in.
jest.mock('@/lib/auth/AuthProvider', () => ({
  __esModule: true,
  useAuth: () => ({ isAuthenticated: false }),
}));

jest.mock('next/navigation', () => ({
  __esModule: true,
  usePathname: () => '/debt',
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), prefetch: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

// The component tests exercise the data rendered after entering the request context.
jest.mock('next/server', () => ({ connection: () => Promise.resolve() }));
jest.mock('next/cache', () => ({ unstable_cache: (read: () => Promise<DehydratedState>) => read }));

/**
 * The smallest bodies that take `DebtPageClient` past its loading and error
 * returns into the full page, so every child that could read a query mounts.
 * Anything not listed gets a placeholder object.
 */
const BODIES: Record<string, unknown> = {
  '/debt/headline': JUNE_2026_DEBT_HEADLINE,
  '/debt/national': {
    total_outstanding: 11_800_000_000_000,
    gdp: 17_000_000_000_000,
    summary: { external_debt: 5_600_000_000_000, domestic_debt: 6_200_000_000_000 },
    categories: {},
  },
  '/debt/loans': { loans: [] },
  '/debt/timeline': { timeline: [] },
  '/fiscal/summary': { history: [] },
  '/pending-bills': { status: 'no_data' },
  '/pending-bills/summary': {},
};

beforeEach(() => {
  // In jsdom `getQueryClient()` is the browser singleton, and the server
  // component uses it too. Left populated, a second `DebtPage()` finds fresh
  // data and prefetches nothing — which would make the request test below
  // pass for the wrong reason.
  getQueryClient().clear();
  mockGet.mockReset();
  mockGet.mockImplementation((url: string) =>
    Promise.resolve({
      data: url === '/debt/national'
        ? { status: 'success', data: BODIES[url] }
        : BODIES[url] ?? { placeholder: url },
    })
  );
});

// framer-motion's `whileInView` sections need it; jsdom does not ship one.
if (typeof globalThis.IntersectionObserver === 'undefined') {
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  } as unknown as typeof IntersectionObserver;
}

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

async function serverState(): Promise<DehydratedState> {
  const state = findHydrationState(await DebtPage());
  if (!state) throw new Error('/debt: no HydrationBoundary state');
  return state;
}

/* ── tests ──────────────────────────────────────────────────────────── */

describe('/debt SSR prefetch', () => {
  it('renders the full sourced total in the HTML even without the loan register', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url === '/debt/loans') return Promise.reject(new Error('register temporarily unavailable'));
      return Promise.resolve({ data: url === '/debt/national' ? {
        status: 'success',
        data: BODIES['/debt/national'],
        source: 'Synthetic Debt Office',
        last_updated: '2026-08-15T00:00:00',
      } : BODIES[url] ?? {} });
    });
    const tree = await DebtPage();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    try {
      const html = renderToStaticMarkup(<QueryClientProvider client={client}>{tree}</QueryClientProvider>);
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const headline = doc.querySelector('[data-testid="national-debt-outstanding"]');
      expect(headline?.textContent).toBe('KES 13.10T');
      expect(headline?.closest('[style*="opacity:0"]')).toBeNull();
      expect(headline?.parentElement?.textContent).toContain('30 June 2026');
      expect(headline?.parentElement?.textContent).toContain('Source: Central Bank of Kenya');
      expect(headline?.parentElement?.textContent).not.toMatch(/August 2026|11\.80T|Live national debt counter/i);
    } finally {
      client.clear();
    }
  });

  const populationSource = {
    publisher: 'World Bank', title: 'World Bank World Development Indicators',
    url: 'https://data.worldbank.org/indicator/SP.POP.TOTL?locations=KE', year: 2025,
    dataset: 'SP.POP.TOTL', basis: 'annual_population_estimate', unit: 'persons', release: '2026-11-11',
    sha256: '63559ef6e2852b34498ab15901a52e1326247cef3328d2027eec0db51afa0f21', locator: '$[1][0].value',
  };
  const observedPopulation = { entity_id: null, total_population: 57_532_493, year: 2025, source_evidence: populationSource };
  const newerPopulation = { ...observedPopulation, year: 2026, total_population: 58_500_000,
    source_evidence: { ...populationSource, year: 2026 } };
  it.each([
    ['older receipt matches the stock', [observedPopulation], '2025-12-31', true],
    ['wrong year', [observedPopulation], '2026-06-30', false],
    ['legacy figure', [{ ...observedPopulation, source_evidence: null }], '2025-12-31', false],
    ['ineligible amount', [{ ...observedPopulation, total_population: -1 }], '2025-12-31', false],
    ['two conflicting figures', [observedPopulation, { ...observedPopulation, total_population: 57_500_000 }],
      '2025-12-31', false],
    ['county result', [{ ...observedPopulation, entity_id: 47 }], '2025-12-31', false],
    ['absent year', [], '2025-12-31', false],
  ] as const)('explains debt per person only with one same-year national receipt (%s)', async (_, population, date, available) => {
    const headline = date === '2026-06-30' ? JUNE_2026_DEBT_HEADLINE : {
      status: 'success', observation: {
        ...JUNE_2026_DEBT_HEADLINE.observation, as_of: date, total_debt_kes: 12_000_000_000_000,
        domestic_debt_kes: null, external_debt_kes: null,
        source: { publisher: 'Synthetic Debt Office', title: 'Synthetic December 2025 stock',
          url: 'https://www.treasury.go.ke/local-test-debt.pdf', page: 1 },
      },
    };
    mockGet.mockImplementation((url: string) => Promise.resolve({
      data: url === '/debt/national' ? { status: 'success', data: BODIES[url], source: 'Synthetic Debt Office' }
        : url === '/debt/headline' ? headline : url === '/economic/population' ? population
          : url === '/economic/population/latest' ? newerPopulation : BODIES[url] ?? {},
    }));
    const state = await serverState();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(
      <QueryClientProvider client={client}>
        <HydrationBoundary state={state}><NationalDebtPage /></HydrationBoundary>
      </QueryClientProvider>,
    );
    try {
      const year = Number(date.slice(0, 4));
      await waitFor(() => expect(client.getQueryState(['debt', 'population-for-year', year])?.status).toBe('success'));
      expect(mockGet).toHaveBeenCalledWith('/economic/population', expect.objectContaining({
        params: { year, national_only: true, min_confidence: 0, limit: 2 },
      }));
      if (available) {
        expect(await screen.findByText('KES 208,578')).toBeVisible();
        const trigger = screen.getByRole('button', { name: 'Sources · Debt per person' });
        const panel = document.getElementById(trigger.getAttribute('aria-controls') ?? '');
        expect(panel).toHaveTextContent('National population: 57,532,493 · 2025');
        expect(panel?.querySelector('a[href*="worldbank"]')).toHaveAttribute('href', populationSource.url);
        expect(panel).toHaveTextContent('KES 12,000,000,000,000');
      } else {
        expect(screen.getByText('Debt per person unavailable')).toBeVisible();
        expect(screen.queryByRole('button', { name: 'Sources · Debt per person' })).not.toBeInTheDocument();
      }
    } finally {
      view.unmount();
      client.clear();
    }
  });

  it('restores the per-person amount after the exact-year release becomes available', async () => {
    const headline = {
      ...JUNE_2026_DEBT_HEADLINE,
      observation: { ...JUNE_2026_DEBT_HEADLINE.observation, as_of: '2025-12-31', total_debt_kes: 12_000_000_000_000,
        domestic_debt_kes: null, external_debt_kes: null },
    };
    let population: (typeof observedPopulation)[] = [];
    mockGet.mockImplementation((url: string) => Promise.resolve({
      data: url === '/debt/national' ? { status: 'success', data: BODIES[url] }
        : url === '/debt/headline' ? headline : url === '/economic/population' ? population : BODIES[url] ?? {},
    }));
    const state = await serverState();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(<QueryClientProvider client={client}>
      <HydrationBoundary state={state}><NationalDebtPage /></HydrationBoundary>
    </QueryClientProvider>);
    try {
      await waitFor(() => expect(client.getQueryState(['debt', 'population-for-year', 2025])?.status).toBe('success'));
      expect(await screen.findByText('Debt per person unavailable')).toBeVisible();
      population = [observedPopulation];
      await act(async () => {
        await client.invalidateQueries({ queryKey: ['debt', 'population-for-year', 2025] });
      });
      expect(await screen.findByText('KES 208,578')).toBeVisible();
    } finally {
      view.unmount();
      client.clear();
    }
  });

  it('every query the page dehydrates is read by a component the page mounts', async () => {
    const state = await serverState();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const { unmount } = render(
      <QueryClientProvider client={client}>
        <HydrationBoundary state={state}>
          <NationalDebtPage />
        </HydrationBoundary>
      </QueryClientProvider>
    );
    await act(async () => {
      await Promise.resolve();
    });

    const unread = state.queries
      .filter((q) => (client.getQueryCache().get(q.queryHash)?.getObserversCount() ?? 0) === 0)
      .map((q) => q.queryHash);

    unmount();
    client.clear();

    expect(unread).toEqual([]);
  });

  it('control: the harness sees the queries the page does read', async () => {
    // Pin that the server headline and independent register both hydrate into active readers.
    const state = await serverState();
    const hashes = state.queries.map((q) => q.queryHash);
    expect(hashes).toEqual(
      expect.arrayContaining(['["debt","headline"]', '["debt","national"]', '["debt","national-loans"]'])
    );

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={client}>
        <HydrationBoundary state={state}>
          <NationalDebtPage />
        </HydrationBoundary>
      </QueryClientProvider>
    );
    await act(async () => {
      await Promise.resolve();
    });

    const observed = (hash: string) => client.getQueryCache().get(hash)?.getObserversCount() ?? 0;
    expect(observed('["debt","headline"]')).toBeGreaterThan(0);
    expect(observed('["debt","national"]')).toBeGreaterThan(0);
    expect(observed('["debt","national-loans"]')).toBeGreaterThan(0);
    // A child's own query: the tree got past the loading/error returns and
    // mounted its children, so a child reader would have been counted too.
    expect(observed('["debt","instruments"]')).toBeGreaterThan(0);

    unmount();
    client.clear();
  });

  it('does not request the sustainability endpoint while rendering the page', async () => {
    await serverState();
    const urls = mockGet.mock.calls.map((c) => String(c[0]));
    expect(urls.filter((u) => u.includes('/debt/sustainability'))).toEqual([]);
  });
});
