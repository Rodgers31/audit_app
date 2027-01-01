import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { posting } from '@/browser-fixtures/admin-redesign/posting.cjs';
import PostingPage from '@/app/admin/settings/PostingPage';
import { heading, whatGoesOut } from '@/components/admin/posting/words';
import { decodePosting } from '@/lib/api/posting';
import api from '@/lib/api/axios';

jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() } }));
let actor = '00000000-0000-4000-8000-000000000001';
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: actor } }) }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: true }) }));

const get = jest.mocked(api.get), post = jest.mocked(api.post), patch = jest.mocked(api.patch);
const blocked = { available: false, blockers: ['CALLBACK_INGRESS_UNVERIFIED'] };
let now: ReturnType<typeof posting>, connection: { available: boolean; blockers: string[] };
const FACEBOOK = '00000000-0000-4000-8000-000000000021';
const view = () => <QueryClientProvider client={client}><PostingPage /></QueryClientProvider>;
let client: QueryClient;
const show = () => render(view());
const main = () => screen.findByRole('switch', { name: 'Posting' });

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function open() { this.open = true; };
  HTMLDialogElement.prototype.close = function shut() { this.open = false; };
});
beforeEach(() => {
  jest.clearAllMocks(); sessionStorage.clear(); actor = '00000000-0000-4000-8000-000000000001';
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); connection = blocked; now = posting({});
  get.mockImplementation((async (path: string) => {
    if (path === '/admin/social/posting') return { data: now };
    if (path === '/admin/social/connections/meta/status') return { data: { provider: 'meta', ...connection, access_mode: connection.available ? 'owned_standard' : 'unverified', scopes: [], publishing_adapter_available: false } };
    const platform = path.match(/platform-connections\/([a-z]+)\/status/)?.[1];
    if (platform) return { data: { provider: platform, ...connection, scopes: [], provider_api_version: 'v1', publishing_enabled: false } };
    throw new Error('unanswered');
  }) as never);
});

describe('the one big switch', () => {
  it('never says it is on alone while nothing can be sent', () => {
    expect(heading({ on: true, sender: 'stopped' })).toBe('Posting is on, but the part that sends posts isn’t running.');
    expect(heading({ on: true, sender: 'unknown' })).toContain('we can’t tell');
    expect(heading({ on: true, sender: 'running' })).toBe('Posting is on');
    expect(heading({ on: false, sender: 'stopped' })).toBe('Posting is off');
  });

  it('shows exactly what would go out, and asks first', async () => {
    now = posting({ waits: 1, sender: 'running' });
    show(); fireEvent.click(await main());
    const box = screen.getByRole('dialog', { name: 'Turn posting on?' });
    expect(box).toHaveTextContent('1 approved post goes out to Facebook and Instagram right away: Nairobi’s unpaid bills.');
    fireEvent.click(within(box).getByRole('button', { name: 'Not now' }));
    expect(post).not.toHaveBeenCalled();
  });

  it('sends only the ticked ones, and never ticks a late one by itself', async () => {
    now = posting({ waits: 4, sender: 'running' });
    post.mockImplementation((async () => ({ data: { ...posting({ on: true, sender: 'running', waits: 0 }), queued: [now.waiting[0].post_id, now.waiting[1].post_id] } })) as never);
    show(); fireEvent.click(await main());
    const ticks = screen.getAllByRole('checkbox');
    expect(ticks.map(tick => (tick as HTMLInputElement).checked)).toEqual([true, true, false, false]);
    expect(ticks[3]).toBeDisabled();
    expect(screen.getByText('Its picture can’t be sent.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Turn it on' }));
    expect(await screen.findByText('Posting is on. 2 posts will go out.')).toBeVisible();
    expect(post.mock.calls[0].slice(0, 2)).toEqual(['/admin/social/posting/on', { expected_controls_version: 4, list_token: now.list_token,
      posts: [{ post_id: now.waiting[0].post_id, right_away: true, agreed_warnings: [] }, { post_id: now.waiting[1].post_id, right_away: false, agreed_warnings: [] }] }]);
  });

  it.each([[false, 'Turn it on', '/admin/social/posting/on'], [true, 'Send them', '/admin/social/posting/send']] as const)('shows what was found in a post, and sends it only when the owner ticks it (posting on: %s)', async (on, yes, path) => {
    now = posting({ on, waits: 2, sender: 'running', warned: true });
    post.mockImplementation((async () => ({ data: { ...posting({ on: true, sender: 'running', waits: 0 }), queued: [now.waiting[0].post_id] } })) as never);
    show(); if (on) fireEvent.click(await screen.findByRole('button', { name: 'Choose what to send' })); else fireEvent.click(await main());
    const [first, second] = screen.getAllByRole('checkbox');
    expect(first).not.toBeChecked(); expect(second).toBeChecked();
    expect(first.closest('label')).toHaveTextContent('Its picture has no description for blind readers. Tick it if that’s all right.');
    fireEvent.click(first); fireEvent.click(second);
    fireEvent.click(screen.getByRole('button', { name: yes }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0].slice(0, 2)).toEqual([path, { expected_controls_version: 4, list_token: now.list_token, posts: [{ post_id: now.waiting[0].post_id, right_away: true, agreed_warnings: ['ALT_TEXT_MISSING'] }] }]);
  });

  it('asks about a single post too when something was found in it', async () => {
    now = posting({ waits: 1, sender: 'running', warned: true });
    show(); fireEvent.click(await main());
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(screen.getByText('Nothing goes out now. The posts you leave out keep waiting.')).toBeVisible();
  });

  it('shows the new list when it changed while the box was open', async () => {
    now = posting({ waits: 1, sender: 'running' });
    show(); fireEvent.click(await main());
    post.mockRejectedValue({ isAxiosError: true, response: { status: 409, data: { detail: { code: 'LIST_CHANGED', message: 'x', retryable: false, field_errors: [], target_errors: [] } } } });
    now = { ...posting({ waits: 2, sender: 'running' }), list_token: 'd'.repeat(64) };
    fireEvent.click(screen.getByRole('button', { name: 'Turn it on' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/look again/i);
    const ticks = await screen.findAllByRole('checkbox');
    expect(ticks.map(tick => (tick as HTMLInputElement).checked)).toEqual([true, false]);
  });

  it('turns off at once, without asking, and says what waits again', async () => {
    now = posting({ on: true, sender: 'running' });
    post.mockImplementation((async () => ({ data: { ...posting({ waits: 2 }), held_back: ['a', 'b'] } })) as never);
    show(); fireEvent.click(await main());
    expect(await screen.findByText('Posting is off. 2 posts that had been scheduled are waiting again.')).toBeVisible();
    expect(post.mock.calls[0].slice(0, 2)).toEqual(['/admin/social/posting/off', {}]);
  });

  it('says it doesn’t know when the server gives no answer, and reads it again', async () => {
    now = posting({ on: true, sender: 'running' }); post.mockRejectedValue(new Error('lost'));
    show(); fireEvent.click(await main());
    expect(await screen.findByRole('alert')).toHaveTextContent('We don’t know if that worked.');
    expect(get.mock.calls.filter(([path]) => path === '/admin/social/posting')).toHaveLength(2);
  });

  it('draws no switch from an answer it can’t read', async () => {
    now = { ...posting({}), on: undefined as never };
    show();
    expect(await screen.findByText(/we don’t know if posting is on/)).toBeVisible();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(() => decodePosting({ ...posting({}), sender: 'fine' })).toThrow();
  });

  it('writes one post, several and later ones in plain words', () => {
    const { waiting } = decodePosting(posting({ waits: 4 }));
    expect(whatGoesOut(waiting.slice(0, 1))).toEqual(['1 approved post goes out to Facebook and Instagram right away: Nairobi’s unpaid bills.']);
    expect(whatGoesOut(waiting.slice(0, 3))).toEqual(['2 approved posts go out to Facebook and Instagram right away.', '1 approved post goes out to Facebook at its own time.']);
    expect(whatGoesOut([])).toEqual([]);
  });
});

describe('the accounts', () => {
  const facebook = () => screen.findByRole('switch', { name: 'Post to Facebook' });
  const status = (over = {}) => ({ account_id: FACEBOOK, publishing_enabled: false, controls_version: 5, state_token: 'e'.repeat(64), enable_available: true, enable_blockers: [], global_publishing_enabled: false, delivery_holds: ['GLOBAL_PUBLISHING_DISABLED'], ...over });

  it('turns one on and off with what the page last read', async () => {
    patch.mockImplementation((async () => { now = posting({ accounts: true }); return { data: status({ publishing_enabled: true }) }; }) as never);
    show(); fireEvent.click(await facebook());
    await waitFor(async () => expect(await facebook()).toBeChecked());
    expect(patch.mock.calls[0].slice(0, 2)).toEqual([`/admin/social/accounts/${FACEBOOK}/publishing`, expect.objectContaining({ expected_controls_version: 4, expected_state: 'b'.repeat(64), publishing_enabled: true })]);
  });

  it('says why one can’t be turned on, and still lets one be turned off', async () => {
    now = posting({ blocked: true });
    const first = show();
    expect(await facebook()).toBeDisabled();
    expect(await facebook()).toHaveAccessibleDescription('We haven’t checked that it lets us post. Use “Check it” first.');
    first.unmount(); client.clear();
    now = posting({ blocked: true, accounts: true }); show();
    expect(await facebook()).toBeEnabled();
  });

  it.each(['the switch', 'Check it'])('%s keeps its key through a lost answer and a closed page', async what => {
    const verb = what === 'the switch' ? patch : post;
    verb.mockRejectedValueOnce(new Error('lost')).mockResolvedValueOnce({ data: status({ publishing_enabled: what === 'the switch' }) } as never);
    const press = async () => fireEvent.click(what === 'the switch' ? await facebook() : await screen.findByRole('button', { name: /^Check it\s?: Facebook$/ }));
    const first = show(); await press();
    expect(await screen.findByText(/we don’t know|We don’t know/)).toBeVisible();
    await waitFor(async () => expect(await facebook()).toBeEnabled());
    first.unmount(); show(); await press();
    await waitFor(() => expect(verb).toHaveBeenCalledTimes(2));
    expect(verb.mock.calls[1]).toEqual(verb.mock.calls[0]);
  });

  it('sends nothing when it can’t keep the key', async () => {
    const original = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new Error('denied'); };
    try { show(); fireEvent.click(await facebook()); expect(await screen.findByText(/We don’t know if that worked/)).toBeVisible(); expect(patch).not.toHaveBeenCalled(); }
    finally { Storage.prototype.setItem = original; }
  });

  it.each([
    [status(), 'It lets us post. You can turn it on.'],
    [status({ enable_available: false, enable_blockers: ['NATIVE_ADMISSION_UNAVAILABLE'] }), 'The permission is there, but our side isn’t set up to send to it yet.'],
    [status({ controls_version: 9 }), 'We couldn’t check it, so we don’t know. Try again.'],
    [status({ publishing_enabled: true }), 'We couldn’t check it, so we don’t know. Try again.'],
    [status({ state_token: 'b'.repeat(64) }), 'We couldn’t check it, so we don’t know. Try again.'],
    [status({ enable_available: false, enable_blockers: ['PRIVACY_GRANT_BLOCKED'] }), 'We couldn’t check it, so we don’t know. Try again.'],
  ])('“Check it” says what came of it, and turns nothing on (%#)', async (answer, words) => {
    post.mockResolvedValue({ data: answer } as never);
    show(); fireEvent.click(await screen.findByRole('button', { name: /^Check it\s?: Facebook$/ }));
    expect(await screen.findByText(words)).toBeVisible();
    expect(patch).not.toHaveBeenCalled();
  });

  it('never shows a late answer to the next admin', async () => {
    let answer!: (value: unknown) => void; post.mockImplementation(() => new Promise(done => { answer = done; }) as never);
    const page = show(); fireEvent.click(await screen.findByRole('button', { name: /^Check it\s?: Facebook$/ }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    actor = '00000000-0000-4000-8000-000000000002'; page.rerender(view());
    await act(async () => answer({ data: status() }));
    await facebook();
    expect(screen.queryByText('It lets us post. You can turn it on.')).toBeNull();
  });

  it('has no dead Connect button, and says why', async () => {
    show(); await main();
    expect(await screen.findByText(/we haven’t confirmed that they don’t keep a copy/)).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Connect/ })).toBeNull();
    expect(screen.getAllByText('Not connected')).toHaveLength(3);
  });

  it('offers Connect once it is allowed', async () => {
    connection = { available: true, blockers: [] };
    show(); await main();
    expect(await screen.findByRole('button', { name: 'Connect Threads' })).toBeEnabled();
    expect(screen.getByText('Ready to connect when you want it')).toBeVisible();
  });

  it('warns a month ahead that a permission runs out', async () => {
    jest.useFakeTimers({ now: new Date('2027-01-01T12:00:00Z'), doNotFake: ['setTimeout', 'setInterval', 'queueMicrotask', 'nextTick', 'setImmediate', 'performance'] });
    try { show(); await main(); expect(screen.getAllByText('Its permission runs out on 16 January 2027.')).toHaveLength(2); }
    finally { jest.useRealTimers(); }
  });
});
