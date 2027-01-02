import '@testing-library/jest-dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { HydrationBoundary, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import DebtPageClient from '@/app/debt/DebtPageClient';
import DebtPage, { generateMetadata } from '@/app/debt/page';
import { getQueryClient } from '@/lib/react-query/getQueryClient';
import { ANSWERS, answering, LOANS, sample, show } from '@/test/moneyPages';

const mockGet = jest.fn();
jest.mock('@/lib/api/axios', () => ({ __esModule: true, apiClient: { get: (url: string) => mockGet(url) }, default: { get: (url: string) => mockGet(url) } }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ isAuthenticated: false }) }));
jest.mock('next/navigation', () => ({ useSearchParams: () => jest.requireActual('@/test/moneyPages').useLiveAddress() }));
jest.mock('next/server', () => ({ connection: () => Promise.resolve() }));
jest.mock('next/cache', () => ({ unstable_cache: (read: unknown) => read }));

const open = (address = '') => act(() => window.history.replaceState(null, '', `/debt${address}`));
beforeEach(() => {
  getQueryClient().clear();
  mockGet.mockReset().mockImplementation(answering());
  open();
});
const box = (id: string) => document.getElementById(id) as HTMLElement;

it('shows the total, the share and the limit exactly as the server gives them', async () => {
  show(<DebtPageClient />);
  expect(await screen.findByText('KES 13.53 trillion on 30 September 2026. That is KES 235,000 for every person in Kenya.')).toBeVisible();
  expect(box('debt-limit')).toHaveTextContent('KES 13.53 trillion is more than the law allows');
  expect(box('debt-limit')).toHaveTextContent('The legal limit is 55% of the size of the economy, or 60% at the very most. Kenya is at 67%.');
  expect(box('debt-share')).toHaveTextContent('KES 917,000');
  expect(box('debt-share')).toHaveTextContent('more than five times as much');
});

it('never says the law is broken when the debt is within the limit', async () => {
  const debt = sample('s4-debt-records');
  debt.limit = { ...debt.limit, kenya_pct: 50, above_limit: false };
  mockGet.mockImplementation(answering(new Set(), { ...ANSWERS, '/debt/records': debt }));
  show(<DebtPageClient />);
  expect(await screen.findByText('KES 13.53 trillion is within what the law allows')).toBeVisible();
  expect(screen.queryByText(/more than the law allows/)).not.toBeInTheDocument();
});

it('compares only finished years of payments, never the plan', async () => {
  show(<DebtPageClient />);
  await screen.findByText('Every year, less is left after debt payments');
  expect(within(box('debt-cost')).getAllByRole('listitem').map(row => row.querySelector('b')?.textContent).filter(Boolean)).toEqual(['2022/23', '2023/24', '2024/25', '2025/26']);
  expect(box('debt-cost')).not.toHaveTextContent('2026/27');
  expect(box('debt-cost')).toHaveTextContent('2025/26 is an early figure. Treasury bills being paid back are not counted.');
  expect(box('debt-cost')).not.toHaveTextContent('Domestic Principal');
});

it('drops the claim about every year when one year left more', async () => {
  const payments = sample('s4-debt-payments');
  payments.years[payments.years.length - 1].left_of_100 = 45;
  mockGet.mockImplementation(answering(new Set(), { ...ANSWERS, '/debt/records/payments': payments }));
  show(<DebtPageClient />);
  await waitFor(() => expect(box('debt-cost')).toHaveTextContent('What is left after debt payments'));
  expect(screen.queryByText('Every year, less is left after debt payments')).not.toBeInTheDocument();
});

it('names the two years with the biggest bond bills, with one short note', async () => {
  show(<DebtPageClient />);
  expect(await screen.findByText('The biggest bills for old bonds land in 2028 and 2032')).toBeVisible();
  const note = box('debt-maturity').querySelector('p[data-note]');
  expect(note?.textContent).toBe('A bond is a loan from people, banks and pension funds in Kenya. Each one stands in the year of its last payment. The list is in Treasury’s 2026/27 budget book, so bonds sold after it was made are not here.');
  expect(screen.queryByText('The date of Treasury’s list of bonds')).not.toBeInTheDocument();
});

it('says why when a report gives no sum of unpaid bills, and never adds up the counties itself', async () => {
  const path = '/budget-records/counties?year=2025-26';
  const counties = sample('s3-counties-2025-26-cut-to-3-counties');
  counties.all_counties.unpaid_bills = { ...counties.all_counties.unpaid_bills, total_kes: null, absent_reason: 'One county did not report its bills.' };
  mockGet.mockImplementation(answering(new Set(), { ...ANSWERS, [path]: counties }));
  show(<DebtPageClient />);
  await waitFor(() => expect(box('pending-bills')).toHaveTextContent('Not published'));
  expect(box('pending-bills')).toHaveTextContent('One county did not report its bills.');
  expect(box('pending-bills')).toHaveTextContent('KES 475.5B');
  expect(box('pending-bills')).not.toHaveTextContent('is owed by');
});

it('keeps the unpaid bills when the owner left out the national figure, and says why in both languages', async () => {
  const path = '/budget-records/national?year=2025-26';
  const why = { en: 'The report says this in one place only, and we couldn’t check it, so we don’t show it.', sw: 'Ripoti inasema hili mahali pamoja tu, na hatukuweza kulihakikisha, kwa hivyo hatulionyeshi.' };
  const national = sample('s3-national-2025-26');
  national.budget_stages = { stages: [], change_kes: null, source: null, absent_reason: why.en };
  national.unpaid_bills = { total_kes: null, ministries_kes: null, state_companies_kes: null, year_before_kes: null, as_of: null, absent_reason: why.en, source: null };
  try {
    for (const lang of ['en', 'sw'] as const) {
      localStorage.setItem('auditgava-lang', lang);
      mockGet.mockImplementation(answering(new Set(), { ...ANSWERS, [path]: national }));
      const { unmount } = show(<DebtPageClient />);
      await waitFor(() => expect(box('pending-bills')).toHaveTextContent(why[lang]));
      unmount();
    }
  } finally { localStorage.clear(); }
});

it('leaves no English sentence from the server in Kiswahili', async () => {
  localStorage.setItem('auditgava-lang', 'sw');
  try {
    const { container } = show(<DebtPageClient />);
    await waitFor(() => expect(box('pending-bills')).toHaveTextContent('KES 475.5B'));
    await waitFor(() => expect(document.querySelector('h1')).toHaveTextContent('Kenya ina deni kiasi gani?'));
    const text = Array.from(container.querySelectorAll('p, dd, span')).map(part => part.textContent ?? '');
    expect(text.filter(part => /\b(the|this|gives|visits)\b/i.test(part))).toEqual([]);
  } finally {
    localStorage.clear();
  }
});

it('says only when a page that turned us away was last checked', async () => {
  show(<DebtPageClient />);
  await waitFor(() => expect(box('debt-limit')).toHaveTextContent('Last checked on 26 September 2026.'));
  await waitFor(() => expect(box('debt-maturity')).toHaveTextContent('Last checked on 4 December 2026.'));
  expect(document.body).not.toHaveTextContent('automated visits');
});

it('names the Central Bank once for the debt since 2013, and still opens every report', async () => {
  show(<DebtPageClient />);
  await waitFor(() => expect(box('debt-stock')).not.toBeNull());
  expect(box('debt-stock')).toHaveTextContent('Central Bank of Kenya: December 2014, p. 62; December 2018, p. 52; December 2022, p. 56; June 2024, p. 56; June 2025, p. 56; June 2026, p. 56');
  const links = within(box('debt-stock')).getAllByRole('link');
  expect(new Set(links.map(link => link.getAttribute('href'))).size).toBe(6);
  expect(links[0]).toHaveAccessibleName(/^Central Bank of Kenya, December 2014, p. 62/);
});

it('explains each other total', async () => {
  show(<DebtPageClient />);
  await waitFor(() => expect(box('debt-totals')).toHaveTextContent('2.30T'));
  expect(box('debt-totals')).toHaveTextContent('13.53T');
  expect(box('debt-totals')).toHaveTextContent('13.10T');
});

describe('every loan', () => {
  const list = () => box('loan-register');
  it('opens from the button, takes the reader there, and closes', async () => {
    show(<DebtPageClient />);
    const button = await screen.findByRole('button', { name: 'See every loan', expanded: false });
    expect(list()).toBeNull();
    fireEvent.click(button);
    await waitFor(() => expect(document.activeElement?.id).toBe('loan-register-title'));
    expect(window.location.hash).toBe('#loan-register');
    expect(within(list()).getAllByRole('row')).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: 'Close the list' }));
    expect(list()).toBeNull();
    expect(window.location.hash).toBe('');
  });

  it('searches while the reader types, and keeps the search box', async () => {
    show(<DebtPageClient />);
    fireEvent.click(await screen.findByRole('button', { name: 'See every loan', expanded: false }));
    const search = await screen.findByRole('searchbox', { name: 'Search for a lender' });
    search.focus();
    fireEvent.change(search, { target: { value: 'japan' } });
    await act(async () => { await new Promise(done => setTimeout(done, 40)); });
    expect(search).toHaveFocus();
    expect(within(list()).getAllByRole('row')).toHaveLength(2);
    expect(new URLSearchParams(window.location.search).get('lender')).toBe('japan');
    fireEvent.change(search, { target: { value: 'nobody' } });
    expect(within(list()).getByRole('status')).toHaveTextContent('nobody');
    expect(screen.getByRole('searchbox', { name: 'Search for a lender' })).toBe(search);
    fireEvent.click(within(list()).getByRole('button', { name: /clear/i }));
    expect(within(list()).getAllByRole('row')).toHaveLength(4);
  });

  it('takes the reader to the list when the loans arrive late', async () => {
    mockGet.mockImplementation(async (url: string) => {
      if (url === '/debt/loans') await new Promise(done => setTimeout(done, 60));
      return answering()(url);
    });
    open('#loan-register');
    show(<DebtPageClient />);
    await waitFor(() => expect(document.activeElement?.id).toBe('loan-register-title'));
  });

  it('opens on the lender an old link names', async () => {
    open('?lender=Bilateral+%28Japan%29#loan-register');
    show(<DebtPageClient />);
    expect(await screen.findByRole('searchbox')).toHaveValue('Bilateral (Japan)');
    expect(within(list()).getAllByRole('row')).toHaveLength(2);
    expect(list()).toHaveTextContent('KES 588.8M in 2025');
  });

  it('says a figure is not published instead of showing zero or an estimate', async () => {
    open('#loan-register');
    show(<DebtPageClient />);
    await screen.findByRole('searchbox');
    const row = (name: RegExp) => within(list()).getByRole('row', { name });
    expect(row(/Banks in Italy/)).toHaveTextContent('Not published');
    expect(list()).not.toHaveTextContent('KES 0');
  });

  it('gives the interest Treasury prints for its bonds, and links to the page', async () => {
    open('#loan-register');
    show(<DebtPageClient />);
    await screen.findByRole('searchbox');
    const bonds = within(list()).getByRole('row', { name: /Domestic Treasury Bonds/ });
    expect(bonds).toHaveTextContent('KES 754.9B in 2025/26');
    expect(bonds).not.toHaveTextContent('Not published');
    expect(within(bonds).getByRole('link', { name: /754\.9B/ })).toHaveAttribute('href', expect.stringMatching(/Annual%20Public%20Debt%20Report%202025-2026\.pdf#page=49$/));
  });

  it('never says "Not published" about bond interest when the figure only failed to load', async () => {
    mockGet.mockImplementation(answering(new Set(['/debt/records'])));
    open('#loan-register');
    show(<DebtPageClient />);
    await screen.findByRole('searchbox');
    expect(within(list()).getByRole('row', { name: /Domestic Treasury Bonds/ })).not.toHaveTextContent('Not published');
  });

  it('can be tried again without losing the page', async () => {
    const broken = new Set(['/debt/loans']);
    mockGet.mockImplementation(answering(broken));
    open('#loan-register');
    show(<DebtPageClient />);
    const again = await screen.findByRole('button', { name: /Try again/i });
    expect(screen.getByText(/235,000 for every person/)).toBeVisible();
    broken.clear();
    fireEvent.click(again);
    expect(await screen.findByRole('searchbox')).toBeVisible();
  });

  it('treats an empty list as an answer that didn’t arrive', async () => {
    mockGet.mockImplementation(answering(new Set(), { ...ANSWERS, '/debt/loans': { ...LOANS, loans: [], total_outstanding: null } }));
    open('#loan-register');
    show(<DebtPageClient />);
    expect(await screen.findByRole('button', { name: /Try again/i })).toBeVisible();
    expect(document.body.textContent).not.toMatch(/\b0 loans/);
  });
});

it.each(['/debt/records', '/debt/records/lenders', '/debt/records/payments', '/debt/records/bonds', '/debt/records/history', '/budget-records/counties?year=2025-26'])('one failed answer leaves the rest of the page: %s', async path => {
  mockGet.mockImplementation(answering(new Set([path])));
  const { container } = show(<DebtPageClient />);
  expect(await screen.findByRole('button', { name: /Try again/i })).toBeVisible();
  await waitFor(() => expect(container.querySelectorAll('section').length).toBeGreaterThan(6));
  expect(container.textContent).not.toMatch(/KES 0\b(?!\.)|NaN|undefined/);
});

it('asks at most five questions at once', async () => {
  let now = 0; let most = 0;
  mockGet.mockImplementation(async (url: string) => {
    now += 1; most = Math.max(most, now);
    await new Promise(done => setTimeout(done, 5));
    now -= 1;
    return answering()(url);
  });
  show(<DebtPageClient />);
  await waitFor(() => expect(box('pending-bills')).not.toBeNull());
  expect(most).toBe(5);
  most = 0;
  getQueryClient().clear();
  await DebtPage();
  expect(most).toBe(5);
});

it('opens every source, at its page when the report has pages', async () => {
  open('#loan-register');
  const { container } = show(<DebtPageClient />);
  await waitFor(() => expect(box('pending-bills')).not.toBeNull());
  const links = Array.from(container.querySelectorAll<HTMLAnchorElement>('a[target=_blank]')).map(link => link.href);
  expect(links.length).toBeGreaterThan(20);
  expect(links.filter(link => /\.pdf/i.test(link) && !/#page=\d+$/.test(link))).toEqual([]);
});

describe('on the server', () => {
  it('sends the total in the page itself, and the browser asks for nothing', async () => {
    const { state } = (await DebtPage()).props;
    const html = renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}><HydrationBoundary state={state}><DebtPageClient /></HydrationBoundary></QueryClientProvider>);
    expect(html).toContain('KES 13.53 trillion on 30 September 2026');
    mockGet.mockClear();
    const { client } = show(<DebtPageClient />, state);
    await act(async () => { await Promise.resolve(); });
    expect(mockGet).not.toHaveBeenCalled();
    // Everything sent inside the page is used by it.
    expect(state.queries.filter((query: { queryHash: string }) => !client.getQueryCache().get(query.queryHash)?.getObserversCount())).toEqual([]);
  });

  it('puts the total in the title card, and no figure when there is none', async () => {
    expect((await generateMetadata()).description).toContain('KES 13.53 trillion on 30 September 2026');
    getQueryClient().clear();
    mockGet.mockRejectedValue(new Error('offline'));
    const about = await generateMetadata();
    expect(about.title).toBe('How much does Kenya owe? The national debt');
    expect(about.description).not.toMatch(/KES|undefined|null/);
  });
});
