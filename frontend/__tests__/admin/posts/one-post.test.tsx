import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import FIGURES from '@/browser-fixtures/admin-redesign/post-figures.json';
import { PostRoom, WAITING_POSTS } from '@/browser-fixtures/admin-redesign/posts';
import NewPost from '@/components/admin/posts/NewPost';
import ToCheck from '@/components/admin/posts/ToCheck';
import { stillSays } from '@/components/admin/posts/FigureCheck';
import { readFigure } from '@/components/admin/posts/posts';
import { SocialEditorPage } from '@/components/admin/social/SocialWorkspace';
import api from '@/lib/api/axios';

const push = jest.fn();
let address = '';
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }), useSearchParams: () => new URLSearchParams(address), usePathname: () => '/admin/posts' }));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() } }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: true }) }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: '00000000-0000-4000-8000-000000000001' } }) }));

// The pretend server answers as a real one does. jsdom has no requests of its own, so these two stand in.
class Answer { constructor(private text: string, public status: number) {} static json(body: unknown, options?: { status?: number }) { return new Answer(JSON.stringify(body), options?.status ?? 200); } async json() { return JSON.parse(this.text); } }
let room: PostRoom, refuse: Record<string, { status: number; code: string }>;
const call = async (method: string, path: string, body: unknown, params?: object) => {
  const url = new URL(`http://site.test/api/v1${path}`);
  for (const [key, value] of Object.entries(params ?? {})) if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  const stop = refuse[`${method} ${path.split('/').pop()}`];
  const answer = stop ? null : await room.answer({ url: String(url), method, json: async () => JSON.parse(JSON.stringify(body ?? {})) } as unknown as Request);
  if (!answer || answer.status >= 400) {
    const detail = stop ? { code: stop.code, message: 'Refused', field_errors: [], target_errors: [], retryable: false } : answer ? (await answer.json()).detail : 'Not in the sample';
    throw { isAxiosError: true, response: { status: stop?.status ?? answer?.status ?? 503, data: { detail } } };
  }
  return { data: await answer.json() };
};
beforeAll(() => {
  Object.defineProperty(globalThis, 'Response', { configurable: true, value: Answer });
  globalThis.structuredClone ??= value => JSON.parse(JSON.stringify(value));
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
beforeEach(() => {
  jest.clearAllMocks(); sessionStorage.clear(); room = new PostRoom(); refuse = {}; address = '';
  let next = 0; Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: () => `00000000-0000-4000-8000-${String(++next + 500).padStart(12, '0')}` });
  (api.get as jest.Mock).mockImplementation((path, options) => call('GET', path, undefined, options?.params));
  (api.post as jest.Mock).mockImplementation((path, body) => call('POST', path, body));
  (api.patch as jest.Mock).mockImplementation((path, body) => call('PATCH', path, body));
});
function show(what: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}>{what}</QueryClientProvider>);
}
const nairobi = WAITING_POSTS[0].id, tax = WAITING_POSTS[1].id;
const tick = () => screen.findByRole('checkbox', { name: /The figure matches the report/ });
const button = (name: string) => screen.getByRole('button', { name });
const did = () => room.calls.map(({ method, path }) => `${method} ${path.split('/').slice(3).join('/') || (path === '/posts' ? 'new' : 'words')}`);

test('the figure is beside its own row in the report, and it can’t be approved before the tick', async () => {
  show(<SocialEditorPage postId={nairobi} />);
  expect(await screen.findByRole('heading', { level: 1, name: 'Nairobi’s unpaid bills' })).toBeInTheDocument();
  expect(screen.getByText('Written 1 November from the Controller of Budget’s report.')).toBeInTheDocument();
  expect(await screen.findByText('KES 86,899,380,000')).toBeInTheDocument();
  expect(screen.getByText('86,899.38').parentElement).toHaveTextContent('Nairobi City86,899.38');
  expect(screen.getByRole('link', { name: /Open page 52/ })).toHaveAttribute('href', expect.stringMatching(/#page=52$/));
  expect(button('Approve')).toBeDisabled();
  expect(screen.getByText('Tick “The figure matches the report” first.')).toBeInTheDocument();
  fireEvent.click(await tick());
  expect(button('Approve')).toBeEnabled();
  expect(screen.getByText('Posting is off, so it will wait in Scheduled until you turn it on.')).toBeInTheDocument();
  expect(room.calls).toEqual([]);
});

test('with posting off, one press checks and approves, and Posts says where it waits and can take it back', async () => {
  const page = show(<SocialEditorPage postId={nairobi} />);
  fireEvent.click(await tick()); fireEvent.click(button('Approve'));
  await waitFor(() => expect(push).toHaveBeenCalledWith('/admin/posts'));
  expect(did()).toEqual(['POST validate', 'POST approve']);
  expect(room.calls[1].body).toEqual({ expected_version: 1, revision_id: WAITING_POSTS[0].revision_id, acknowledged_warning_codes: [], review_attestation: { facts_checked: true, sources_checked: true }, plan: { when: 'now' } });
  page.unmount();
  const list = show(<ToCheck />);
  expect(await screen.findByRole('heading', { name: '2 to check' })).toBeInTheDocument();
  expect(screen.getByText('Approved. It waits in Scheduled until you turn posting on.')).toBeInTheDocument();
  fireEvent.click(button('Undo'));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull());
  expect(room.posts[0]).toMatchObject({ editorial_state: 'pending_review', publication: null, targets: [] });
  expect(room.calls[2]).toMatchObject({ method: 'PATCH', body: { expected_version: 2, title: 'Nairobi’s unpaid bills', for_check: true } });
  expect(await screen.findByRole('heading', { name: '3 to check' })).toBeInTheDocument();
  // It is said once. Coming back later says nothing.
  list.unmount(); show(<ToCheck />);
  await screen.findByRole('heading', { name: '3 to check' });
  expect(screen.queryByText(/^Approved/)).toBeNull();
});

test('a time is kept in Kenya’s clock and sent with the approval', async () => {
  room.postingOn = true;
  show(<SocialEditorPage postId={nairobi} />);
  fireEvent.click(await tick());
  fireEvent.click(screen.getByLabelText(/^Pick a time/));
  fireEvent.change(screen.getByLabelText('Day and time'), { target: { value: '2099-01-06T18:00' } });
  expect(screen.getByLabelText(/^Pick a time/).closest('label')).toHaveTextContent(/Tuesday 6 January 2099, 6:00 pm in Kenya|Tuesday 6 January, 6:00 pm in Kenya/);
  fireEvent.click(button('Approve and schedule'));
  await waitFor(() => expect(push).toHaveBeenCalled());
  expect(room.calls.at(-1)!.body.plan).toEqual({ when: 'at', schedule: { local_time: '2099-01-06T18:00:00', timezone: 'Africa/Nairobi', utc_offset: '+03:00' } });
  expect(room.posts[0].publication!.scheduled_for).toBe('2099-01-06T15:00:00.000Z');
});

test('a time that has passed can’t be approved', async () => {
  show(<SocialEditorPage postId={nairobi} />);
  fireEvent.click(await tick());
  fireEvent.click(screen.getByLabelText(/^Pick a time/));
  fireEvent.change(screen.getByLabelText('Day and time'), { target: { value: '2020-01-06T18:00' } });
  expect(button('Approve and schedule')).toBeDisabled();
  expect(screen.getAllByText('That time has passed. Pick a later one.').length).toBeGreaterThan(0);
});

test('a warning stops the approval until it is read and ticked', async () => {
  const plain = room.answer.bind(room);
  room.answer = async request => {
    const answer = await plain(request);
    if (!request.url.endsWith('/validate')) return answer;
    const body = await answer!.json();
    body.targets[0].warnings = [{ code: 'LONG_TEXT', field: 'text', message: 'Facebook hides the end of long posts.' }];
    return Response.json(body);
  };
  show(<SocialEditorPage postId={nairobi} />);
  fireEvent.click(await tick()); fireEvent.click(button('Approve'));
  fireEvent.click(await screen.findByLabelText('I read this: Facebook hides the end of long posts.'));
  expect(did()).toEqual(['POST validate']);
  expect(await tick()).toBeChecked();
  fireEvent.click(button('Approve'));
  await waitFor(() => expect(push).toHaveBeenCalled());
  expect(room.calls.at(-1)!.body.acknowledged_warning_codes).toEqual(['LONG_TEXT']);
});

test('changed words are saved first, need a new tick, and are checked in the report when the figure is gone from them', async () => {
  show(<SocialEditorPage postId={nairobi} />);
  fireEvent.click(await tick());
  fireEvent.change(screen.getByLabelText('Words'), { target: { value: 'Nairobi County owes KES 90 billion in unpaid bills.' } });
  expect(await tick()).not.toBeChecked();
  expect(screen.getByText('The words no longer say KES 86.9 billion, so check them in the report.')).toBeInTheDocument();
  expect(screen.queryByText('86,899.38')).toBeNull();
  fireEvent.click(await tick()); fireEvent.click(button('Approve'));
  await waitFor(() => expect(push).toHaveBeenCalled());
  expect(did()).toEqual(['PATCH words', 'POST validate', 'POST approve']);
  expect(room.calls[0].body).toMatchObject({ for_check: true, expected_version: 1, document: { master: { text: 'Nairobi County owes KES 90 billion in unpaid bills.' } } });
});

test('a draft that only says a report is out asks for a figure, and picking one fills everything in', async () => {
  show(<SocialEditorPage postId={tax} />);
  expect(await screen.findByRole('heading', { name: /Pick a figure/ })).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: /^Use it ?: Only Makueni/ }));
  expect(screen.getByLabelText('Words')).toHaveValue(FIGURES[2].words);
  expect(screen.getByLabelText('Link')).toHaveValue('auditgava.com/audits');
  expect(screen.getByLabelText('Report 1, address')).toHaveValue(FIGURES[2].source.url);
  expect(screen.queryByLabelText('Report 2, address')).toBeNull();
  // The report page is there to check at once.
  expect(screen.getByRole('heading', { name: /Check the figure/ })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Open page 685/ })).toBeInTheDocument();
  expect(room.calls).toEqual([]);
});

test('Write a post starts from the figure in its address, and is approved without typing', async () => {
  address = new URLSearchParams({ figure: 'debt-payments:2025/26' }).toString();
  show(<NewPost />);
  await waitFor(() => expect(screen.getByLabelText('Words')).toHaveValue(FIGURES[1].words));
  expect(within(screen.getByRole('list', { name: 'Figures' })).getAllByRole('listitem')[0]).toHaveTextContent(/^72 of every 100 shillings.*Picked$/);
  expect(screen.getByRole('checkbox', { name: /^Facebook/ })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: /^Instagram/ })).not.toBeChecked();
  fireEvent.click(await tick()); fireEvent.click(button('Approve'));
  await waitFor(() => expect(push).toHaveBeenCalledWith('/admin/posts'));
  expect(did()).toEqual(['POST new', 'POST validate', 'POST approve']);
  expect(room.calls[0].body).toMatchObject({ for_check: true, document: { master: { text: FIGURES[1].words, link: 'https://www.auditgava.com/debt' } }, references: [{ url: FIGURES[1].source.url }] });
});

test('a figure that is no longer on the site says so', async () => {
  address = 'figure=gone';
  show(<NewPost />);
  expect(await screen.findByRole('button', { name: /Try again/ })).toBeInTheDocument();
  expect(screen.queryByLabelText('Words')).toBeNull();
});

test('when the figures can’t be read, a post still opens once, and the page says what it can’t show', async () => {
  const plain = room.answer.bind(room);
  let asked = 0;
  room.answer = async request => { if (!request.url.includes('/post-figures')) return plain(request); asked += 1; return null; };
  const page = show(<SocialEditorPage postId={nairobi} />);
  expect(await screen.findByText('We can’t look up the figure right now, so check it in the report.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Open the report/ })).toBeInTheDocument();
  const before = asked;
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 150)); });
  expect(asked).toBe(before);
  expect(screen.getByLabelText('Words')).toHaveValue(WAITING_POSTS[0].document.master.text);
  page.unmount(); show(<NewPost />);
  expect(await screen.findByRole('button', { name: /Try again/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Start from a blank page instead' })).toBeInTheDocument();
});

test.each([[false, 'Waits until posting is on'], [true, 'Goes out right away'], [null, 'Goes out right away if posting is on']] as const)('“When I approve it” says what would really happen (posting on: %s)', async (on, words) => {
  room.postingOn = !!on;
  if (on === null) { const plain = room.answer.bind(room); room.answer = async request => request.url.endsWith('/system/status') ? null : plain(request); }
  show(<SocialEditorPage postId={nairobi} />); await tick();
  expect(await screen.findByRole('radio', { name: `When I approve it ${words}` })).toBeChecked();
});

test('the kind of post is in plain words, and any other kind can still be typed', async () => {
  show(<NewPost />);
  fireEvent.click(await screen.findByRole('button', { name: 'Start from a blank page instead' }));
  const kind = screen.getByLabelText('Kind of post');
  expect(kind).toHaveValue('General post');
  fireEvent.change(kind, { target: { value: 'Correction' } });
  expect(kind).toHaveValue('Correction');
  fireEvent.change(screen.getByLabelText('Words'), { target: { value: 'Typed by hand.' } });
  fireEvent.click(button('Save for later'));
  await waitFor(() => expect(room.calls[0]?.body).toMatchObject({ content_type: 'correction' }));
});

test('a blank page is still there, and saves what is typed', async () => {
  show(<NewPost />);
  fireEvent.click(await screen.findByRole('button', { name: 'Start from a blank page instead' }));
  expect(screen.queryByRole('heading', { name: /Pick a figure/ })).toBeNull();
  fireEvent.change(screen.getByLabelText('Words'), { target: { value: 'Typed by hand.' } });
  fireEvent.click(button('Save for later'));
  await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/admin\/posts\/0000/)));
  expect(room.calls[0].body).toMatchObject({ title: 'Typed by hand.', for_check: true });
});

test('dropping it from its own page asks why, and Posts can bring it back', async () => {
  const page = show(<SocialEditorPage postId={nairobi} />);
  await tick(); fireEvent.click(button('Drop it'));
  expect(room.calls).toEqual([]);
  const box = screen.getByRole('dialog', { name: 'Why drop it?' });
  fireEvent.click(within(box).getByLabelText('The words are wrong'));
  fireEvent.click(within(box).getByRole('button', { name: 'Drop it' }));
  await waitFor(() => expect(push).toHaveBeenCalledWith('/admin/posts'));
  expect(room.calls[0].body.reason).toBe('It doesn’t say anything new. The words are wrong');
  page.unmount(); show(<ToCheck />);
  expect(await screen.findByText('Dropped.')).toBeInTheDocument();
  fireEvent.click(button('Undo'));
  expect(await screen.findByRole('heading', { name: '3 to check' })).toBeInTheDocument();
});

test('another admin saves it while you type: your words stay, and Undo puts them back after looking at theirs', async () => {
  show(<SocialEditorPage postId={nairobi} />);
  await tick();
  Object.assign(room.posts[0], { version: 2, revision_id: '00000000-0000-4000-8000-000000000999' });
  room.posts[0].document.master.text = 'Words from the other admin.';
  fireEvent.change(screen.getByLabelText('Words'), { target: { value: 'My own words.' } });
  fireEvent.click(button('Save for later'));
  fireEvent.click(await screen.findByRole('button', { name: 'See both' }));
  expect(await screen.findByText('Words from the other admin.')).toBeInTheDocument();
  expect(screen.getByLabelText('Words')).toHaveValue('My own words.');
  fireEvent.click(button('Use theirs'));
  await waitFor(() => expect(screen.getByLabelText('Words')).toHaveValue('Words from the other admin.'));
  fireEvent.click(button('Undo'));
  expect(screen.getByLabelText('Words')).toHaveValue('My own words.');
});

test('signed out while saving: the words are kept in this tab and come back with the post, once', async () => {
  refuse['PATCH ' + nairobi] = { status: 403, code: 'ACCESS_DENIED' };
  const page = show(<SocialEditorPage postId={nairobi} />);
  await tick(); fireEvent.change(screen.getByLabelText('Words'), { target: { value: 'Half a thought' } });
  fireEvent.click(button('Save for later'));
  expect(await screen.findByRole('button', { name: /Sign in/ })).toBeInTheDocument();
  page.unmount(); refuse = {};
  const again = show(<SocialEditorPage postId={nairobi} />);
  await tick();
  expect(screen.getByLabelText('Words')).toHaveValue('Half a thought');
  expect(screen.getByText('Your words are back. Nothing was lost.')).toBeInTheDocument();
  again.unmount(); show(<SocialEditorPage postId={nairobi} />);
  await tick();
  expect(screen.getByLabelText('Words')).toHaveValue(WAITING_POSTS[0].document.master.text);
});

test('leaving the page in the middle of a save keeps nothing behind', async () => {
  let finish!: () => void;
  const plain = room.answer.bind(room);
  room.answer = async request => { if (request.method === 'PATCH') await new Promise<void>(resolve => { finish = resolve; }); return plain(request); };
  const page = show(<SocialEditorPage postId={nairobi} />);
  await tick(); fireEvent.change(screen.getByLabelText('Words'), { target: { value: 'Saved as I left' } });
  fireEvent.click(button('Save for later'));
  await waitFor(() => expect(finish).toBeDefined());
  page.unmount();
  await act(async () => { finish(); await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(Object.keys(sessionStorage).filter(key => key.startsWith('auditgava.post-words'))).toEqual([]);
});

test('the words still say the figure only when every one of its numbers is there', () => {
  const figure = readFigure(FIGURES[0]);
  expect(stillSays(FIGURES[0].words, figure)).toBe(true);
  expect(stillSays('Nairobi owes KES 86.9 billion', figure)).toBe(true);
  expect(stillSays('Nairobi owes KES 186.9 billion', figure)).toBe(false);
  expect(stillSays('Nairobi owes KES 86.95 billion', figure)).toBe(false);
});
