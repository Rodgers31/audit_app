import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SourcesPageClient from '@/app/sources/SourcesPageClient';
import SourcesPage, { metadata } from '@/app/sources/page';
import { newestAudit, newestBudget, newestCentralBank, newestPrices, newestTreasury, newestWorldBank } from '@/app/sources/sourcesQueries';
import { KRA_YEAR } from '@/data/pages/sources';
import { apiClient } from '@/lib/api/axios';
import { LangProvider } from '@/lib/i18n/LangProvider';
import { allCounties } from '@/test-support/allCounties';
import { answering, ANSWERS as MONEY, sample, show } from '@/test/moneyPages';

jest.mock('@/lib/api/axios', () => ({ apiClient: { get: jest.fn() } }));
jest.mock('next/cache', () => ({ unstable_cache: (read: unknown) => read }));
jest.mock('next/server', () => ({ connection: jest.fn() }));
jest.mock('next/navigation', () => ({ usePathname: () => '/sources', useSearchParams: () => new URLSearchParams() }));

const get = apiClient.get as jest.Mock;
const ANSWERS = { ...MONEY, '/audit-reports': sample('s1-report-list') };
const card = (name: string) => screen.getByRole('heading', { level: 3, name }).closest('li')!;

beforeEach(() => { get.mockReset(); window.localStorage.clear(); });

it('shows seven publishers, each with the newest date the reports give', async () => {
  get.mockImplementation(answering(new Set(), ANSWERS));
  show(<SourcesPageClient />);
  expect(screen.getByRole('heading', { level: 1, name: 'Data and sources' })).toBeVisible();
  await waitFor(() => expect(card('Controller of Budget')).toHaveTextContent('3 months to 30 September 2026'));
  expect(card('Auditor-General')).toHaveTextContent('2024/25');
  await waitFor(() => expect(card('National Treasury')).toHaveTextContent('30 September 2026'));
  expect(card('Central Bank')).toHaveTextContent('June 2026');
  expect(card('Kenya Revenue Authority')).toHaveTextContent('2025/26');
  await waitFor(() => expect(card('Bureau of Statistics')).toHaveTextContent('November 2026'));
  await waitFor(() => expect(card('World Bank')).toHaveTextContent('2025'));
  expect(within(screen.getByRole('region', { name: 'The newest report from each publisher' })).getAllByRole('listitem')).toHaveLength(7);
  expect(screen.queryByText(/unavailable/i)).toBeNull();
});

it('says it is loading, never that a report is missing, while the answers are on their way', () => {
  get.mockReturnValue(new Promise(() => {}));
  show(<SourcesPageClient />);
  expect(within(card('Controller of Budget')).getByText('Loading')).toBeInTheDocument();
  expect(card('Kenya Revenue Authority')).toHaveTextContent('2025/26');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText(/unavailable|did not load/i)).toBeNull();
});

it('keeps every other date when one answer fails, and asks for that one again', async () => {
  const broken = new Set(['/audit-reports']);
  get.mockImplementation(answering(broken, ANSWERS));
  show(<SourcesPageClient />);
  const alert = await screen.findByText('Some dates did not load.', { exact: false });
  await waitFor(() => expect(card('National Treasury')).toHaveTextContent('30 September 2026'));
  expect(card('Auditor-General')).not.toHaveTextContent(/20\d\d/);
  expect(within(card('Auditor-General')).getByRole('link')).toHaveAttribute('href', 'https://oagkenya.go.ke');
  broken.clear();
  const before = get.mock.calls.length;
  fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(card('Auditor-General')).toHaveTextContent('2024/25'));
  expect(get.mock.calls.slice(before).map(([path]) => path)).toEqual(['/audit-reports']);
  expect(screen.queryByText('Some dates did not load.', { exact: false })).toBeNull();
});

it('leaves a date out when the answer has none, and never borrows another publisher’s', () => {
  const debt = sample('s4-debt-records');
  expect(newestTreasury({ ...debt, total: { ...debt.total, source: { ...debt.total.source, as_of: null } } })).toBeNull();
  expect(newestCentralBank({ ...debt, other_totals: [] })).toBeNull();
  expect(newestBudget({ ...sample('s3-periods'), counties: [], national: [] })).toBeNull();
  expect(newestAudit({ ...sample('s1-report-list'), reports: [] })).toBeNull();
  const { prices } = sample('s4-fiscal-2026-27');
  expect(newestPrices({ ...prices, source: { ...prices.source, publisher: 'Someone else' } })).toBeNull();
  expect(newestWorldBank({ loans: [] } as never)).toBeNull();
});

it('keeps the one date no route sends beside its publisher’s own words and address', () => {
  expect(KRA_YEAR.quote).toContain('2025/2026');
  expect(KRA_YEAR.year).toBe('2025/26');
  expect(KRA_YEAR.url).toMatch(/^https:\/\/www\.kra\.go\.ke\//);
  expect(KRA_YEAR.page).toBeNull();
  expect(KRA_YEAR.where).toBeTruthy();
});

it('saves the counties file, and says so when it could not', async () => {
  const data = allCounties();
  const files: Record<string, unknown> = { '/budget-records/counties': data.budget, '/audit-records/verdicts': data.verdicts, '/audit-records/counts': data.counts };
  let up = false;
  get.mockImplementation((path: string) => {
    const file = Object.entries(files).find(([start]) => path.startsWith(`${start}?`));
    if (!file) return answering(new Set(), ANSWERS)(path);
    return up ? Promise.resolve({ data: file[1] }) : Promise.reject(new Error('down'));
  });
  const saved: string[] = [];
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download); });
  Object.assign(URL, { createObjectURL: () => 'blob:counties', revokeObjectURL: () => {} });
  show(<SourcesPageClient />);
  const button = screen.getByRole('button', { name: 'Download the data' });
  fireEvent.click(button);
  expect(await screen.findByText('The data did not load. Try again.')).toBeVisible();
  expect(saved).toEqual([]);
  up = true;
  fireEvent.click(button);
  await waitFor(() => expect(saved).toEqual(['auditgava-counties-2025-26.csv']));
  expect(screen.queryByText('The data did not load. Try again.')).toBeNull();
  click.mockRestore();
});

it('arrives from the server with its dates, and asks for nothing twice', async () => {
  get.mockImplementation(answering(new Set(), ANSWERS));
  const page = await SourcesPage();
  const asked = get.mock.calls.length;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><LangProvider>{page}</LangProvider></QueryClientProvider>);
  expect(card('Controller of Budget')).toHaveTextContent('3 months to 30 September 2026');
  await act(async () => {});
  expect(get).toHaveBeenCalledTimes(asked);
  expect(metadata.title).toBe('Data and sources');
});

it('reads in Kiswahili, dates too', async () => {
  window.localStorage.setItem('auditgava-lang', 'sw');
  get.mockImplementation(answering(new Set(), ANSWERS));
  show(<SourcesPageClient />);
  expect(await screen.findByRole('heading', { level: 1, name: 'Data na vyanzo' })).toBeVisible();
  await waitFor(() => expect(card('Mdhibiti wa Bajeti')).toHaveTextContent('Miezi 3 hadi 30 Septemba 2026'));
  expect(screen.getByRole('button', { name: 'Pakua data' })).toBeVisible();
});
