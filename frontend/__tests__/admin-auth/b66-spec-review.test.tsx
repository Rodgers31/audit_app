import React, { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AdminLayout from '@/app/admin/layout';
import Overview from '@/app/admin/page';
import Run from '@/app/admin/data/run/[source]/page';
import { HEALTH, MORNINGS } from '@/browser-fixtures/admin-redesign/today';

let mockPath = '/admin';
let mockAuth: any;
const mockReplace = jest.fn();
const mockRouter = { replace: mockReplace, back: jest.fn() };
const mockGet = jest.fn();
const mockPost = jest.fn();
jest.mock('next/navigation', () => ({
  usePathname: () => mockPath,
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({ source: 'counties_budget' }),
  useRouter: () => mockRouter,
}));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => mockAuth }));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: {
  get: (...args: unknown[]) => mockGet(...args), post: (...args: unknown[]) => mockPost(...args),
} }));
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth: {
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
} }) }));

const actorA = '00000000-0000-4000-8000-000000000001';
const actorB = '00000000-0000-4000-8000-000000000002';
type Pending = { path: string; actor: string; signal: AbortSignal; resolve: (value: any) => void; reject: (error: Error) => void };
let pending: Pending[];
let client: QueryClient;
function verified(id = actorA) {
  return { user: { id, roles: ['admin'] }, authUser: { id }, isAuthenticated: true, isLoading: false };
}
function body(path: string, actor: string): unknown {
  const timestamp = new Date().toISOString();
  const values: Record<string, unknown> = {
    '/admin/runs/counties_budget': { source: 'counties_budget', can_run: true, can_load: true, sources: null, back: null, why_not: { code: 'busy', text: actor === actorA ? 'Only actor A' : 'Only actor B' }, usual_minutes: null, next_night_at: '2027-01-02T02:00:00Z', nightly: null, open: null, last: null },
    '/admin/nights': MORNINGS.Main.nights,
    '/admin/health': { ...HEALTH, server: { state: 'up' }, readers: { ...HEALTH.readers, sign_ups: actor === actorA ? 1111 : 2222 } },
    '/admin/waiting': { posts_to_check: { count: 0, oldest_at: null }, findings_held_back: { count: 0 }, mistakes: { on: false, count: null }, github: { state: 'ok', url: null, asked_at: null } },
  };
  if (!(path in values)) throw new Error('Unexpected review fixture read: ' + path);
  return values[path];
}
function tree(running: boolean) {
  return <StrictMode><QueryClientProvider client={client}><AdminLayout>{running ? <Run /> : <Overview />}</AdminLayout></QueryClientProvider></StrictMode>;
}
function painted(element: HTMLElement) {
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    expect(current.style.opacity).not.toBe('0');
    expect(current.style.transform).not.toMatch(/translateY\((?!0px)/);
  }
}
async function settle(actor = actorA, rejected = false) {
  await act(async () => {
    pending.filter(item => item.actor === actor).forEach(item => rejected ? item.reject(new Error('Review fixture unavailable')) : item.resolve({ data: body(item.path, actor) }));
  });
}
beforeEach(() => {
  jest.clearAllMocks();
  pending = [];
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false } } });
  mockAuth = verified();
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  mockGet.mockImplementation((path, { signal }) => new Promise((resolve, reject) => pending.push({ path, actor: mockAuth.user.id, signal, resolve, reject })));
  mockPost.mockImplementation(() => { throw new Error('Review fixture write refused'); });
});
afterEach(() => { cleanup(); client.clear(); });

describe.each([false, true])('actual guarded route, the run page: %s', running => {
  const title = running ? 'Run county budgets now' : 'Last night’s load didn’t start';
  const [onlyA, onlyB] = running ? ['Only actor A', 'Only actor B'] : ['1,111', '2,222'];
  beforeEach(() => { mockPath = running ? '/admin/data/run/counties_budget' : '/admin'; });
  test.each(['restoring', 'expired', 'citizen', 'wrong-actor', 'malformed-role'])('%s refuses private rendering and requests', state => {
    if (state === 'restoring') mockAuth = { ...verified(), isLoading: true };
    if (state === 'expired') mockAuth = { ...verified(), isAuthenticated: false };
    if (state === 'citizen') mockAuth = { ...verified(), user: { id: actorA, roles: ['citizen'] } };
    if (state === 'wrong-actor') mockAuth = { ...verified(), authUser: { id: actorB } };
    if (state === 'malformed-role') mockAuth = { ...verified(), user: { id: actorA, roles: 'admin' } };
    render(tree(running));
    expect(screen.queryByRole('heading', { name: title })).not.toBeInTheDocument();
    expect(mockGet).not.toHaveBeenCalled();
    expect(mockPost).not.toHaveBeenCalled();
    if (state !== 'restoring') expect(mockReplace).toHaveBeenCalledWith('/');
  });

  test('slow reads preserve immediate working content; late populated sections paint without entrances', async () => {
    render(tree(running));
    await waitFor(() => expect(pending.length).toBeGreaterThanOrEqual(running ? 1 : 3));
    painted(screen.getByText(running ? title : 'Waiting for you'));
    if (running) expect(screen.queryByRole('button', { name: 'Start' })).not.toBeInTheDocument();
    // Data is deliberately unresolved until all initial-state checks above run.
    await settle();
    await waitFor(() => expect(screen.getAllByText(onlyA).length).toBeGreaterThan(0));
    screen.getAllByText(onlyA).forEach(painted);
    if (!running) {
      ['Waiting for you', 'Is the site OK?', 'Posts', 'Readers'].forEach(name => painted(screen.getByRole('heading', { name })));
      painted(screen.getByRole('heading', { name: title }));
    } else {
      expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled();
    }
    expect(mockPost).not.toHaveBeenCalled();
  });

  test('failed reads retain unavailable evidence and a functional refresh', async () => {
    render(tree(running));
    await waitFor(() => expect(pending.length).toBeGreaterThanOrEqual(running ? 1 : 3));
    // Each asks once more by itself before it says so.
    const first = pending.length;
    await settle(actorA, true);
    await waitFor(() => expect(pending.length).toBeGreaterThanOrEqual(first + (running ? 1 : 3)), { timeout: 3_000 });
    await settle(actorA, true);
    await waitFor(() => expect(screen.getByText(running ? /so we don’t know if it can be run now/ : /so we don’t know how last night went/)).toBeInTheDocument());
    const refresh = screen.getAllByRole('button', { name: 'Try again' })[0];
    await waitFor(() => expect(refresh).toBeEnabled());
    const count = pending.length;
    fireEvent.click(refresh);
    await waitFor(() => expect(pending.length).toBeGreaterThan(count));
    await settle();
    await waitFor(() => expect(screen.getAllByText(onlyA).length).toBeGreaterThan(0));
    expect(mockPost).not.toHaveBeenCalled();
  });

  test('identity transition aborts prior requests and hides their delayed replies; unmount/remount stays isolated', async () => {
    const view = render(tree(running));
    await waitFor(() => expect(pending.length).toBeGreaterThanOrEqual(running ? 1 : 3));
    const prior = [...pending];
    mockAuth = { ...verified(actorB), user: null, isLoading: true };
    view.rerender(tree(running));
    expect(screen.queryByRole('heading', { name: title })).not.toBeInTheDocument();
    expect(prior.every(item => item.signal.aborted)).toBe(true);
    await settle(); // Transport intentionally ignores abort and delivers old actor data.
    expect(screen.queryByText(onlyA)).not.toBeInTheDocument();
    mockAuth = verified(actorB);
    view.rerender(tree(running));
    await waitFor(() => expect(pending.some(item => item.actor === actorB)).toBe(true));
    await settle(actorB);
    await waitFor(() => expect(screen.getAllByText(onlyB).length).toBeGreaterThan(0));
    expect(screen.queryByText(onlyA)).not.toBeInTheDocument();
    view.unmount();
    expect(client.getQueryCache().findAll({ queryKey: ['admin'] })).toHaveLength(0);
    mockAuth = { ...verified(actorA), isAuthenticated: false };
    const reads = mockGet.mock.calls.length;
    render(tree(running));
    expect(mockGet).toHaveBeenCalledTimes(reads);
    expect(screen.queryByText(onlyB)).not.toBeInTheDocument();
    expect(mockPost).not.toHaveBeenCalled();
  });
});
