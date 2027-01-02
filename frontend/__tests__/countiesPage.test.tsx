import { readFileSync } from 'fs';
import { join } from 'path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { TYPED_YEARS } from '@/lib/years';
import CountiesPageClient from '@/app/counties/CountiesPageClient';
import { QuoteWords } from '@/components/county/CountyFacts';
import { countiesCsv } from '@/app/counties/countiesCsv';
import { countiesQueries } from '@/app/counties/countiesQueries';
import { viewFrom, withView } from '@/app/counties/countiesView';
import CountiesPage, { metadata } from '@/app/counties/page';
import { apiClient } from '@/lib/api/axios';
import { amount, countyFigures, countyHref, countyIdOf, inOrder, mapTone, moreThanTheRest, QUESTIONS, quoteAsked, quoteFrom, share, spentTone, MAP_STEPS } from '@/lib/counties/figures';
import { LangProvider } from '@/lib/i18n/LangProvider';
import { allCounties } from '@/test-support/allCounties';

// On the server every read has its own client. This test runs the server's part in a browser, where they'd share one.
jest.mock('@/lib/react-query/getQueryClient', () => ({
  getQueryClient: () => new (jest.requireActual('@tanstack/react-query').QueryClient)({ defaultOptions: { queries: { retry: false } } }),
}));
jest.mock('@/lib/api/axios', () => ({ apiClient: { get: jest.fn() } }));
jest.mock('next/cache', () => ({ unstable_cache: (read: unknown) => read }));
jest.mock('next/server', () => ({ connection: jest.fn() }));
jest.mock('next/navigation', () => {
  const { useSyncExternalStore } = jest.requireActual('react');
  const listen = (tell: () => void) => { window.addEventListener('address', tell); return () => window.removeEventListener('address', tell); };
  return { useSearchParams: () => new URLSearchParams(useSyncExternalStore(listen, () => window.location.search, () => '')) };
});

const get = apiClient.get as jest.Mock;
const data = allCounties();
const rows = countyFigures(data.budget, data.verdicts, data.counts, TYPED_YEARS.county_audit);
const names = (list: typeof rows, count = 5) => list.slice(0, count).map(row => row.name);
const row = (id: string) => rows.find(item => item.id === id)!;

function open(address = '/counties', answers: Partial<typeof data> = data) {
  window.history.replaceState(null, '', address);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (answers.budget) client.setQueryData(countiesQueries.budget(TYPED_YEARS).queryKey, answers.budget);
  if (answers.verdicts) client.setQueryData(countiesQueries.verdicts().queryKey, answers.verdicts);
  if (answers.counts) client.setQueryData(countiesQueries.counts().queryKey, answers.counts);
  return render(<QueryClientProvider client={client}><LangProvider><CountiesPageClient /></LangProvider></QueryClientProvider>);
}
/** Next tells the page about a changed address. Here the test does. */
const press = (element: HTMLElement) => act(() => { fireEvent.click(element); window.dispatchEvent(new Event('address')); });
const list = () => within(screen.getByRole('list', { name: /first$/ })).getAllByRole('listitem');

beforeEach(() => { get.mockReset(); get.mockReturnValue(new Promise(() => {})); window.localStorage.clear(); });

describe('the figures', () => {
  it('ranks each question the way the page says it does', () => {
    expect(names(inOrder('verdict', rows))).toEqual(['Tana River', 'Kericho', 'Nairobi', 'West Pokot', 'Baringo']);
    expect(inOrder('verdict', rows)[46].name).toBe('Makueni');
    expect(names(inOrder('spent', rows), 4)).toEqual(['Siaya', 'Kisumu', 'Kisii', 'Uasin Gishu']);
    expect(names(inOrder('bills', rows), 3)).toEqual(['Nairobi', 'Kilifi', 'Machakos']);
    expect(names(inOrder('person', rows), 3)).toEqual(['Kakamega', 'Meru', 'Nairobi']);
  });

  it('keeps a county with no figure last, whichever way the list runs', () => {
    expect(inOrder('bills', rows)[46].id).toBe('nandi');
    expect(inOrder('bills', rows, true)[46].id).toBe('nandi');
    expect(mapTone('bills', row('nandi'))).toBe('none');
    // Lamu owes so little that its share prints as 0. That is a figure.
    expect(mapTone('bills', row('lamu'))).toBe('sand');
  });

  it('colors unpaid bills by their share of the budget, in fixed steps', () => {
    const count = (question: typeof QUESTIONS[number]) => MAP_STEPS[question].map(tone => rows.filter(item => mapTone(question, item) === tone).length);
    expect(count('verdict')).toEqual([2, 4, 15, 25, 1]);
    expect(count('spent')).toEqual([4, 6, 19, 18]);
    expect(count('bills')).toEqual([5, 24, 9, 8, 1]);
    expect(count('person')).toEqual([11, 22, 6, 8]);
  });

  it('never fails a county for part of a year', () => {
    expect(spentTone(12, true)).toBe('red');
    expect(spentTone(12, false)).toBe('green');
    expect(rows.map(item => mapTone('spent', item, false))).toEqual(rows.map(() => 'green2'));
  });

  it('says one county owes more than the rest only when it does', () => {
    expect(moreThanTheRest(rows)?.id).toBe('nairobi');
    const less = allCounties(all => all.map(item => { if (item[0] === 'nairobi') item[6] = 80e9; return item; }));
    expect(moreThanTheRest(countyFigures(less.budget, undefined, undefined, TYPED_YEARS.county_audit))).toBeNull();
  });

  it('writes amounts and shares as drawn', () => {
    expect([86899380000, 5800130000, 672e6, 985100000, null].map(amount)).toEqual(['86.9B', '5.80B', '672M', '985M', null]);
    expect([194.8, 25.3, 24.6, 23.2, 5].map(share)).toEqual(['195%', '25.3%', '24.6%', '23%', '5.0%']);
  });

  it('knows a county by any of its names', () => {
    expect(['Tana River', 'tana-river', 'Murang%27a', "Murang'a", 'muranga', 'Nairobi City County'].map(countyIdOf)).toEqual(['tana-river', 'tana-river', 'muranga', 'muranga', 'muranga', 'nairobi']);
    expect(countyIdOf('Narnia')).toBeNull();
    expect(countyHref('muranga')).toBe('/counties/Murang%27a');
  });

  it('quotes the most serious finding of the newest audit, not the biggest one of any kind', () => {
    expect(quoteAsked(row('tana-river'))).toMatchObject({ county: 'tana-river', year: '2024/25', level: 'serious', sort: 'amount' });
    expect(quoteAsked(row('nairobi'))).toMatchObject({ level: 'warning' });
    const finding = (key: string, quote: string | null, kes: number | null) => ({ key, amount: kes === null ? null : { kes, label: 'Not explained' }, plain: { quote } }) as never;
    expect(quoteFrom([finding('no words', null, 9), finding('long', 'x'.repeat(300), 8), finding('short', 'x', 7)])).toMatchObject({ key: 'short' });
    expect(quoteFrom([finding('no amount', 'x', null), finding('long', 'x'.repeat(300), 8)])).toMatchObject({ key: 'long' });
  });
});

describe('the address', () => {
  it('holds the question, the region and the county, and keeps the rest', () => {
    expect(viewFrom(new URLSearchParams('question=bills&region=coast&county=Tana River'))).toEqual({ question: 'bills', region: 'coast', county: 'tana-river' });
    // An old or broken address opens the page as it starts.
    expect(viewFrom(new URLSearchParams('layout=table&p=2&fy=x&question=toString&region=constructor&county=99'))).toEqual({ question: 'verdict', region: null, county: null });
    expect(withView('?from=home', { question: 'spent', region: null, county: 'siaya' })).toBe('?from=home&question=spent&county=siaya');
    expect(withView('?question=spent', { question: 'verdict', region: null, county: null })).toBe('');
  });

  it('opens at the question and county it names', () => {
    open('/counties?question=bills&county=kilifi');
    expect(screen.getByRole('button', { name: 'Unpaid bills', pressed: true })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open its page' })).toHaveAttribute('href', '/counties/kilifi');
    expect(screen.getByText(/Number 2 of 47, heaviest first/)).toBeVisible();
  });
});

describe('the page', () => {
  it.each([
    ['/counties', 'Only 1 of 47 counties got a clean report', 'p. 685 to 687'],
    ['/counties?question=spent', 'Ten counties spent less than 70 of every 100 shillings', 'p. 43 and 44'],
    ['/counties?question=bills', 'Nairobi owes more than the other 46 counties put together', 'p. 51 and 52'],
    ['/counties?question=person', 'Lamu has four times as much per person as Kakamega', 'and 2019 census'],
  ])('%s says "%s"', (address, headline, source) => {
    open(address);
    expect(screen.getByRole('heading', { name: headline })).toBeVisible();
    expect(screen.getByRole('region', { name: headline })).toHaveTextContent(source);
    expect(list()).toHaveLength(47);
  });

  it('changes the question, the region and the county in place', () => {
    open();
    press(screen.getByRole('button', { name: 'Budget spent' }));
    expect(window.location.search).toBe('?question=spent');
    act(() => { fireEvent.change(screen.getByRole('combobox', { name: 'Part of Kenya' }), { target: { value: 'coast' } }); window.dispatchEvent(new Event('address')); });
    expect(list()).toHaveLength(6);
    // A county's number is its place among all 47, not among the ones showing.
    expect(list()[0]).toHaveTextContent('8Kwale');
    press(within(list()[0]).getByRole('button'));
    expect(window.location.search).toBe('?question=spent&region=coast&county=kwale');
    expect(screen.getByRole('link', { name: 'Open its page' })).toHaveAttribute('href', '/counties/kwale');
    expect(screen.getByRole('heading', { name: 'Kwale and Kiambu, side by side' })).toBeVisible();
  });

  it('puts "Central and Nairobi" together', () => {
    open('/counties?region=central');
    expect(list()).toHaveLength(6);
    expect(list().some(item => item.textContent?.includes('Nairobi'))).toBe(true);
  });

  it('finds a county by the start of its name', () => {
    open();
    act(() => { fireEvent.change(screen.getByRole('combobox', { name: 'Find your county' }), { target: { value: 'maku' } }); window.dispatchEvent(new Event('address')); });
    expect(screen.getByText('The only county of 47 with a clean report.')).toBeVisible();
    act(() => { fireEvent.change(screen.getByRole('combobox', { name: 'Find your county' }), { target: { value: 'zzz' } }); });
    expect(screen.getByText('No county has that name.')).toBeVisible();
  });

  it('gives the reason when a county has no figure', () => {
    open('/counties?question=bills&county=nandi');
    expect(screen.getAllByText('Nandi did not report its unpaid bills for 30 June 2026.').length).toBeGreaterThan(0);
    expect(screen.getByText(/No figure to rank/)).toBeVisible();
    expect(document.body).not.toHaveTextContent(/KES 0\b/);
  });

  it('compares the chosen county with the next one picked', () => {
    open('/counties?county=nairobi');
    press(screen.getByRole('button', { name: 'Compare with…' }));
    expect(screen.getByText('Pick a county to compare with Nairobi')).toBeVisible();
    press(screen.getByRole('button', { name: /^Siaya\./ }));
    expect(screen.getByRole('heading', { name: 'Nairobi and Siaya, side by side' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'See the full comparison' })).toHaveAttribute('href', '/counties/compare?ids=nairobi,siaya');
    // Each line opens that county's own list, at that level, in every year.
    expect(screen.getByRole('link', { name: 'Serious 62 in Nairobi' })).toHaveAttribute('href', '/counties/nairobi?tab=auditor&year=all&level=serious&with=siaya');
  });

  it('says it did not load, and never that there is no figure', () => {
    get.mockRejectedValue(new Error('down'));
    open('/counties', { budget: data.budget });
    return screen.findByText('Did not load').then(() => {
      expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
      expect(screen.queryByText('No figure')).toBeNull();
    });
  });

  it('still answers the money questions when the audits are late', () => {
    open('/counties?question=spent', { budget: data.budget });
    expect(list()).toHaveLength(47);
  });

  it('shows the last county the reader opened', () => {
    window.localStorage.setItem('auditgava:last-viewed-county', 'kitui');
    open();
    expect(screen.getAllByRole('link', { name: 'Your county: Kitui' })[0]).toHaveAttribute('href', '/counties/kitui');
  });

  it('downloads every county with its sources, and leaves a missing figure empty', () => {
    const lines = countiesCsv(rows, data.budget, TYPED_YEARS.county_audit).split('\r\n');
    expect(lines).toHaveLength(48);
    const nandi = lines.find(line => line.startsWith('"Nandi"'))!;
    expect(nandi).toContain('"","","https://cob.go.ke');
    expect(nandi).toContain('did not report its unpaid bills');
  });

  it('arrives from the server with its figures, and asks for nothing twice', async () => {
    window.history.replaceState(null, '', '/counties?question=spent');
    const answers: Record<string, unknown> = { '/budget-records/counties': data.budget, '/audit-records/verdicts': data.verdicts, '/audit-records/counts': data.counts };
    get.mockImplementation((path: string) => {
      const found = Object.entries(answers).find(([end]) => path.startsWith(`${end}?`));
      return Promise.resolve({ data: found ? found[1] : JSON.parse(readFileSync(join(__dirname, 'fixtures/records/s2-findings-nairobi-2024-25.json'), 'utf8')) });
    });
    const page = await CountiesPage();
    const asked = get.mock.calls.length;
    // The list of periods, which says the years, and the page's five answers.
    expect(asked).toBe(6);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><LangProvider>{page}</LangProvider></QueryClientProvider>);
    expect(screen.getByRole('heading', { name: 'Ten counties spent less than 70 of every 100 shillings' })).toBeVisible();
    await act(async () => {});
    expect(get).toHaveBeenCalledTimes(asked);
  });

  it('is described by what is on it', () => {
    expect(metadata.description).toMatch(/auditor’s verdict.*spent.*unpaid bills.*47 counties/);
    expect(metadata.description).not.toMatch(/estimate|debt/i);
  });
});

it('lets a narrow quote break after "Kshs.", never inside an amount', () => {
  const quote = 'The basis for non-payment of the remaining balance of Kshs.40,303,576,480 could not be confirmed.';
  const { container } = render(<QuoteWords year='2024/25' finding={{ level: 'warning', plain: { quote }, amount: null } as never} />);
  const words = container.querySelector('blockquote')!;
  expect(words).toHaveTextContent(`“${quote}”`);
  expect(words.querySelector('wbr')?.previousSibling?.textContent).toMatch(/Kshs\.$/);
  expect(words.querySelectorAll('wbr')).toHaveLength(1);
});
