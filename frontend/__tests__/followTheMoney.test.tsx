import { readFileSync } from 'fs';
import { join } from 'path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { countiesQueries } from '@/app/counties/countiesQueries';
import MoneyPageClient from '@/app/transparency/MoneyPageClient';
import { askedYear, periodFor } from '@/app/transparency/moneyView';
import MoneyPage, { metadata } from '@/app/transparency/page';
import { apiClient } from '@/lib/api/axios';
import type { BudgetPeriods, CountiesBudget } from '@/lib/api/budgetRecords';
import { LangProvider } from '@/lib/i18n/LangProvider';
import { budgetRecordQueries } from '@/lib/react-query/useBudgetRecords';
import { allCounties } from '@/test-support/allCounties';

jest.mock('@/lib/api/axios', () => ({ apiClient: { get: jest.fn() } }));
jest.mock('next/cache', () => ({ unstable_cache: (read: unknown) => read }));
jest.mock('next/server', () => ({ connection: jest.fn() }));
jest.mock('next/navigation', () => {
  const { useSyncExternalStore } = jest.requireActual('react');
  const listen = (tell: () => void) => { window.addEventListener('address', tell); return () => window.removeEventListener('address', tell); };
  return { useSearchParams: () => new URLSearchParams(useSyncExternalStore(listen, () => window.location.search, () => '')) };
});

const get = apiClient.get as jest.Mock;
const read = (name: string) => JSON.parse(readFileSync(join(__dirname, 'fixtures/records', `${name}.json`), 'utf8'));
const periods = read('s3-periods') as BudgetPeriods;
const data = allCounties();
/** As the report gives them: Nairobi and Isiolo have the costliest stopped projects. */
const stopped: Record<string, [projects: number, cost: number, paid: number]> = { nairobi: [57, 2_235_270_000, 208_880_000], isiolo: [7, 1_769_480_000, 1_135_320_000], machakos: [22, 891_580_000, 314_260_000] };
const fullYear = { ...data.budget, counties: data.budget.counties.map(row => {
  const [projects, cost_kes, paid_kes] = stopped[row.id] ?? [null, null, null];
  return { ...row, stopped_projects: { ...row.stopped_projects, projects, cost_kes, paid_kes } };
}) } as CountiesBudget;
const threeMonths = read('s3-counties-2026-27-first-3-months-cut-to-3-counties') as CountiesBudget;
const yearBefore = read('s3-counties-2024-25-ages-together') as CountiesBudget;

function open(address = '/transparency', { budget = fullYear, verdicts = true, counts = true } = {}) {
  window.history.replaceState(null, '', address);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(budgetRecordQueries.periods().queryKey, periods);
  const { year, part } = budget.period;
  client.setQueryData(budgetRecordQueries.counties(part ? { year, part } : { year }).queryKey, budget);
  if (verdicts) client.setQueryData(countiesQueries.verdicts().queryKey, data.verdicts);
  if (counts) client.setQueryData(countiesQueries.counts().queryKey, data.counts);
  return render(<QueryClientProvider client={client}><LangProvider><MoneyPageClient /></LangProvider></QueryClientProvider>);
}
const box = (name: string | RegExp) => screen.getByRole('heading', { level: 2, name }).closest('section')!;
const names = () => within(box(/^Every county/)).getAllByRole('link').filter(link => link.getAttribute('href')!.startsWith('/counties/')).map(link => link.textContent);
const step = (name: string) => screen.getByRole('heading', { level: 3, name }).closest('li')!;

beforeEach(() => { get.mockReset(); get.mockReturnValue(new Promise(() => {})); });

describe('a full year', () => {
  it('calls the 47 counties what they are, and gives one rate', () => {
    open();
    expect(screen.getByText('Counties were given KES 648 billion in 2025/26, and spent 497 billion.')).toBeVisible();
    expect(step('1. Given')).toHaveTextContent('KES 648B was approved for 47 counties.');
    expect(within(step('2. Spent')).getByRole('img', { name: '77 of 100 spent' })).toBeVisible();
    expect(within(step('3. Not spent')).getByRole('img', { name: '23 of 100 not spent' })).toBeVisible();
    expect(step('3. Not spent')).toHaveTextContent('KES 152B was not. Most of it was meant for building.');
    expect(step('4. Checked')).toHaveTextContent('1 of 47 clean');
    expect(step('4. Checked')).toHaveTextContent('Only Makueni’s accounts got a clean report for 2024/25.');
    expect(document.body).not.toHaveTextContent(/national (spending|efficiency)/i);
  });

  it('shows where the money came from and where it went', () => {
    open();
    const parts = box('Salaries took the biggest share of what counties spent');
    expect(parts).toHaveTextContent('National governmentKES 415.0B');
    expect(parts).toHaveTextContent('Never cameKES 51.5B');
    expect(parts).toHaveTextContent('SalariesKES 236.0B');
    expect(parts).toHaveTextContent('Not spentKES 151.7B');
    expect(parts).toHaveTextContent('Grants were KES 50.8B, and KES 33.5B was left from the year before. Smaller income is not shown.');
    expect(box('Counties spent only about half of their building money')).toHaveTextContent('54 of every 100');
    expect(box('Counties spent only about half of their building money')).toHaveTextContent('KES 126.7B of 233.7B');
  });

  it('names the counties with the costliest stopped projects', () => {
    open();
    const lines = within(box('189 building projects have stopped')).getAllByRole('listitem');
    expect(lines.map(line => line.textContent)).toEqual([
      'All countiesKES 10.51Bis what they were meant to cost. KES 4.21B has already been paid.',
      'NairobiKES 2.24B57 stopped projects, the most of any county.',
      'IsioloKES 1.77B7 stopped projects. KES 1.14B has already been paid.',
    ]);
  });

  it('never adds up audit amounts', () => {
    open();
    expect(document.body).not.toHaveTextContent(/flagged|questioned|NaN|undefined|KES 0(?![.\d])/i);
  });
});

describe('every county', () => {
  it('starts with the lowest, and each row opens its county', () => {
    open();
    expect(names()).toEqual(['Siaya', 'Kisumu', 'Kisii', 'Uasin Gishu', 'Busia', 'Elgeyo Marakwet']);
    const siaya = screen.getByRole('link', { name: 'Siaya' });
    expect(siaya).toHaveAttribute('href', '/counties/siaya');
    expect(siaya.closest('li')).toHaveTextContent('56 of 100 spent');
    expect(siaya.closest('li')).toHaveTextContent('Given13.4BAudit findings195Unpaid bills1.28B');
  });

  it('says so when a county did not report its bills', () => {
    open();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a county' }), { target: { value: 'nandi' } });
    expect(names()).toEqual(['Nandi']);
    expect(screen.getByRole('link', { name: 'Nandi' }).closest('li')).toHaveTextContent('Unpaid billsNot reported');
  });

  it('shows ten more at a time until all 47 are there', () => {
    open();
    for (const count of [16, 26, 36, 46, 47]) {
      fireEvent.click(within(box(/^Every county/)).getAllByRole('button', { name: /^Show \d+ more$/ })[0]);
      expect(names()).toHaveLength(count);
    }
  });

  it('finds a county however it is typed, keeping its place in the list', () => {
    open();
    const search = screen.getByRole('searchbox', { name: 'Find a county' });
    fireEvent.change(search, { target: { value: 'muranga' } });
    expect(names()).toEqual(['Murang’a']);
    fireEvent.change(search, { target: { value: 'narnia' } });
    expect(screen.getByText('No county has that name.')).toBeVisible();
  });

  it('can start with the highest or the biggest budget', () => {
    open();
    fireEvent.change(screen.getByRole('combobox', { name: 'Order' }), { target: { value: 'biggest' } });
    expect(box('Every county, biggest budget first')).toBeVisible();
    expect(names()[0]).toBe('Nairobi');
    fireEvent.change(screen.getByRole('combobox', { name: 'Order' }), { target: { value: 'highest' } });
    expect(names()).not.toContain('Siaya');
  });
});

describe('the years', () => {
  it('takes the year from the address, and the newest full year when it has none', () => {
    expect(askedYear('2024/25')).toBe('2024-25');
    expect(askedYear('FY2025/26 9M')).toBe('');
    expect(periodFor(periods, '')).toEqual({ year: '2025-26' });
    expect(periodFor(periods, '2026-27')).toEqual({ year: '2026-27', part: 'first-3-months' });
    expect(periodFor(periods, '2019-20')).toEqual({ year: '2025-26' });
    expect(periodFor(undefined, '2024-25')).toEqual({ year: '2025-26' });
  });

  it('says in the menu what each year has', () => {
    open();
    const year = screen.getByRole('combobox', { name: 'Year' });
    expect(within(year).getAllByRole('option').map(option => option.textContent)).toEqual([
      '2025/26', '2024/25: spending and audits', '2026/27, first 3 months: spending so far',
    ]);
    act(() => { fireEvent.change(year, { target: { value: '2024-25' } }); window.dispatchEvent(new Event('address')); });
    expect(window.location.search).toBe('?year=2024-25');
    expect(screen.getByRole('option', { name: '2025/26: spending, audits not out yet' })).toBeInTheDocument();
  });

  it('passes and fails no one for part of a year', () => {
    const { container } = open('/transparency?year=2026-27', { budget: threeMonths });
    expect(screen.getByText('Counties were given KES 652 billion for the year, and spent 79 billion. 2026/27, first 3 months.')).toBeVisible();
    expect(step('3. Not spent yet')).toHaveTextContent('KES 573B was still to be spent. The year isn’t over.');
    expect(container.querySelector('[data-wrong], [data-tone="red"], [data-tone="amber"]')).toBeNull();
    expect(container.innerHTML).not.toContain('var(--kit-red)');
  });

  it('gives the reason for what a report does not have', () => {
    open('/transparency?year=2024-25', { budget: yearBefore });
    expect(box('Building projects that have stopped')).toHaveTextContent('This report has no table of stopped projects.');
    expect(screen.getByText('The report has this in each county’s own section. We have not loaded it yet.')).toBeVisible();
    expect(document.body).not.toHaveTextContent(/KES 0(?![.\d])|NaN|null/);
  });
});

describe('getting the figures', () => {
  it('arrives from the server with them, and asks for nothing twice', async () => {
    window.history.replaceState(null, '', '/transparency');
    get.mockImplementation((address: string) => Promise.resolve({ data: address.includes('/periods') ? periods : address.startsWith('/budget-records') ? fullYear : address.includes('/verdicts') ? data.verdicts : data.counts }));
    const page = await MoneyPage({ searchParams: Promise.resolve({}) });
    const asked = get.mock.calls.length;
    render(<QueryClientProvider client={new QueryClient()}><LangProvider>{page}</LangProvider></QueryClientProvider>);
    expect(names()).toHaveLength(6);
    await act(async () => {});
    expect(get).toHaveBeenCalledTimes(asked);
  });

  it('keeps the money on the page when the audits do not load, and can try again', async () => {
    get.mockRejectedValue(new Error('down'));
    open('/transparency', { verdicts: false, counts: false });
    const again = await within(step('4. Checked')).findByRole('button', { name: 'Try again' });
    expect(step('1. Given')).toHaveTextContent('KES 648B');
    expect(document.body).not.toHaveTextContent('Audit findings195');
    get.mockResolvedValue({ data: data.verdicts });
    fireEvent.click(again);
    expect(await screen.findByText('1 of 47 clean')).toBeVisible();
  });

  it('waits, and says when nothing came', async () => {
    window.history.replaceState(null, '', '/transparency');
    const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><LangProvider><MoneyPageClient /></LangProvider></QueryClientProvider>);
    const waiting = show();
    expect(screen.getByText('Loading the counties’ figures')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('Did not load');
    waiting.unmount();
    get.mockRejectedValue(new Error('down'));
    show();
    await waitFor(() => expect(screen.getByText('Did not load')).toBeVisible());
    expect(document.body).not.toHaveTextContent(/KES/);
  });

  it('has its own title', () => {
    expect(metadata.title).toEqual({ absolute: 'Where did the counties’ money go? | AuditGava' });
  });
});
