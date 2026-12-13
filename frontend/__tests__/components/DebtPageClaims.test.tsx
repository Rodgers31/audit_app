import '@testing-library/jest-dom';
import { act, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import NationalDebtPage from '@/app/debt/DebtPageClient';
import history from '@/e2e/fixtures/debt_gdp_history.json';

const mockGet = jest.fn();
jest.mock('@/lib/api/axios', () => {
  const client = { get: (...args: unknown[]) => mockGet(...args) };
  return { __esModule: true, apiClient: client, default: client };
});
jest.mock('@/lib/auth/AuthProvider', () => ({
  useAuth: () => ({ isAuthenticated: false }),
}));
jest.mock('next/navigation', () => ({
  usePathname: () => '/debt',
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), prefetch: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

if (typeof globalThis.IntersectionObserver === 'undefined') {
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
}

// The real API contract: the register total and GDP are not the numerator
// and denominator of the separately published WEO observation.
const IMF_DSA = {
  overall_risk_of_debt_distress: 'High',
  risk_of_external_debt_distress: 'High',
  source: {
    series: 'IMF Country Report No. 24/316',
    url: 'https://www.imf.org/-/media/files/publications/cr/2024/english/1kenea2024003-print-pdf.pdf',
    page: 132,
    dsa_date: '2024-10-18',
    published: '2024-11-01',
  },
  latest_confirmed: { as_of: '2026-03-31' },
};
const OVERVIEW = {
  total_outstanding: 12_000_000_000_000,
  gdp: 20_000_000_000_000,
  debt_to_gdp_ratio: 69.3,
  debt_to_gdp_year: 2025,
  debt_to_gdp_basis: 'IMF General Government Gross Debt, % of GDP (GGXWDG_NGDP) — vintage-consistent',
  debt_to_gdp_source: 'IMF World Economic Outlook',
  figure_qualifications: { derived_ratio: {
    status: 'qualified', reason: 'published_imf_ratio_outside_seven_table_contract',
  } },
  debt_sustainability: { imf_dsa: IMF_DSA },
  summary: {},
  categories: {},
};

let client: QueryClient;
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockGet.mockReset();
  mockGet.mockImplementation((url: string) => Promise.resolve({
    data: url === '/data/freshness' ? { sources: [] } : {},
  }));
  client.setQueryData(['debt', 'national-loans'], { loans: [] });
  client.setQueryData(['debt', 'national-timeline'], { timeline: [] });
  client.setQueryData(['fiscal', 'summary'], { history: [] });
  client.setQueryData(['debt', 'pending-bills'], { status: 'no_data' });
  client.setQueryData(['debt', 'pending-bills-summary'], {});
});
afterEach(() => client.clear());

async function mount(patch: Record<string, unknown> = {}) {
  client.setQueryData(['debt', 'national'], { data: { ...OVERVIEW, ...patch } });
  const view = render(<QueryClientProvider client={client}><NationalDebtPage /></QueryClientProvider>);
  await act(async () => { await Promise.resolve(); });
  return view;
}

function ratioSection() {
  return screen.getByRole('region', { name: 'Debt-to-GDP' });
}

describe('debt page financial claims (#289)', () => {
  it('shows the reported nominal ratio with its own basis, year and source', async () => {
    await mount();
    expect(ratioSection()).toHaveTextContent('69.3%');
    expect(ratioSection()).not.toHaveTextContent('vs PFM Act 55%');
    expect(ratioSection()).toHaveTextContent('Nominal debt');
    expect(ratioSection()).toHaveTextContent('IMF WEO series for general government gross debt as a share of GDP');
    expect(ratioSection()).toHaveTextContent('Data snapshot date unconfirmed');
    expect(ratioSection()).toHaveTextContent('Reference year: 2025');
    expect(ratioSection()).toHaveTextContent('IMF World Economic Outlook');
    expect(within(ratioSection()).getByRole('link', { name: 'IMF World Economic Outlook · GGXWDG_NGDP' }))
      .toHaveAttribute('href', 'https://www.imf.org/external/datamapper/GGXWDG_NGDP@WEO/KEN');
    expect(ratioSection()).toHaveTextContent('Comparable annual observations are unavailable here.');
    expect(within(ratioSection()).queryByRole('img')).toBeNull();
  });

  it('shows only compatible annual actuals with their calendar-year basis and workbook', async () => {
    await mount({ debt_to_gdp_ratio: 71.3, debt_to_gdp_vintage: history.acquired_at,
      debt_to_gdp_history: history });
    const section = within(ratioSection());
    expect(section.getByRole('img', { name: 'Observed annual debt-to-GDP' })).toBeInTheDocument();
    expect(section.getByText(/Calendar years.*fiscal years/)).toBeVisible();
    expect(section.getByText(/Kenya coverage.*central government/)).toBeVisible();
    expect(ratioSection()).toHaveTextContent('IMF WEO reports Kenya’s central government gross debt as a share of GDP');
    expect(ratioSection()).not.toHaveTextContent('series for general government gross debt');
    expect(section.getByRole('link', { name: /October 2026.*IMF workbook/ }))
      .toHaveAttribute('href', history.release.url);
    expect(section.getByText(/Countries.*7698/)).toBeVisible();
  });

  it.each([
    { latest_actual_year: undefined },
    { latest_actual_year: 2024 },
    { acquired_at: '2027-02-02T12:00:00.000001+00:00' },
    { coverage: 'general_government' },
    { points: [...history.points, { year: 2026, value: 72.9 }] },
    { points: [...history.points.slice(0, -1), { year: 2025, value: 72.9 }] },
    { release: { ...history.release, url: 'https://data.imf.org.evil.example/WEOOct2026all.xlsx' } },
  ])('withholds history with incompatible evidence %p', async (patch) => {
    await mount({ debt_to_gdp_ratio: 71.3, debt_to_gdp_vintage: history.acquired_at,
      debt_to_gdp_history: { ...history, ...patch } });
    expect(ratioSection()).toHaveTextContent('71.3%');
    expect(within(ratioSection()).queryByRole('img')).toBeNull();
    expect(ratioSection()).toHaveTextContent('Comparable annual observations are unavailable here.');
  });

  it('shows the acquisition date separately from the series reference year', async () => {
    await mount({ debt_to_gdp_vintage: '2026-10-27T04:38:48.017247+00:00' });
    expect(ratioSection()).toHaveTextContent('Reference year: 2025 · Data snapshot: 27 October 2026');
  });

  it('keeps a malformed snapshot timestamp unconfirmed', async () => {
    await mount({ debt_to_gdp_vintage: '2026-10-27Tinvalid', as_of: '2026-11-19' });
    expect(ratioSection()).toHaveTextContent('Data snapshot date unconfirmed');
    expect(ratioSection()).not.toHaveTextContent('19 November 2026');
  });

  it.each([35, 50, 69.3])('does not classify a nominal ratio of %s with a colored gauge', async (ratio) => {
    await mount({ debt_to_gdp_ratio: ratio });
    expect(ratioSection()).toHaveTextContent(`${ratio.toFixed(1)}%`);
    expect(ratioSection().querySelector('[style*="background"]')).toBeNull();
  });

  it.each([null, undefined, NaN, Infinity, -Infinity, -1, true, '69.3', {}, []])('keeps missing or invalid %s ratios absent even with register/GDP inputs', async (ratio) => {
    await mount({ debt_to_gdp_ratio: ratio });
    expect(ratioSection()).toHaveTextContent('Debt-to-GDP unavailable');
    expect(ratioSection()).not.toHaveTextContent(/\d+(\.\d+)?%/);
    expect(screen.getByText('High', { exact: true })).toBeInTheDocument();
  });

  it('preserves a reported zero without manufacturing a risk classification', async () => {
    await mount({ debt_to_gdp_ratio: 0 });
    expect(ratioSection()).toHaveTextContent('0.0%');
    expect(ratioSection()).not.toHaveTextContent('Low');
  });

  it('does not turn a withheld timeline endpoint into a minus-100-percent annual change', async () => {
    client.setQueryData(['debt', 'national-timeline'], { timeline: [
      { year: 2024, total: 100e9, external: 40e9, domestic: 60e9, gdp: null, gdp_ratio: null, unit: 'KES' },
      { year: 2025, total: null, external: null, domestic: null, gdp: null, gdp_ratio: null,
        unit: 'KES', absent_reasons: { total: 'debt_requires_declared_raw_kes' } },
    ] });
    await mount();
    expect(screen.queryByText(/100\.0% YoY/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Added KES/)).not.toBeInTheDocument();
  });

  it('does not borrow the total-debt date/source when ratio metadata is missing', async () => {
    await mount({ debt_to_gdp_year: null, debt_to_gdp_source: null, debt_to_gdp_basis: null,
      as_of: '2026-09-27', source: 'Unrelated register source' });
    expect(ratioSection()).toHaveTextContent('Debt-to-GDP unavailable');
    expect(ratioSection()).not.toHaveTextContent(/\d+(\.\d+)?%/);
    expect(ratioSection()).not.toHaveTextContent('Unrelated register source');
  });

  it('retains the dated, linked assessment independently of the ratio', async () => {
    await mount({ debt_to_gdp_ratio: 35 });
    expect(screen.getByText('High', { exact: true })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'IMF–World Bank DSA, Oct 2024' }))
      .toHaveAttribute('href', `${IMF_DSA.source.url}#page=132`);
    expect(screen.getByText(/Published 1 Nov 2024/)).toHaveTextContent('31 Mar 2026');
    expect(screen.getByText(/Published 1 Nov 2024/)).toHaveTextContent('current status unverified');
  });

  it.each([{}, [], true, 12, '   '])('withholds malformed source and basis %p', async (value) => {
    await mount({ debt_to_gdp_source: value, debt_to_gdp_basis: value });
    expect(ratioSection()).toHaveTextContent('Debt-to-GDP unavailable');
    expect(ratioSection()).not.toHaveTextContent(/\d+(\.\d+)?%/);
  });

  it.each([{}, [], false, 0, -1, 2025.5, '2025', NaN, Infinity, ''])('withholds malformed observation year %p', async (year) => {
    await mount({ debt_to_gdp_year: year });
    expect(ratioSection()).toHaveTextContent('Debt-to-GDP unavailable');
    expect(ratioSection()).not.toHaveTextContent('Reference year:');
  });

  it.each([{}, { risk_level: 'High' }, { imf_dsa: { ...IMF_DSA, source: {} } }])(
    'does not derive a missing/uncited assessment from a high nominal ratio with %p', async (debt_sustainability) => {
      await mount({ debt_sustainability, debt_to_gdp_ratio: 95 });
      expect(screen.getByText('Not assessed')).toBeInTheDocument();
      expect(screen.queryByText('High', { exact: true })).not.toBeInTheDocument();
    }
  );
});

// The current page withdrew the peer comparison. API states must not restore
// that strip, a peer average, or a zero debt-service claim through normalization.
describe.each([
  ['absent', { status: 'no_data', regional_peers: [{ country: 'Ethiopia', debt_to_gdp: null,
    debt_to_gdp_year: null, debt_to_gdp_absent_reason: 'no_reference_year' }] }],
  ['partial', { status: 'success', regional_peers: [{ country: 'Rwanda', debt_to_gdp: 0,
    debt_to_gdp_year: 2025, interest_payments_pct_revenue: null }] }],
  ['supported', { status: 'success', regional_peers: [{ country: 'Ethiopia', debt_to_gdp: 23,
    debt_to_gdp_year: 2025, interest_payments_pct_revenue: 0, external_debt_pct_gni: 12 }] }],
])('withdrawn regional comparison with %s API state', (_label, payload) => {
  it('keeps the existing sourced headline and does not consume or render peers', async () => {
    client.setQueryData(['debt', 'debt-sustainability'], payload);
    await mount();
    expect(ratioSection()).toHaveTextContent('69.3%');
    expect(screen.queryByText(/EAC peer average|Service \/ Revenue|Ethiopia|Rwanda/)).not.toBeInTheDocument();
    expect(mockGet.mock.calls.some(([url]) => String(url).includes('/debt/sustainability'))).toBe(false);
  });
});
