import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import FIGURES from '@/browser-fixtures/admin-redesign/post-figures.json';
import ToCheck from '@/components/admin/posts/ToCheck';
import { dayOf, readToCheck } from '@/components/admin/posts/posts';
import api from '@/lib/api/axios';
import { post } from '../../../tests/socialFixtures';

jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() } }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: true }) }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: '00000000-0000-4000-8000-000000000001' } }) }));
const get = api.get as jest.Mock, send = api.post as jest.Mock;
const COB = 'https://cob.go.ke/report';
const card = (more: object) => ({
  id: post().id, title: 'Nairobi’s unpaid bills', version: 3, revision_id: post().revision_id, created_at: '2026-11-01T09:00:00Z', own_picture: null,
  platforms: ['facebook'], words: FIGURES[0].words, link: null, sources: [{ url: COB, publisher: 'Controller of Budget' }], figure: FIGURES[0], needs_a_figure: false, ...more,
});
const report = card({
  id: '00000000-0000-4000-8000-000000000012', title: 'A tax report is out', words: 'Kenya’s yearly tax result for 2025/26 is on the Revenue Authority’s site.',
  sources: [{ url: 'https://www.kra.go.ke/a', publisher: 'Revenue Authority' }], figure: null, needs_a_figure: true,
});
const answer = (more: object = {}) => ({ posting_on: false, posts: [card({}), report], total: 2, page: 1, pages: 1, old_drafts: 5, ideas: FIGURES.slice(1, 5), ...more });
function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  return render(<QueryClientProvider client={client}><ToCheck /></QueryClientProvider>);
}
// jsdom has no dialogs of its own.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
beforeEach(() => { jest.clearAllMocks(); sessionStorage.clear(); get.mockResolvedValue({ data: answer() }); });

test('what waits, with the figure and its source, or why it needs one', async () => {
  show();
  const nairobi = (await screen.findByRole('heading', { name: 'Nairobi’s unpaid bills' })).closest('li')!;
  expect(screen.getByRole('heading', { name: '2 to check' })).toBeInTheDocument();
  expect(nairobi).toHaveTextContent('Nairobi County owes KES 86.9 billion in unpaid bills.');
  expect(nairobi).toHaveTextContent('FacebookWritten 1 November');
  expect(within(nairobi).getByRole('img')).toHaveAccessibleName(/Nairobi County owes KES 86.9 billion/);
  expect(within(nairobi).getByRole('link', { name: /Controller of Budget, p. 52/ })).toHaveAttribute('href', expect.stringMatching(/^https:\/\/cob\.go\.ke\/.*#page=52$/));
  expect(within(nairobi).getByRole('link', { name: 'Check it' })).toHaveAttribute('href', `/admin/posts/${post().id}`);
  const tax = screen.getByRole('heading', { name: 'A tax report is out' }).closest('li')!;
  expect(tax).toHaveTextContent('Needs a figure');
  expect(tax).toHaveTextContent('It says a report is out, not what it found.');
  expect(tax).toHaveTextContent('No picture');
  expect(within(tax).getByRole('link', { name: 'Add a figure' })).toBeInTheDocument();
  expect(within(tax).queryByRole('link', { name: 'Check it' })).toBeNull();
  expect(screen.getByRole('link', { name: 'See 5 old drafts' })).toHaveAttribute('href', '/admin/posts?view=old');
  expect(get).toHaveBeenCalledTimes(1);
});

test('each idea starts a post from its own figure', async () => {
  show();
  const links = await screen.findAllByRole('link', { name: /^Make a post/ });
  expect(links.map(link => link.getAttribute('href'))).toEqual(FIGURES.slice(1, 5).map(figure => `/admin/posts/new?figure=${encodeURIComponent(figure.key)}`));
});

test('posting off says so and points at the switch; posting on says nothing', async () => {
  const first = show();
  expect(await screen.findByText('Posting is off.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Turn posting on' })).toHaveAttribute('href', '/admin/settings');
  first.unmount();
  get.mockResolvedValue({ data: answer({ posting_on: true }) });
  show();
  await screen.findByRole('heading', { name: '2 to check' });
  expect(screen.queryByText('Posting is off.')).toBeNull();
});

test('a post is dropped with its reason, and Undo brings it back', async () => {
  const gone = post({ version: 4, editorial_state: 'rejected' });
  send.mockResolvedValueOnce({ data: gone }).mockResolvedValueOnce({ data: post({ version: 5, editorial_state: 'pending_review' }) });
  show();
  fireEvent.click((await screen.findAllByRole('button', { name: 'Drop it' }))[0]);
  const box = screen.getByRole('dialog', { name: 'Why drop it?' });
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(within(box).getByLabelText('The figure is wrong'));
  fireEvent.click(within(box).getByRole('button', { name: 'Drop it' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull());
  expect(send.mock.calls.map(([path, body]) => [path, body])).toEqual([
    [`/admin/social/posts/${gone.id}/reject`, { expected_version: 3, reason: 'It doesn’t say anything new. The figure is wrong' }],
    [`/admin/social/posts/${gone.id}/submit`, { expected_version: 4 }],
  ]);
});

test('a drop needs a reason, and one that failed says so and keeps the post', async () => {
  send.mockRejectedValue({ isAxiosError: true });
  show();
  fireEvent.click((await screen.findAllByRole('button', { name: 'Drop it' }))[0]);
  const box = screen.getByRole('dialog');
  fireEvent.click(within(box).getByLabelText('It doesn’t say anything new'));
  expect(within(box).getByRole('button', { name: 'Drop it' })).toBeDisabled();
  fireEvent.click(within(box).getByLabelText('The words are wrong'));
  fireEvent.click(within(box).getByRole('button', { name: 'Drop it' }));
  expect(await within(box).findByRole('alert')).toHaveTextContent(/we don’t know/);
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
});

test('nothing waiting, and a server that doesn’t answer, are not the same', async () => {
  get.mockResolvedValue({ data: answer({ posts: [], total: 0, old_drafts: 0 }) });
  const first = show();
  expect(await screen.findByText('No posts are waiting.')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /old draft/ })).toBeNull();
  first.unmount();
  get.mockRejectedValue(new Error('no'));
  show();
  expect(await screen.findByText(/so we don’t know what waits for you/, {}, { timeout: 4000 })).toBeInTheDocument();
  expect(screen.queryByText('No posts are waiting.')).toBeNull();
});

test.each([['posts', null], ['total', -1], ['posting_on', undefined], ['old_drafts', '5'], ['ideas', [{ key: 'half a figure' }]]])('an answer with a wrong %s is refused', (field, value) => {
  expect(() => readToCheck(answer({ [field]: value }))).toThrow();
});

test('the year is shown only when the day could be either year’s', () => {
  const now = Date.parse('2027-01-01T12:00:00Z');
  expect(dayOf('2026-11-01T12:00:00Z', now)).toBe('1 November');
  expect(dayOf('2025-11-01T12:00:00Z', now)).toBe('1 November 2025');
});
