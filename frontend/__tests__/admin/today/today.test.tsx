import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Today from '@/app/admin/page';
import Layout from '@/app/admin/layout';
import { county, MadeUpNewReports, national, out, stuck } from '@/browser-fixtures/admin-redesign/newReports';
import { due, HEALTH, idle, LOCKED, MORNINGS, night, nightsOf, WAITING } from '@/browser-fixtures/admin-redesign/today';
import api from '@/lib/api/axios';
import { nightDate } from '@/lib/admin/nights';
import { nightAnswer } from '@/lib/admin/overview';

let mockActor = 'actor-A';
let mockIsAdmin = true;
jest.mock('next/navigation', () => ({ usePathname: () => '/admin', useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: mockIsAdmin, isLoading: false }), AdminGuard: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: mockActor }, signOut: jest.fn() }) }));

type Answers = Partial<Record<'nights' | 'waiting' | 'health' | 'reports', unknown>>;
const one = () => new MadeUpNewReports([county()]).list();
const get = api.get as jest.Mock;
const wire = (health: object) => ({ server: { state: 'up' }, ...health });
/** An `Error` refuses, anything else is the answer. */
function answers({ nights = MORNINGS.Main.nights, waiting = MORNINGS.Main.waiting, health = wire(MORNINGS.Main.health), reports = one() }: Answers = {}) {
  get.mockImplementation(async (path: string) => {
    const given = { '/admin/nights': nights, '/admin/waiting': waiting, '/admin/health': health, '/admin/new-reports': reports }[path];
    if (given === undefined || given instanceof Error) throw given ?? Error(`Nobody should ask for ${path}`);
    return { data: given };
  });
}
function mount(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0, gcTime: 0 } } });
  const wrap = (child: React.ReactNode) => <QueryClientProvider client={client}>{child}</QueryClientProvider>;
  return { ...render(wrap(node)), client, again: (child: React.ReactNode) => wrap(child) };
}
const box = (name: string) => within(screen.getByRole('region', { name }));
const title = () => screen.getByRole('heading', { level: 1 });

beforeEach(() => {
  mockActor = 'actor-A'; mockIsAdmin = true; get.mockReset(); answers();
  jest.useFakeTimers({ now: new Date(MORNINGS.Main.now), doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'queueMicrotask', 'nextTick', 'performance'] });
});
afterEach(() => jest.useRealTimers());

test('the title is the answer, and every box is filled from its own question', async () => {
  mount(<Today />);
  await waitFor(() => expect(title()).toHaveTextContent('Last night’s load didn’t start'));
  // Whose night it was depends on where this test runs. sentences.test.ts has the exact words.
  const { nights, health } = MORNINGS.Main;
  expect(screen.getByText(`Friday 1 January 2027. ${nightAnswer({ nights, health, now: new Date() }).line}`)).toBeVisible();
  const night = box('Last night’s load');
  expect(night.getByRole('link', { name: /Open GitHub billing/ })).toHaveAttribute('href', 'https://github.com/settings/billing');
  expect(night.getAllByRole('listitem')).toHaveLength(14);
  expect(night.getByRole('link', { name: `${nightDate('2026-12-30T02:00:00Z')}: 12 of 15 loaded` })).toHaveAttribute('href', '/admin/data/nights/2026-12-30');
  const waits = box('Waiting for you');
  await waitFor(() => expect(waits.getAllByRole('listitem')).toHaveLength(5));
  const rows = waits.getAllByRole('listitem').map(row => row.textContent);
  expect(rows[1]).toBe('1New reportThe counties’ report, 2025/26. Readers don’t see it yetLook at it, new report');
  expect(waits.getByText('GitHub bill to fix')).toBeVisible();
  expect(waits.getByText('The oldest has waited since 1 November')).toBeVisible();
  expect(waits.getByText('Readers can’t report any yet. It is switched off')).toBeVisible();
  const ok = box('Is the site OK?');
  for (const words of ['Both addresses open', 'Answering', 'Locked', 'Account locked over billing', '0 new', 'Since yesterday']) expect(ok.getByText(words)).toBeVisible();
  expect(ok.getByRole('link', { name: 'See more' })).toHaveAttribute('href', '/admin/health');
  expect(box('Posts').getByText('Nothing has ever been posted. Posting is off on Facebook and Instagram.')).toBeVisible();
  expect(box('Readers').getByText('Newsletter sign-ups').nextSibling).toHaveTextContent('3');
  expect(screen.queryByText(/Add a report/)).not.toBeInTheDocument();
});

test('a good morning has no bill to fix', async () => {
  answers({ nights: MORNINGS.TodayGood.nights, waiting: WAITING, health: wire(HEALTH) });
  jest.setSystemTime(new Date(MORNINGS.TodayGood.now));
  mount(<Today />);
  await waitFor(() => expect(title()).toHaveTextContent('Everything loaded last night'));
  await waitFor(() => expect(box('Waiting for you').getAllByRole('listitem')).toHaveLength(4));
  expect(box('Last night’s load').getByRole('link', { name: 'See the whole night' })).toHaveAttribute('href', '/admin/data/nights/2026-12-31');
  expect(box('Is the site OK?').getByText('Started on time')).toBeVisible();
});

test('with no server it says so, keeps the boxes that did answer, and tries again when asked', async () => {
  answers({ nights: Error('down') });
  mount(<Today />);
  await waitFor(() => expect(title()).toHaveTextContent('We can’t tell how last night went'));
  expect(screen.getByText('Friday 1 January 2027.')).toBeVisible();
  const night = box('Last night’s load');
  expect(night.getByRole('alert')).toHaveTextContent('We can’t reach the server, so we don’t know how last night went.');
  expect(box('Posts').getByText('Scheduled')).toBeVisible();
  answers();
  fireEvent.click(night.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(title()).toHaveTextContent('Last night’s load didn’t start'));
});

test('what can’t be read is never 0 and never "up"', async () => {
  answers({
    waiting: { posts_to_check: null, findings_held_back: null, new_reports: null, mistakes: null, github: null },
    health: wire({ ...HEALTH, website: { state: 'unknown', addresses: [] }, github: null, errors: { state: 'not_connected', found: null }, posts: null, readers: null }),
  });
  mount(<Today />);
  await waitFor(() => expect(screen.getByText(/We can’t tell right now if the site is up\./)).toBeVisible());
  const waits = box('Waiting for you');
  await waitFor(() => expect(waits.getAllByText('–')).toHaveLength(4));
  expect(waits.queryByText('0')).not.toBeInTheDocument();
  const ok = box('Is the site OK?');
  expect(ok.getAllByText('Can’t tell')).toHaveLength(2);
  expect(ok.getByText('Not connected yet')).toBeVisible();
  expect(ok.queryByText('0 new')).not.toBeInTheDocument();
  expect(ok.getAllByText('Up')).toHaveLength(1);
  expect(box('Posts').getByRole('alert')).toHaveTextContent('we don’t know about the posts');
  expect(box('Readers').getByRole('alert')).toHaveTextContent('we don’t know who signed up');
});

test('an answer in the wrong shape is refused, not shown', async () => {
  answers({ nights: nightsOf({ ...night('2027-01-01'), sources_loaded: 3 }), health: wire({ ...HEALTH, readers: { ...HEALTH.readers, sign_ups: -1 } }) });
  mount(<Today />);
  await waitFor(() => expect(title()).toHaveTextContent('We can’t tell how last night went'));
  expect(screen.queryByText('-1')).not.toBeInTheDocument();
  expect(box('Is the site OK?').getByRole('alert')).toBeVisible();
});

test('"Check again" asks all of it again, and has the server look again', async () => {
  mount(<Today />);
  const button = await screen.findByRole('button', { name: 'Check again' });
  await waitFor(() => expect(get).toHaveBeenCalledTimes(4));
  get.mockClear();
  fireEvent.click(button);
  expect(button).toBeDisabled();
  await waitFor(() => expect(button).toBeEnabled());
  expect(get.mock.calls.map(([path, options]) => [path, options.params]).sort()).toEqual([
    ['/admin/health', { again: true }], ['/admin/new-reports', undefined], ['/admin/nights', { count: 14 }], ['/admin/waiting', undefined]]);
});

test('a load that is due or running is asked about again by itself', async () => {
  jest.useFakeTimers({ now: new Date('2027-01-01T02:05:00Z') });
  answers({ nights: nightsOf(due('2027-01-01'), night('2026-12-31')) });
  mount(<Today />);
  await act(async () => { await jest.advanceTimersByTimeAsync(100); });
  expect(title()).toHaveTextContent(/load hasn’t started yet$/);
  answers({ nights: nightsOf(idle('2027-01-01'), night('2026-12-31')) });
  await act(async () => { await jest.advanceTimersByTimeAsync(20_100); });
  expect(title()).toHaveTextContent(/load didn’t start$/);
});

test('while nothing is known it shows the shapes, and no number', () => {
  get.mockImplementation(() => new Promise(() => {}));
  mount(<Today />);
  expect(title()).toHaveTextContent('Loading…');
  expect(screen.getAllByRole('status').length).toBeGreaterThanOrEqual(5);
  expect(screen.queryByText('0')).not.toBeInTheDocument();
});

test('another admin never sees the last one’s numbers', async () => {
  const forActor = (path: string) => path === '/admin/health' ? wire({ ...HEALTH, readers: { ...HEALTH.readers, sign_ups: mockActor === 'actor-A' ? 11 : 22 } })
    : path === '/admin/nights' ? MORNINGS.Main.nights : LOCKED;
  get.mockImplementation(async (path: string) => ({ data: forActor(path) }));
  const view = mount(<Today />);
  await waitFor(() => expect(box('Readers').getByText('11')).toBeVisible());
  mockActor = 'actor-B'; view.rerender(view.again(<Today />));
  await waitFor(() => expect(box('Readers').getByText('22')).toBeVisible());
  expect(screen.queryByText('11', { selector: 'dd' })).not.toBeInTheDocument();
});

test('the frame stops the leaving admin’s question, and not the next one’s', async () => {
  let signal: AbortSignal | undefined, finish: (value: unknown) => void = () => {};
  get.mockImplementation((path: string, options: { signal: AbortSignal }) => {
    if (path !== '/admin/health') return Promise.reject(Error('not in this test'));
    if (mockActor === 'actor-B') return Promise.resolve({ data: wire({ ...HEALTH, readers: { ...HEALTH.readers, sign_ups: 22 } }) });
    signal = options.signal;
    return new Promise(resolve => { finish = resolve; });
  });
  const view = mount(<Layout><Today /></Layout>);
  await waitFor(() => expect(signal).toBeDefined());
  mockActor = 'actor-B'; view.rerender(view.again(<Layout><Today /></Layout>));
  await waitFor(() => expect(signal!.aborted).toBe(true));
  expect(view.client.getQueryCache().getAll().some(query => query.queryKey[2] === 'actor-A')).toBe(false);
  await waitFor(() => expect(box('Readers').getByText('22')).toBeVisible());
  finish({ data: wire({ ...HEALTH, readers: { ...HEALTH.readers, sign_ups: 11 } }) });
  await waitFor(() => expect(box('Readers').queryByText('11')).not.toBeInTheDocument());
});

test('somebody who is not an admin asks for nothing', () => {
  mockIsAdmin = false;
  mount(<Today />);
  expect(get).not.toHaveBeenCalled();
});

/* ── New reports ── */

const made = (...those: ReturnType<typeof county>[]) => new MadeUpNewReports(those);
const left = (more: object) => Object.assign(made(), more).list();
test.each([
  ['none', made().list(), '0New reportsNone are waitingLook at the new reports', '/admin/data/new-reports'],
  ['one that is ready', made(county()).list(), '1New reportThe counties’ report, 2025/26. Readers don’t see it yetLook at it, new report', `/admin/data/new-reports/${county().id}`],
  ['two that are ready: the newest is named', made(national({ year: '2024-25', name: 'The national report, 2024/25' }), county()).list(), '2New reportsThe counties’ report, 2025/26. Readers don’t see it yetLook at it, new report', `/admin/data/new-reports/${county().id}`],
  ['one we couldn’t read', made(stuck()).list(), '1New reportOne table couldn’t be readSee why, new report', `/admin/data/new-reports/${stuck().id}`],
  ['one that is out', left({ out: [out({ came: 'turned_away' })] }), '1New reportA new national report is out. Their site turned us away. You can save it in your browser and add itAdd it, new report', `/admin/data/new-reports?add=${out().id}#add`],
])('the row for new reports: %s', async (_, list, words, to) => {
  answers({ waiting: { ...WAITING, new_reports: { count: list.count } }, reports: list });
  mount(<Today />);
  const row = await waitFor(() => box('Waiting for you').getAllByRole('listitem')[0]);
  expect(row).toHaveTextContent(words);
  expect(within(row).getByRole('link')).toHaveAttribute('href', to);
});

test('the number stands, also when the list behind it can’t be read', async () => {
  answers({ waiting: { ...WAITING, new_reports: { count: 2 } }, reports: Error('down') });
  mount(<Today />);
  await waitFor(() => expect(box('Waiting for you').getAllByRole('listitem')[0]).toHaveTextContent('2New reportsReaders don’t see them yetLook at the new reports'));
});
