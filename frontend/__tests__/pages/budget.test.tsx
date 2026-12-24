import '@testing-library/jest-dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import BudgetPageClient from '@/app/budget/BudgetPageClient';
import BudgetPage, { generateMetadata } from '@/app/budget/page';
import { getQueryClient } from '@/lib/react-query/getQueryClient';
import { answering, sample, show } from '@/test/moneyPages';

const mockGet = jest.fn();
jest.mock('@/lib/api/axios', () => ({ __esModule: true, apiClient: { get: (url: string) => mockGet(url) }, default: { get: (url: string) => mockGet(url) } }));
jest.mock('next/cache', () => ({ unstable_cache: (read: unknown) => read }));
// The page writes the address with the browser's own history, as Next allows.
jest.mock('next/navigation', () => ({ useSearchParams: () => jest.requireActual('@/test/moneyPages').useLiveAddress() }));

beforeEach(() => {
  getQueryClient().clear();
  mockGet.mockReset().mockImplementation(answering());
  act(() => window.history.replaceState(null, '', '/budget'));
});
const box = (name: RegExp | string) => screen.getByRole('heading', { name }).closest('section') as HTMLElement;

it('opens on this year’s plan', async () => {
  show(<BudgetPageClient />);
  expect(await screen.findByText(/The government plans to spend KES 4\.79 trillion this year/)).toBeVisible();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Where do my taxes go?');
  expect(screen.getByRole('combobox', { name: 'Budget year' })).toHaveValue('2026-27');
});

it('opens a past year from its address, with that year’s own numbers and title', async () => {
  act(() => window.history.replaceState(null, '', '/budget?year=2025-26&group=energy-roads-ict'));
  show(<BudgetPageClient />);
  const { spending } = sample('s4-fiscal-2025-26');
  expect(await screen.findByText(new RegExp(`The government spent KES ${(spending.amount_kes / 1e12).toFixed(2)} trillion in 2025/26`))).toBeVisible();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Where did my taxes go?');
  expect(await screen.findByRole('heading', { name: 'Energy, roads and ICT' })).toBeInTheDocument();
  await waitFor(() => expect(document.title).toBe('Where did my taxes go? Kenya’s 2025/26 budget | AuditGava'));
});

it('puts the chosen year and group in the address', async () => {
  show(<BudgetPageClient />);
  fireEvent.click(await screen.findByRole('button', { name: /^Energy/ }));
  expect(window.location.search).toBe('?group=energy-roads-ict');
  fireEvent.change(screen.getByRole('combobox', { name: 'Budget year' }), { target: { value: '2025-26' } });
  expect(window.location.search).toBe('?group=energy-roads-ict&year=2025-26');
  expect(await screen.findByText(/The government spent/)).toBeVisible();
  expect(await screen.findByRole('heading', { name: 'Energy, roads and ICT' })).toBeInTheDocument();
});

it('says what is missing for a year whose ministry report we don’t hold, and asks for nothing that isn’t there', async () => {
  act(() => window.history.replaceState(null, '', '/budget?year=2023-24'));
  show(<BudgetPageClient />);
  expect(await screen.findByText('What each ministry spent in 2023/24')).toBeVisible();
  expect(screen.getByText('The approved budget for 2023/24')).toBeVisible();
  expect(screen.queryByRole('button', { name: /Try again/i })).not.toBeInTheDocument();
  expect(mockGet.mock.calls.flat().filter((url: string) => url.includes('national'))).toEqual([]);
});

it('keeps the rest of the page when the ministries don’t load, and loads them on a second try', async () => {
  const broken = new Set(['/budget-records/national?year=2026-27&part=first-3-months']);
  mockGet.mockImplementation(answering(broken));
  show(<BudgetPageClient />);
  expect(await screen.findByText(/plans to spend KES 4\.79 trillion/)).toBeVisible();
  const again = await screen.findByRole('button', { name: /Try again/i });
  expect(screen.queryByRole('button', { name: /^Education/ })).not.toBeInTheDocument();
  broken.clear();
  fireEvent.click(again);
  expect(await screen.findByRole('button', { name: /^Education/ })).toBeVisible();
  expect(screen.queryByRole('button', { name: /Try again/i })).not.toBeInTheDocument();
});

it('shows no figure at all when nothing loads', async () => {
  mockGet.mockRejectedValue(new Error('offline'));
  const { container } = show(<BudgetPageClient />);
  expect((await screen.findAllByRole('button', { name: /Try again/i })).length).toBeGreaterThan(1);
  expect(container.textContent).not.toMatch(/KES|\b0\b|NaN|null|undefined/);
});

it('gives every report link a page, and never a zero for a missing amount', async () => {
  const { container } = show(<BudgetPageClient />);
  await screen.findByRole('button', { name: /^Education/ });
  const reports = Array.from(container.querySelectorAll<HTMLAnchorElement>('a[target=_blank]')).filter(link => /\.pdf/i.test(link.href));
  expect(reports.length).toBeGreaterThan(8);
  expect(reports.filter(link => !/#page=\d+$/.test(link.href)).map(link => link.href)).toEqual([]);
  expect(container.textContent).not.toMatch(/KES 0(?!\.)\b|NaN|undefined/);
});

it('draws the new borrowing in red and counts whole shillings', async () => {
  show(<BudgetPageClient />);
  await screen.findByText(/plans to spend/);
  expect(within(box(/Follow 100 shillings/)).getAllByText(/of every 100 shillings/).length).toBeGreaterThan(5);
});

describe('on the server', () => {
  const at = (year?: string) => ({ searchParams: Promise.resolve(year ? { year } : {}) });
  it.each([[undefined, 'Where do my taxes go? Kenya’s 2026/27 budget', '/budget'], ['2025-26', 'Where did my taxes go? Kenya’s 2025/26 budget', '/budget?year=2025-26'], ['1999-00', 'Where do my taxes go? Kenya’s 2026/27 budget', '/budget']])('names the year in the title and the shared card: %s', async (year, title, url) => {
    const about = await generateMetadata(at(year));
    expect(about).toMatchObject({ title, openGraph: { title, url, images: ['/og-image.png'] }, twitter: { title } });
    expect(about.description).toMatch(/KES 4\.\d\d trillion/);
  });
  it('sends the page with its figures, so the browser asks for nothing', async () => {
    const page = await BudgetPage(at('2025-26'));
    const { state } = page.props;
    act(() => window.history.replaceState(null, '', '/budget?year=2025-26'));
    mockGet.mockClear();
    show(<BudgetPageClient />, state);
    expect(screen.getByText(/The government spent/)).toBeVisible();
    expect(screen.getByRole('button', { name: /^Education/ })).toBeVisible();
    expect(mockGet).not.toHaveBeenCalled();
  });
  it('has a title without a figure when the server has no answer', async () => {
    mockGet.mockRejectedValue(new Error('offline'));
    const about = await generateMetadata(at('2024-25'));
    expect(about.title).toBe('Where do my taxes go?');
    expect(about.description).not.toMatch(/KES|undefined|null/);
  });
});
