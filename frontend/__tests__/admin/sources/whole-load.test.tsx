import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MadeUpRuns, whole } from '@/browser-fixtures/admin-redesign/runs';
import { nightsOf, night } from '@/browser-fixtures/admin-redesign/today';
import Data from '@/app/admin/data/page';
import RunPage from '@/app/admin/data/run/[source]/page';
import { readRun, type RunPlace } from '@/lib/admin/runs';

let mockSource = 'all';
const mockAsk = jest.fn();
jest.mock('next/navigation', () => ({
  useParams: () => ({ source: mockSource }), usePathname: () => '/admin/data', useRouter: () => ({ replace: jest.fn() }),
  notFound: () => { throw new Error('NOT_FOUND'); },
}));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: {
  get: (path: string) => mockAsk('GET', path), post: (path: string, body: unknown) => mockAsk('POST', path, body),
} }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: true, isLoading: false }) }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'admin-one' } }) }));

let server: MadeUpRuns;
beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2027-01-01T15:41:00Z') });
  jest.clearAllMocks();
  mockSource = 'all';
  server = new MadeUpRuns(() => Date.now());
  mockAsk.mockImplementation(async (method: string, path: string, body: never) => {
    if (path === '/admin/nights') return { data: nightsOf(night('2026-12-31'), night('2026-12-30')) };
    if (!path.startsWith('/admin/runs/')) throw new Error('refused');
    const { status, data } = server.ask(method, path, body);
    if (status >= 400) throw Object.assign(new Error('refused'), { response: { status, data } });
    return { data };
  });
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterEach(() => jest.useRealTimers());
const wait = (ms = 0) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
async function open(more: Partial<RunPlace> = {}, page = <RunPage />) {
  server.places[mockSource] = more;
  const view = render(<QueryClientProvider client={new QueryClient()}>{page}</QueryClientProvider>);
  await wait(10);
  return view;
}
const posts = () => mockAsk.mock.calls.filter(([method]) => method === 'POST');
const slip = () => screen.getByRole('region', { name: 'What you get back' });
const dialog = () => screen.getByRole('dialog', { name: 'Run the whole load now?' });

test('it says what it is before anything starts, and offers no try', async () => {
  await open();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Run the load now');
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  expect(screen.getByText(/It is the nightly load, started now/)).toHaveTextContent(/can’t be tried first/);
  expect(screen.getByText('15, all of them')).toBeInTheDocument();
  expect(screen.getByText('47 to 61 minutes')).toBeInTheDocument();
  expect(screen.getByText(/^\d+(:\d\d)? [ap]m\. It still runs$/)).toBeInTheDocument();
  expect(slip().textContent).not.toMatch(/\d/);
  expect(posts()).toEqual([]);
});

test('it asks first, and only a yes starts it', async () => {
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Start' }));
  expect(dialog()).toHaveTextContent('It reads 15 sources with the same checks as every night, and saves the new figures. Budget figures change only when you put a report on the site. It usually takes 47 to 61 minutes.');
  fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
  await wait(10);
  expect(posts()).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'Start' }));
  fireEvent.click(within(dialog()).getByRole('button', { name: 'Run it' }));
  await wait(10);
  expect(posts()).toEqual([['POST', '/admin/runs/all', { kind: 'load' }]]);
});

test('it is followed source by source, and a source that didn’t load is never called loaded', async () => {
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Start' }));
  fireEvent.click(within(dialog()).getByRole('button', { name: 'Run it' }));
  await wait(10);
  expect(screen.getByRole('status')).toHaveTextContent('GitHub has our request. It hasn’t started yet.');
  await wait(5_100); await wait(5_100);
  const list = () => screen.getByRole('region', { name: 'Source by source' });
  expect(within(list()).getAllByRole('listitem')).toHaveLength(15);
  expect(within(list()).getAllByText('Loaded')).toHaveLength(6);
  expect(within(list()).getAllByText('Reading now')).toHaveLength(1);
  expect(within(list()).getAllByText('Waiting')).toHaveLength(8);
  await wait(5_100); await wait(5_100);
  expect(slip()).toHaveTextContent('14 of 15');
  expect(screen.getByRole('status')).toHaveTextContent('1 source didn’t load, and keeps the figures it had. The pages show the new findings, governors and loans now. Budget figures change only when you put a report on the site.');
  const bills = within(list()).getByText('Unpaid bills').closest('li')!;
  expect(bills).toHaveTextContent('Site didn’t answer'); expect(bills).toHaveTextContent('Their site was too slow. We stopped after 10 minutes.');
});

test.each([
  ['everything loaded', { ...whole(15, { pages_refreshed: true }, ['pending_bills']) }, 'All 14 sources loaded. The pages show the new findings, governors and loans now. Budget figures change only when you put a report on the site.'],
  ['a check failed', { ...whole(15, { pages_refreshed: false }, ['pending_bills']) }, 'All 14 sources loaded. The pages weren’t refreshed, so they can be up to a day behind. Budget figures change only when you put a report on the site.'],
  ['nobody can tell', { ...whole(15, { pages_refreshed: null }, ['pending_bills']) }, 'All 14 sources loaded. We can’t tell right now whether the pages were refreshed. Budget figures change only when you put a report on the site.'],
  ['it stopped halfway', { ...whole(3, { state: 'failed', reason: { code: 'stopped_on_github', text: 'It was stopped on GitHub.' } }) }, 'It was stopped on GitHub. 3 of 15 sources had loaded by then.'],
  ['nothing began', { ...whole(0, { state: 'not_started', reason: { code: 'github_billing_lock', text: 'GitHub has locked the account.' } }) }, 'GitHub has locked the account. Nothing on the site moved.'],
])('%s', async (_, last, words) => {
  await open({ last });
  expect(screen.getByRole('status')).toHaveTextContent(words);
});

test('one source switched off is said before it starts, and never counted as a miss', async () => {
  await open({ sources: { on: 14, of: 15 }, last: whole(15, { pages_refreshed: true }, ['audits']) });
  expect(screen.getByText('14. You switched 1 off')).toBeInTheDocument();
  expect(slip()).toHaveTextContent(/Didn’t load\s*1/);
  expect(screen.getByText('Auditor-General’s findings').closest('li')).toHaveTextContent('You switched it off.');
});

test('close to the night it is off, and says why', async () => {
  await open({ why_not: { code: 'night_soon', text: 'Tonight’s load starts soon, and this would delay it. Try again after it.' } });
  expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled();
  expect(screen.getByText(/this would delay it/)).toBeInTheDocument();
});

test('Data has the button, and not without the key', async () => {
  const view = await open({}, <Data />);
  expect(screen.getByRole('link', { name: 'Run the load now' })).toHaveAttribute('href', '/admin/data/run/all');
  view.unmount();
  await open({ can_run: false }, <Data />);
  expect(screen.getByRole('table')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Run the load now' })).not.toBeInTheDocument();
});

test('Data keeps the button’s room while it asks, so nothing moves, and the nights don’t wait for it', async () => {
  const answers = mockAsk.getMockImplementation()!;
  let say!: () => void;
  const slow = new Promise<void>(done => { say = done; });
  mockAsk.mockImplementation(async (method: string, path: string, body: never) => {
    if (path === '/admin/runs/all') await slow;
    return answers(method, path, body);
  });
  await open({}, <Data />);
  expect(screen.getByRole('table')).toBeInTheDocument();
  expect(document.querySelector('.room')).toBeInTheDocument();
  say();
  await wait(10);
  expect(screen.getByRole('link', { name: 'Run the load now' })).toBeInTheDocument();
  expect(document.querySelector('.room')).not.toBeInTheDocument();
});

test('the Auditor-General’s page points to the whole load in place of "Load it"', async () => {
  mockSource = 'audits';
  await open();
  expect(screen.getByRole('radio', { name: /Try it first/ })).toBeChecked();
  expect(screen.queryByRole('radio', { name: /Load it/ })).not.toBeInTheDocument();
  expect(screen.getByText(/It can’t be loaded on its own/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Run the load now' })).toHaveAttribute('href', '/admin/data/run/all');
});

test.each([
  ['a count that doesn’t match its list', { ...whole(15), sources_loaded: 15 }],
  ['no list at all', { ...whole(15), sources: undefined }],
])('an answer with %s is refused', (_, answer) => expect(() => readRun(answer)).toThrow('Invalid admin answer'));
