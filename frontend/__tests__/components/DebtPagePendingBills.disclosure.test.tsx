import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import NationalDebtPage from '@/app/debt/DebtPageClient';
import type { PendingBillsResponse, PendingBillsSummaryResponse } from '@/lib/api/debt';

const mockGet = jest.fn();
jest.mock('@/lib/api/axios', () => {
  const client = { get: (...args: unknown[]) => mockGet(...args) };
  return { __esModule: true, apiClient: client, default: client };
});
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ isAuthenticated: false }) }));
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

const coverage = {
  national_components: 2,
  national_expected: 2,
  national_complete: true,
  county_count: 46,
  county_expected: 47,
  county_complete: false,
  missing_counties: ['Nandi'],
  qualified_counties: [],
};

const pending: PendingBillsResponse = {
  status: 'success',
  data_source: 'database',
  pending_bills: [],
  summary: {
    total_pending: null,
    national_total: 525_900_000_000,
    county_total: null,
    total_absent_reason: 'incomplete_county_publication',
    reported_county_sum: 280_000_000_000,
    coverage,
    national_as_at: '2025-06-30',
    county_as_at: '2026-06-30',
    record_count: 48,
  },
  sources: [
    { side: 'national', title: 'Treasury BROP', url: 'https://example.org/brop', as_at: '2025-06-30' },
    { side: 'county', title: 'Controller of Budget CBIRR', url: 'https://example.org/cbirr', as_at: '2026-06-30' },
  ],
  source: 'Treasury BROP; Controller of Budget CBIRR',
  source_url: 'https://example.org/brop',
  currency: 'KES',
  explanation: 'Synthetic pending-bills fixture.',
};

const summary: PendingBillsSummaryResponse = {
  total_pending_amount: null,
  total_absent_reason: 'incomplete_county_publication',
  coverage,
  reported_county_sum: 280_000_000_000,
  breakdown_by_type: {},
  aging_buckets: null,
  aging_buckets_absent_reason: 'loans_table_carries_no_aging_data',
  top_counties_by_amount: [
    { county_id: '1', county_name: 'Mombasa', amount: 12_000_000_000, per_capita: 0, population: 0 },
  ],
  trend: [],
};

async function mount(bills: PendingBillsResponse | null = pending, ranking: PendingBillsSummaryResponse | null = summary, rankingRequest?: () => Promise<unknown>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockGet.mockImplementation((url: string) =>
    url === '/pending-bills/summary' && rankingRequest ? rankingRequest() : !bills && url === '/pending-bills'
      ? Promise.reject(new Error('synthetic unavailable endpoint'))
      : Promise.resolve({ data: url === '/data/freshness' ? { sources: [] } : {} })
  );
  client.setQueryData(['debt', 'national'], { data: {
    total_outstanding: 12_000_000_000_000,
    gdp: 20_000_000_000_000,
    summary: {}, categories: {},
  } });
  client.setQueryData(['debt', 'national-loans'], { loans: [] });
  client.setQueryData(['debt', 'national-timeline'], { timeline: [] });
  client.setQueryData(['fiscal', 'summary'], { history: [] });
  if (bills) client.setQueryData(['debt', 'pending-bills'], bills);
  if (ranking) client.setQueryData(['debt', 'pending-bills-summary'], ranking);
  const view = render(<QueryClientProvider client={client}><NationalDebtPage /></QueryClientProvider>);
  await act(async () => { await Promise.resolve(); });
  return { ...view, client };
}

function stalledPayments() {
  return screen.getByRole('heading', { name: /stalled payments/i, level: 2 }).closest('section')!;
}

describe('debt page pending-bills disclosure (#321)', () => {
  it('explains a partial county publication and separates the reported sum from the withheld total', async () => {
    await mount();
    const section = stalledPayments();
    expect(section).toHaveTextContent(/combined total not published/i);
    expect(section).toHaveTextContent(/46 of 47 counties/i);
    expect(section).toHaveTextContent(/reported county sum/i);
    expect(section).toHaveTextContent('KES 280.0B');
    expect(section).not.toHaveTextContent('KES 805.9B');
    expect(within(section).getByRole('link', { name: /Treasury BROP/i })).toHaveAttribute('href', 'https://example.org/brop');
    expect(within(section).getByRole('link', { name: /Controller of Budget CBIRR/i })).toHaveAttribute('href', 'https://example.org/cbirr');
    expect(section).toHaveTextContent(/30 June 2025/);
    expect(section).toHaveTextContent(/30 June 2026/);
    fireEvent.click(within(section).getByRole('button', { name: 'Counties' }));
    expect(within(section).getByRole('button', { name: 'Counties' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(section).getByRole('heading', { name: /reported counties by stalled payments/i })).toBeInTheDocument();
    expect(section).toHaveTextContent(/the ranking shown is incomplete/i);
  });

  it('discloses qualified county amounts without certifying the county sum', async () => {
    await mount({ ...pending, summary: {
      ...pending.summary,
      coverage: { ...coverage, county_count: 47, missing_counties: [], qualified_counties: ['Nandi'] },
    } }, { ...summary, coverage: { ...coverage, county_count: 47, missing_counties: [], qualified_counties: ['Nandi'] } });
    const section = stalledPayments();
    expect(section).toHaveTextContent(/qualified reported amounts/i);
    expect(section).toHaveTextContent(/reported county sum/i);
    fireEvent.click(within(section).getByRole('button', { name: 'Counties' }));
    expect(section).toHaveTextContent(/ranking.*qualified/i);
  });

  it('does not certify a full ranking when the two cached summaries disagree', async () => {
    const complete = { ...coverage, county_count: 47, county_complete: true, missing_counties: [] };
    await mount(pending, { ...summary, coverage: complete });
    const section = stalledPayments();
    fireEvent.click(within(section).getByRole('button', { name: 'Counties' }));
    expect(within(section).getByRole('heading', { name: 'Reported counties by stalled payments' })).toBeInTheDocument();
    expect(section).toHaveTextContent(/source summaries do not agree/i);
    expect(section).not.toHaveTextContent(/ranking covers 47 of 47/i);
  });

  it('discloses disagreeing reported county sums for the same partial coverage', async () => {
    await mount(pending, { ...summary, reported_county_sum: 281_000_000_000 });
    const section = stalledPayments();
    expect(section).toHaveTextContent('Reported county sum: KES 280.0B');
    expect(section).toHaveTextContent(/source summaries do not agree/i);
    fireEvent.click(within(section).getByRole('button', { name: 'Counties' }));
    expect(within(section).getByRole('heading', { name: 'Reported counties by stalled payments' })).toBeInTheDocument();
    expect(section).toHaveTextContent(/ranking includes counties with reported amounts; the source summaries do not agree about an amount/i);
    expect(section).not.toHaveTextContent(/ranking covers 46 of 47 counties/i);
  });

  it('treats a published zero and an absent reported county sum as different', async () => {
    await mount({ ...pending, summary: { ...pending.summary, reported_county_sum: 0 } },
      { ...summary, reported_county_sum: null });
    const section = stalledPayments();
    expect(section).toHaveTextContent('Reported county sum: KES 0');
    expect(section).toHaveTextContent(/source summaries do not agree/i);
  });

  it('withholds a complete hero total and ranking when reported county sums differ', async () => {
    const complete = { ...coverage, county_count: 47, county_complete: true, missing_counties: [] };
    await mount({ ...pending, summary: {
      ...pending.summary, total_pending: 805_900_000_000,
      county_total: 280_000_000_000, total_absent_reason: null,
      coverage: complete, county_as_at: '2025-06-30',
    } }, { ...summary, total_pending_amount: 805_900_000_000,
      reported_county_sum: 281_000_000_000, coverage: complete });
    const section = stalledPayments();
    expect(section).not.toHaveTextContent('KES 805.9B');
    expect(section).toHaveTextContent(/source summaries do not agree/i);
    fireEvent.click(within(section).getByRole('button', { name: 'Counties' }));
    expect(within(section).getByRole('heading', { name: 'Reported counties by stalled payments' })).toBeInTheDocument();
    expect(section).toHaveTextContent(/source summaries do not agree/i);
  });

  it('does not certify a full ranking when missing-county identities conflict', async () => {
    const complete = { ...coverage, county_count: 47, county_complete: true, missing_counties: [] };
    await mount({ ...pending, summary: {
      ...pending.summary, total_pending: 805_900_000_000,
      county_total: 280_000_000_000, total_absent_reason: null,
      coverage: complete, county_as_at: '2025-06-30',
    } }, { ...summary, total_pending_amount: 805_900_000_000,
      coverage: { ...complete, missing_counties: ['Nandi'] } });
    const section = stalledPayments();
    expect(section).not.toHaveTextContent('KES 805.9B');
    fireEvent.click(within(section).getByRole('button', { name: 'Counties' }));
    expect(within(section).getByRole('heading', { name: 'Reported counties by stalled payments' })).toBeInTheDocument();
  });

  it('withholds a complete hero total when the ranking summary says county publication is partial', async () => {
    const complete = { ...coverage, county_count: 47, county_complete: true, missing_counties: [] };
    await mount({ ...pending, summary: {
      ...pending.summary, total_pending: 805_900_000_000, county_total: 280_000_000_000,
      total_absent_reason: null, coverage: complete,
    } }, summary);
    const section = stalledPayments();
    expect(section).toHaveTextContent(/source summaries do not agree/i);
    expect(section).not.toHaveTextContent('KES 805.9B');
    expect(section).not.toHaveTextContent('65%');
  });

  it('does not show a partial county amount as the complete county total', async () => {
    await mount({ ...pending, summary: {
      ...pending.summary, county_total: 280_000_000_000,
    } });
    const section = stalledPayments();
    const countyCard = within(section).getByRole('heading', { name: 'County governments' }).parentElement!;
    expect(countyCard).toHaveTextContent(/Reported county sum: KES 280.0B/);
    expect(countyCard).toHaveTextContent('Full county total unavailable');
  });

  it('states missing date and source context even when an amount is present', async () => {
    const complete = { ...coverage, county_count: 47, county_complete: true, missing_counties: [] };
    await mount({ ...pending, sources: [], summary: {
      ...pending.summary, total_pending: 805_900_000_000, county_total: 280_000_000_000,
      total_absent_reason: null, coverage: complete, national_as_at: null, county_as_at: null,
    } }, { ...summary, total_pending_amount: 805_900_000_000, coverage: complete });
    const section = stalledPayments();
    expect(section).toHaveTextContent('Date unavailable');
    expect(section).toHaveTextContent('Source link unavailable');
  });

  it('reports an unavailable endpoint instead of removing the section', async () => {
    await mount(null);
    await waitFor(() => expect(stalledPayments()).toHaveTextContent(/pending-bills information is temporarily unavailable/i));
  });

  it('does not print non-finite or negative amounts as published pending bills', async () => {
    const complete = { ...coverage, county_count: 47, county_complete: true, missing_counties: [] };
    await mount({ ...pending, summary: {
      ...pending.summary, total_pending: Infinity, national_total: -5,
      county_total: 280_000_000_000, total_absent_reason: null, coverage: complete,
    } }, { ...summary, total_pending_amount: Infinity, coverage: complete });
    const section = stalledPayments();
    expect(section).not.toHaveTextContent('Infinity');
    expect(section).not.toHaveTextContent('KES -5');
    expect(section).toHaveTextContent(/combined total not published/i);
  });

  it('does not claim an absent combined total is unaffected by missing aging data', async () => {
    await mount();
    const section = stalledPayments();
    const panel = within(section).getByRole('region', { name: 'How long bills have gone unpaid' });
    expect(section).not.toHaveTextContent('The total above is unaffected.');
    expect(within(panel).getByRole('status')).toHaveTextContent('Age of these bills not published');
    expect(within(panel).queryByRole('table')).not.toBeInTheDocument();
    expect(within(panel).queryByRole('group', { name: /bills by age/i })).not.toBeInTheDocument();
  });

  it('does not turn an unsafe source value into a link', async () => {
    await mount({ ...pending, sources: [
      pending.sources![0],
      { ...pending.sources![1], url: 'javascript:alert(1)' },
    ] });
    const section = stalledPayments();
    expect(section).toHaveTextContent('Controller of Budget CBIRR');
    expect(section).toHaveTextContent('Controller of Budget CBIRR · Source link unavailable');
    expect(within(section).queryByRole('link', { name: 'Controller of Budget CBIRR' })).not.toBeInTheDocument();
  });

  it('keeps the different reporting dates visible when both components are complete', async () => {
    const complete = { ...coverage, county_count: 47, county_complete: true, missing_counties: [] };
    await mount({ ...pending, summary: {
      ...pending.summary, county_total: 280_000_000_000,
      total_absent_reason: 'national_and_county_stated_at_different_dates', coverage: complete,
    } }, { ...summary, coverage: complete,
      total_absent_reason: 'national_and_county_stated_at_different_dates' });
    const section = stalledPayments();
    expect(section).toHaveTextContent(/combined total not published/i);
    expect(section).toHaveTextContent(/national figure is at 30 June 2025 and the county figure at 30 June 2026/i);
    expect(section).not.toHaveTextContent('KES 805.9B');
  });

  it('preserves complete totals and a full-coverage ranking', async () => {
    const complete = { ...coverage, county_count: 47, county_complete: true, missing_counties: [] };
    await mount({ ...pending, summary: {
      ...pending.summary, total_pending: 805_900_000_000, county_total: 280_000_000_000,
      total_absent_reason: null, coverage: complete, county_as_at: '2025-06-30',
    } }, {
      ...summary, total_pending_amount: 805_900_000_000, total_absent_reason: null, coverage: complete,
      county_ranking_by_amount: Array.from({ length: 47 }, (_, i) =>
        ({ county: `Fixture county ${i + 1}`, entity_id: i + 1, amount: 47 - i })),
    });
    const section = stalledPayments();
    expect(section).toHaveTextContent('KES 805.9B');
    expect(section).toHaveTextContent('KES 280.0B');
    const nationalCard = within(section).getByRole('heading', { name: 'National government' }).parentElement!;
    const countyCard = within(section).getByRole('heading', { name: 'County governments' }).parentElement!;
    expect(nationalCard).toHaveTextContent('KES 525.9B');
    expect(nationalCard).toHaveTextContent('2 of 2 national components reported');
    expect(nationalCard).toHaveTextContent('30 June 2025');
    expect(countyCard).toHaveTextContent('KES 280.0B');
    expect(countyCard).toHaveTextContent('47 of 47 counties reported');
    expect(countyCard).toHaveTextContent('30 June 2025');
    expect(section).not.toHaveTextContent(/national vs\. counties|65\.3%|34\.7%/i);
    expect(section).not.toHaveTextContent(/combined total not published/i);
    fireEvent.click(within(section).getByRole('button', { name: 'Counties' }));
    expect(within(section).getByRole('heading', { name: 'Top counties by stalled payments' })).toBeInTheDocument();
  });

  it('does not certify rankings when the full list omits published county rows', async () => {
    const complete = { ...coverage, county_count: 47, county_complete: true, missing_counties: [] };
    await mount({ ...pending, summary: { ...pending.summary, coverage: complete } }, {
      ...summary, coverage: complete,
      county_ranking_by_amount: [{ county: 'Nairobi', entity_id: 47, amount: 12_000_000_000 }],
    });
    const section = stalledPayments();
    fireEvent.click(within(section).getByRole('button', { name: 'Counties' }));
    expect(within(section).getByRole('heading', { name: 'Reported counties by stalled payments' })).toBeInTheDocument();
    expect(section).toHaveTextContent('The ranking shown is incomplete.');
    expect(section).not.toHaveTextContent('Ranking covers 47 of 47 counties');
    expect(within(section).getByRole('listitem')).toHaveTextContent('Nairobi');
    expect(within(section).getByRole('listitem')).not.toHaveTextContent('Mombasa');
  });

  it('discloses a trimmed legacy top 15 when the source covers 47 counties', async () => {
    const complete = { ...coverage, county_count: 47, county_complete: true, missing_counties: [] };
    await mount({ ...pending, summary: { ...pending.summary, coverage: complete } }, {
      ...summary, coverage: complete,
      top_counties_by_amount: Array.from({ length: 15 }, (_, i) => ({
        county_id: String(i + 1), county_name: `Fixture county ${i + 1}`, amount: 15 - i,
        per_capita: 0, population: 0,
      })),
    });
    const section = stalledPayments();
    fireEvent.click(within(section).getByRole('button', { name: 'Counties' }));
    expect(within(section).getByRole('heading', { name: 'Reported counties by stalled payments' })).toBeInTheDocument();
    expect(section).toHaveTextContent(/the ranking shown is incomplete/i);
    expect(section).not.toHaveTextContent(/ranking covers 47 of 47 counties/i);
    const list = within(section).getByRole('list', { name: 'Reported counties by stalled payments' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(10);
    fireEvent.click(within(section).getByRole('button', { name: 'Show all 15 listed counties' }));
    expect(within(list).getAllByRole('listitem')).toHaveLength(15);
  });

  it('keeps the coverage wording when the legacy list includes every reported county', async () => {
    const smallerCoverage = { ...coverage, county_count: 1 };
    await mount({ ...pending, summary: { ...pending.summary, coverage: smallerCoverage } },
      { ...summary, coverage: smallerCoverage });
    const section = stalledPayments();
    fireEvent.click(within(section).getByRole('button', { name: 'Counties' }));
    expect(section).toHaveTextContent(/ranking covers 1 of 47 counties/i);
    expect(section).not.toHaveTextContent(/the ranking shown is incomplete/i);
    expect(within(section).queryByRole('button', { name: /show all .* listed counties/i })).not.toBeInTheDocument();
  });

  it('shows an explicit published zero rather than an absent figure', async () => {
    const complete = { ...coverage, county_count: 47, county_complete: true, missing_counties: [] };
    await mount({ ...pending, summary: {
      ...pending.summary, total_pending: 0, national_total: 0, county_total: 0,
      reported_county_sum: 0, total_absent_reason: null, coverage: complete,
      county_as_at: '2025-06-30',
    } }, { ...summary, total_pending_amount: 0, reported_county_sum: 0, total_absent_reason: null, coverage: complete, top_counties_by_amount: [] });
    const section = stalledPayments();
    expect(section).toHaveTextContent('KES 0');
    expect(section).not.toHaveTextContent(/combined total not published/i);
  });

  it('states when no pending-bills figures are published', async () => {
    await mount({ ...pending, status: 'no_data', summary: {
      total_pending: null, national_total: null, county_total: null, record_count: 0,
    } }, { ...summary, top_counties_by_amount: [] });
    expect(stalledPayments()).toHaveTextContent(/no pending-bills figure is published/i);
    expect(stalledPayments()).not.toHaveTextContent('KES 0');
  });
});


it('wires the real summary query loading and error states into the aging panel', async () => {
  let failRequest!: (error: Error) => void;
  const request = new Promise((_resolve, reject) => { failRequest = reject; });
  await mount(pending, null, () => request);
  const panel = screen.getByRole('region', { name: 'How long bills have gone unpaid' });
  const scope = within(panel).getByRole('combobox', { name: 'Whose bills' });
  expect(within(panel).getByRole('status')).toHaveTextContent(/loading/i);
  expect(scope).toBeDisabled();
  expect(panel).not.toHaveTextContent('Age of these bills not published');
  await act(async () => { failRequest(new Error('synthetic summary failure')); });
  await waitFor(() => expect(within(panel).getByRole('alert')).toHaveTextContent(/could not be loaded/i));
  expect(scope).toBeDisabled();
  expect(panel).not.toHaveTextContent('Age of these bills not published');
});
