/** Home: what the server sends, what a reader sees while it loads or fails, and how the county map moves. */
import '@testing-library/jest-dom';
import { HydrationBoundary, QueryClient, QueryClientProvider, type DehydratedState } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { isValidElement, type ReactElement } from 'react';
import { renderToString } from 'react-dom/server';

const mockGet = jest.fn();
jest.mock('@/lib/api/axios', () => {
  const client = { get: (...args: unknown[]) => mockGet(...args) };
  return { __esModule: true, apiClient: client, default: client };
});
jest.mock('next/cache', () => ({ unstable_cache: (read: () => Promise<unknown>) => read }));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), prefetch: jest.fn() }) }));

import { TYPED_YEARS } from '@/lib/years';
import HomeDashboardClient from '@/app/HomeDashboardClient';
import HomePage from '@/app/page';
import { countyTyped } from '@/components/dashboard/CountyExplorer';
import { countyAmount, nationalAmount, orderFor, timesInWords } from '@/components/dashboard/homeFigures';
import { atMost, readCountyBudgets, readCounts, readNationalWords, readVerdicts } from '@/components/dashboard/homeQueries';
import { getQueryClient } from '@/lib/react-query/getQueryClient';
import { LangProvider } from '@/lib/i18n/LangProvider';
import { homeRecords } from '../test/fixtures/homeRecords';

type Answer = (path: string, params?: Record<string, unknown>) => unknown;
const answer = (from: Answer = homeRecords) => mockGet.mockImplementation(async (url: string, config?: { params?: Record<string, unknown> }) => ({ data: await from(url, config?.params) }));
const asked = () => mockGet.mock.calls.map(call => String(call[0]));

let onScreen: (now: boolean) => void;
let still = false;
beforeEach(() => {
  mockGet.mockReset();
  getQueryClient().clear();
  answer();
  still = false;
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  window.matchMedia = ((query: string) => ({ matches: still && query.includes('reduced-motion'), addEventListener: () => {}, removeEventListener: () => {} })) as never;
  const watchers: ((entries: { isIntersecting: boolean }[]) => void)[] = [];
  onScreen = now => act(() => watchers.forEach(tell => tell([{ isIntersecting: now }])));
  window.IntersectionObserver = class { constructor(tell: never) { watchers.push(tell); } observe() {} disconnect() {} unobserve() {} } as never;
});

const quiet = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const page = (client = quiet(), state?: DehydratedState) => (
  <QueryClientProvider client={client}><LangProvider><HydrationBoundary state={state}><HomeDashboardClient /></HydrationBoundary></LangProvider></QueryClientProvider>
);
async function sent(): Promise<DehydratedState> {
  const made = await HomePage();
  if (!isValidElement(made)) throw new Error('no page');
  return JSON.parse(JSON.stringify((made as ReactElement<{ state: DehydratedState }>).props.state));
}
const report = () => screen.getByRole('heading', { level: 3, name: /^(Nairobi|Tana River|Kericho|Nandi|Siaya|Makueni)$/ });

describe('the newsletter box is off (#937)', () => {
  it.each(['en', 'sw', 'plain'])('Home asks nobody for an email address in %s, and ends on its last block', async lang => {
    localStorage.setItem('auditgava-lang', lang);
    const { container } = render(page());
    await act(async () => {});
    expect(container.querySelector('#newsletter, input[type=email], a[href*="newsletter"]')).toBeNull();
    expect(container.textContent).not.toMatch(/newsletter|jarida/i);
    // Nothing empty is left where the box was: the last block has words in it.
    const blocks = Array.from(container.querySelector('.main')!.children);
    expect(blocks.at(-1)!.textContent).not.toBe('');
  });
});

describe('what the server sends', () => {
  it('puts every main figure in the first HTML, and the browser reads none of them again', async () => {
    const state = await sent();
    mockGet.mockClear();
    const html = renderToString(page(quiet(), state)).replace(/<!-- -->/g, '');
    for (const words of ['KES 13.53 trillion', 'Debt payments took 72 of every 100', 'High risk', 'KES 13.10T', 'KES 4.79T', '26 pay interest',
      'Nairobi', 'Problems in parts of the accounts', '74%', 'KES 86.9B', 'Two of the 50 findings for 2024/25', 'No work done on a KES 9.9M well']) expect(html).toContain(words);
    expect(html).not.toMatch(/unavailable|did not load|didn’t load/i);
    render(page(quiet(), state));
    await act(async () => {});
    expect(asked()).toEqual([]);
  });

  it('sends the page without the big answers it was cut from', async () => {
    const text = JSON.stringify(await sent());
    expect(text).not.toMatch(/financial_health|own_income|running_costs_kes":\d+,"source/);
  });

  it('reads at most five answers at once', async () => {
    let open = 0;
    let most = 0;
    answer(async (url, params) => {
      most = Math.max(most, open += 1);
      await new Promise(resolve => setTimeout(resolve, 5));
      open -= 1;
      return homeRecords(url, params);
    });
    await sent();
    expect(most).toBe(5);
  });

  it('gives the place of a failed read to the next one', async () => {
    const one = atMost(1);
    const order: string[] = [];
    await Promise.allSettled([one(async () => { order.push('a'); throw new Error(); }), one(async () => { order.push('b'); }), one(async () => { order.push('c'); })]);
    expect(order).toEqual(['a', 'b', 'c']);
  });
});

describe('while it loads, and when an answer fails', () => {
  it('says nothing is unavailable and prints no figure before the answers come', async () => {
    let come = () => {};
    const later = new Promise<void>(resolve => { come = resolve; });
    answer(async (url, params) => { await later; return homeRecords(url, params); });
    const { container } = render(page());
    expect(container.textContent).not.toMatch(/unavailable|not reported|did not load|didn’t load|No grade|KES 0|\b0%/i);
    // Let them come: reads that never end would keep the five places from the next test.
    come();
    expect(await screen.findByText('KES 13.53 trillion')).toBeVisible();
  });

  it('keeps the rest of the page when one answer fails, and reads that one again on request', async () => {
    let broken = true;
    answer((url, params) => {
      if (broken && url.includes('/debt/records/payments')) throw new Error('down');
      return homeRecords(url, params);
    });
    render(page());
    expect(await screen.findByText('KES 13.53 trillion')).toBeVisible();
    const retry = await screen.findByRole('button', { name: /again/i });
    expect(screen.getAllByRole('button', { name: /again/i })).toHaveLength(1);
    broken = false;
    fireEvent.click(retry);
    expect(await screen.findByText(/Debt payments took 72/)).toBeVisible();
  });

  it('leaves the national findings out when no checked one came', async () => {
    answer((url, params) => {
      const body = homeRecords(url, params) as Record<string, unknown>;
      return url.includes('daily-words') ? { ...body, national: null } : body;
    });
    render(page());
    await screen.findByText('KES 13.53 trillion');
    await waitFor(() => expect(screen.queryByText('What the auditor wrote about national government')).toBeNull());
    expect(await readNationalWords()).toBeNull();
  });

  it('says a county did not report its bills, and never prints 0 for it', async () => {
    window.history.replaceState(null, '', '/?map=bills&county=nandi');
    render(page());
    const bills = (await screen.findByText('Unpaid bills, 30 June 2026')).parentElement!;
    expect(bills).toHaveTextContent('Not reported');
    expect(bills).toHaveTextContent('Nandi did not report its unpaid bills for 30 June 2026.');
    expect(bills).not.toHaveTextContent(/KES|\d%/);
  });
});

describe('the county map', () => {
  it('puts the worst county first for each question, and one with no figure last', async () => {
    const data = { budgets: await readCountyBudgets(TYPED_YEARS.county_spending), verdicts: await readVerdicts(), counts: await readCounts() };
    const ids = data.budgets.counties.map(county => county.id);
    expect(orderFor('verdict', ids, data)).toEqual(['tana-river', 'kericho', 'nairobi', 'siaya', 'nandi', 'makueni']);
    expect(orderFor('spent', ids, data)[0]).toBe('siaya');
    expect(orderFor('bills', ids, data)[0]).toBe('nairobi');
    expect(orderFor('bills', ids, data).at(-1)).toBe('nandi');
  });

  it('finds a county by its whole name or the only one that starts that way', () => {
    expect(countyTyped('kisu')).toBe('kisumu');
    expect(countyTyped('kis')).toBeNull();
    expect(countyTyped('Murang’a')).toBe('muranga');
    expect(countyTyped('')).toBeNull();
  });

  it('answers the chosen question first, with what the auditor wrote and the serious count in words', async () => {
    render(page());
    fireEvent.click(await screen.findByRole('button', { name: /Worst verdict/ }));
    expect(report()).toHaveTextContent('Tana River');
    expect(screen.getByText('10 are serious')).toBeVisible();
    expect(await screen.findByText(/Official reports don.t agree on what it owes/)).toBeVisible();
    expect(new URL(window.location.href).searchParams.get('county')).toBe('tana-river');
  });

  describe('moving by itself', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());
    async function open() {
      const client = quiet();
      const state = await (async () => { jest.useRealTimers(); const made = await sent(); jest.useFakeTimers(); return made; })();
      render(page(client, state));
      return client;
    }
    const wait = async (ms: number) => { await act(async () => { await jest.advanceTimersByTimeAsync(ms); }); };

    it('moves every 8 seconds while the map is on screen, and stops for good at the first tap', async () => {
      await open();
      await wait(8000);
      expect(report()).toHaveTextContent('Nairobi');
      onScreen(true);
      await wait(8100);
      expect(report()).not.toHaveTextContent('Nairobi');
      const at = report().textContent;
      fireEvent.pointerDown(report());
      await wait(30_000);
      expect(report()).toHaveTextContent(at!);
      expect(screen.getAllByRole('button', { name: 'Move to the next county every 8 seconds' })).toHaveLength(2);
    });

    it('never announces a county it moved to by itself', async () => {
      await open();
      onScreen(true);
      await wait(8100);
      expect(screen.getAllByRole('status').map(node => node.textContent).join('')).toBe('');
    });

    it('stops when a keyboard reaches it, and the play button starts and stops it', async () => {
      await open();
      onScreen(true);
      act(() => screen.getByRole('button', { name: 'Budget spent' }).focus());
      await wait(9000);
      expect(report()).toHaveTextContent('Nairobi');
      const play = screen.getAllByRole('button', { name: 'Move to the next county every 8 seconds' })[0];
      act(() => play.focus());
      fireEvent.click(play);
      await wait(8100);
      expect(report()).not.toHaveTextContent('Nairobi');
      const at = report().textContent;
      fireEvent.click(screen.getAllByRole('button', { name: 'Stop moving to the next county' })[0]);
      await wait(20_000);
      expect(report()).toHaveTextContent(at!);
    });

    it('waits while the reader points at the report', async () => {
      await open();
      onScreen(true);
      fireEvent.pointerEnter(report().parentElement!.parentElement!, { pointerType: 'mouse' });
      await wait(20_000);
      expect(report()).toHaveTextContent('Nairobi');
    });

    it('does not start when the reader has turned motion off', async () => {
      still = true;
      await open();
      onScreen(true);
      await wait(20_000);
      expect(report()).toHaveTextContent('Nairobi');
      expect(screen.queryByRole('button', { name: 'Stop moving to the next county' })).toBeNull();
    });
  });
});

describe('how amounts are written', () => {
  it.each([[86.9e9, '86.9B'], [2.671e9, '2.67B'], [302.4e6, '302M'], [999.6e6, '1.00B'], [0, '0']])('%d is %s for a county', (kes, words) => expect(countyAmount(kes)).toBe(words));
  it.each([[2.8587e12, '2.86T'], [771.1e9, '771B'], [999.7e9, '1.00T'], [43.6e9, '44B']])('%d is %s for the country', (kes, words) => expect(nationalAmount(kes)).toBe(words));
  it.each([[6.9, 'timesAlmost', 'seven'], [6.3, 'timesMore', 'six'], [7.04, 'timesAbout', 'seven']])('%d times', (times, word, said) =>
    expect(timesInWords(times, 'en')).toEqual({ word, times: said }));
});

it('the debt history shows a missing share of the economy in words', async () => {
  render(page());
  fireEvent.click(await screen.findByRole('button', { name: 'Share of the economy' }));
  const newest = await screen.findByRole('button', { name: /^2026/ });
  expect(newest).toHaveTextContent('Not out yet');
  expect(within(newest).queryByText(/%/)).toBeNull();
});
