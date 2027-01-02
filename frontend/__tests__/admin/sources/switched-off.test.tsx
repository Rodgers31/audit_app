import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DECEMBER, NEEDS_A_LOOK, SOURCES, source } from '@/browser-fixtures/admin-redesign/data';
import { MadeUpRuns } from '@/browser-fixtures/admin-redesign/runs';
import Data from '@/app/admin/data/page';
import OneSource from '@/app/admin/data/sources/[source]/page';
import OneNight from '@/app/admin/data/nights/[night]/page';
import { NightBars, StateMark, markOf, type Night } from '@/components/admin/kit';
import { readNight } from '@/lib/admin/nights';
import { notLoaded, switchedOff, whatHappenedNext } from '@/lib/admin/sources';

/** "You switched it off", and never "failed", on every page that shows a night. */
let mockParams: Record<string, string> = {};
const mockAsk = jest.fn();
jest.mock('next/navigation', () => ({
  useParams: () => mockParams, useRouter: () => ({ replace: jest.fn() }), usePathname: () => '/admin/data', notFound: () => { throw new Error('NOT_FOUND'); },
}));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: {
  get: (path: string) => mockAsk('GET', path), post: (path: string, body: unknown) => mockAsk('POST', path, body), put: (path: string, body: unknown) => mockAsk('PUT', path, body),
} }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: true, isLoading: false }) }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'admin-one' } }) }));

const OFF = { state: 'switched_off' as const, reason: { code: 'switched_off', text: 'You switched it off.' }, started_at: null, finished_at: null, minutes: null, job_id: null };
function without(night: Night, off: string): Night {
  const sources = night.sources.map(row => row.source === off ? { ...row, ...OFF } : row);
  return { ...night, sources, sources_total: sources.filter(row => row.state !== 'switched_off').length, sources_loaded: sources.filter(row => row.state === 'loaded').length };
}
/** The newest two nights that ran, with one source off. */
const NIGHTS = DECEMBER.map((night, i) => i === 1 || i === 2 ? without(night, 'pending_bills') : night);
let server: MadeUpRuns;
let refuse: unknown;
beforeEach(() => {
  server = new MadeUpRuns(() => Date.now()); refuse = null;
  mockAsk.mockReset().mockImplementation(async (method: string, path: string, body: never) => {
    if (path.startsWith('/admin/runs/')) {
      if (method === 'PUT' && refuse) throw refuse;
      return { data: server.ask(method, path, body).data };
    }
    const answers: Record<string, unknown> = {
      '/admin/nights': { nights: NIGHTS, next_due_at: '2027-01-02T02:00:00Z', github: 'ok', github_asked_at: null }, '/admin/sources': SOURCES, '/admin/sources/needs-a-look': NEEDS_A_LOOK,
      ...Object.fromEntries(NIGHTS.map(night => [`/admin/nights/${night.night}`, night])), '/admin/sources/pending_bills': source('pending_bills'), '/admin/sources/cra': source('cra'),
    };
    if (!(path in answers)) throw Object.assign(new Error('refused'), { response: { status: 404 } });
    return { data: answers[path] };
  });
});
function open(page: React.ReactNode, params: Record<string, string> = {}) {
  mockParams = params;
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } })}>{page}</QueryClientProvider>);
}

test('a night is read with its count, and only when the count leaves it out', () => {
  expect(readNight(NIGHTS[1])).toEqual(NIGHTS[1]);
  expect(NIGHTS[1].sources_total).toBe(14);
  expect(() => readNight({ ...NIGHTS[1], sources_total: 15 })).toThrow('Invalid admin answer');
});

test('it isn’t among what didn’t load, and isn’t said to have missed again', () => {
  expect(notLoaded(NIGHTS[1]).map(row => row.source)).not.toContain('pending_bills');
  expect(switchedOff(NIGHTS[1]).map(row => row.source)).toEqual(['pending_bills']);
  const missed = DECEMBER.find(night => night.sources.some(row => row.source === 'pending_bills' && row.state !== 'loaded') && night.state === 'partly')!;
  const next = without(DECEMBER.find(night => night.state === 'loaded' || night.state === 'partly')!, 'pending_bills');
  expect(whatHappenedNext(missed.sources.filter(row => row.source === 'pending_bills'), next, '31 December')).toBeNull();
});

test('its mark has a shape and a word of its own', () => {
  render(<StateMark mark={markOf('switched_off')} />);
  expect(screen.getByRole('img', { name: 'Switched off' })).toHaveAttribute('data-mark', 'off');
});

test('the bar of a night with one source off and the rest loaded is a full one', () => {
  const all = { ...NIGHTS[1], state: 'loaded' as const, sources_loaded: 14 };
  const { container } = render(<NightBars nights={[all]} href={night => `/${night.night}`} />);
  expect(container.querySelector('[data-state]')).toHaveAttribute('data-state', 'all');
});

test('Data: the mark says so, and the key explains it only when there is one', async () => {
  const { unmount } = open(<Data />);
  const table = await screen.findByRole('table');
  expect(within(table).getAllByRole('link', { name: /^Unpaid bills, .*: switched off$/ })).toHaveLength(2);
  expect(screen.getAllByText('Switched off').length).toBeGreaterThan(0);
  unmount();
  mockAsk.mockImplementation(async (_: string, path: string) => ({ data: path === '/admin/nights' ? { nights: DECEMBER, next_due_at: '2027-01-02T02:00:00Z', github: 'ok', github_asked_at: null } : SOURCES }));
  open(<Data />);
  await screen.findByRole('table');
  expect(screen.queryByText('Switched off')).not.toBeInTheDocument();
});

test('one night: who switched it off, in its own words, and no failure', async () => {
  open(<OneNight />, { night: NIGHTS[1].night });
  const row = (await screen.findAllByText('You switched it off.'))[0].closest('li')!;
  expect(row).toHaveTextContent('Unpaid bills');
  expect(row).not.toHaveTextContent(/fail|didn’t/i);
  expect(row.querySelector('[data-mark]')).toHaveAttribute('data-mark', 'off');
});

describe('the switch on a source', () => {
  const toggle = () => screen.findByRole('switch', { name: 'Read it every night' });

  test('is on, goes off when asked, and the nights it was off are not among its misses', async () => {
    open(<OneSource />, { source: 'pending_bills' });
    expect(await toggle()).toBeChecked();
    expect(screen.getByText('Off keeps the figures we have and stops trying.')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Why it missed' })).not.toHaveTextContent('switched');
    fireEvent.click(await toggle());
    await waitFor(async () => expect(await toggle()).not.toBeChecked());
    expect(mockAsk.mock.calls.filter(([method]) => method === 'PUT')).toEqual([['PUT', '/admin/runs/pending_bills/nightly', { on: false }]]);
  });

  test('goes back when the server refuses, and says why', async () => {
    refuse = { response: { status: 409, data: { code: 'last_ones', text: 'The night has to read at least two sources.' } } };
    open(<OneSource />, { source: 'pending_bills' });
    fireEvent.click(await toggle());
    expect(await screen.findByRole('alert')).toHaveTextContent('The night has to read at least two sources.');
    expect(await toggle()).toBeChecked();
  });

  test('can’t be moved for one of the last two, and says why', async () => {
    server.places.pending_bills = { nightly: { on: true, changed_at: null, can_switch: false } };
    open(<OneSource />, { source: 'pending_bills' });
    expect(await toggle()).toBeDisabled();
    expect(screen.getByText('The night has to read at least two sources.')).toBeInTheDocument();
  });

  test('a source the night never reads has none, and can still be run', async () => {
    open(<OneSource />, { source: 'cra' });
    expect(await screen.findByRole('link', { name: 'Run it now' })).toHaveAttribute('href', '/admin/data/run/cra');
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  test('without the key there is no "Run it now", and the switch still works', async () => {
    server.places.pending_bills = { can_run: false };
    open(<OneSource />, { source: 'pending_bills' });
    expect(await toggle()).toBeEnabled();
    expect(screen.queryByRole('link', { name: 'Run it now' })).not.toBeInTheDocument();
  });

  test('when it can’t be read, it is neither on nor off', async () => {
    const before = mockAsk.getMockImplementation()!;
    mockAsk.mockImplementation(async (method: string, path: string, body: never) => { if (path.startsWith('/admin/runs/')) throw new Error('down'); return before(method, path, body); });
    open(<OneSource />, { source: 'pending_bills' });
    const box = await screen.findByRole('region', { name: 'If it keeps missing' });
    expect(box).toHaveTextContent('We can’t tell right now');
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });
});
