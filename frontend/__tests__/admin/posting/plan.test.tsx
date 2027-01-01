import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import PostedPage from '@/app/admin/posts/posted/PostedPage';
import ScheduledPage from '@/app/admin/posts/scheduled/ScheduledPage';
import api from '@/lib/api/axios';
import { decodeMonth, decodePosted } from '@/lib/api/postPlan';
import { SocialApiError } from '@/lib/api/social';

const fixtures = jest.requireActual('../../../browser-fixtures/admin-redesign/posting.cjs');
let state: Record<string, unknown> = {}, count: number | null = 3, asked = '';
const mockRun = jest.fn();
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: true }) }));
jest.mock('@/lib/admin/waiting', () => ({ useWaiting: () => ({ data: { posts_to_check: count === null ? null : { count } } }) }));
jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(asked) }));
jest.mock('@/lib/hooks/useSocial', () => ({ ...jest.requireActual('@/lib/hooks/useSocial'), useSocialMutation: () => ({ run: mockRun, isPending: false }) }));

const show = (page: React.ReactElement) => render(<QueryClientProvider client={new QueryClient()}>{page}</QueryClientProvider>);
beforeEach(() => {
  state = {}; count = 3; asked = 'month=2027-01'; mockRun.mockReset();
  HTMLDialogElement.prototype.showModal = function () { this.open = true; }; HTMLDialogElement.prototype.close = function () { this.open = false; };
  jest.useFakeTimers({ now: new Date('2027-01-01T14:00:00Z'), doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'nextTick', 'setImmediate', 'performance'] });
  (api.get as jest.Mock).mockImplementation(async (path: string) => ({ data: fixtures.answer(new URL(`http://x/api/v1${path}`), state)[1] }));
});
afterEach(() => jest.useRealTimers());

describe('Scheduled', () => {
  test('a post is on the day it has in Kenya, at Kenya’s time', async () => {
    state = { planned: 1, on: 1 };
    show(<ScheduledPage />);
    const post = await screen.findByRole('button', { name: /Nairobi’s unpaid bills/ });
    expect(post.closest('td')).toHaveTextContent(/^126:00 pm/);
    expect(screen.queryByText(/Posting is off/)).toBeNull();
  });
  test('a post on the calendar without a time is refused', () => {
    const post = { ...fixtures.answer(new URL('http://x/api/v1/admin/social/studio/month?month=2027-01'), { planned: 1 })[1] };
    expect(() => decodeMonth({ ...post, posts: [{ ...post.posts[0], at: null }] })).toThrow();
  });
  test('posts that wait say so, and what has no day is listed apart', async () => {
    state = { planned: 1, waits: 1, late: 1 };
    show(<ScheduledPage />);
    expect(await screen.findByText(/6 approved posts wait until you turn it on/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Roads that were never built/ })).toHaveTextContent('Its time passed: 29 December, 6:00 pm');
  });
  test('moving a post sends Kenya’s clock, whatever the reader’s is', async () => {
    state = { planned: 1, waits: 1 };
    mockRun.mockResolvedValue({ at: '2027-01-20T16:30:00Z' });
    show(<ScheduledPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Nairobi’s unpaid bills/ }));
    const save = screen.getByRole('button', { name: 'Change the time' });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '2026-12-01' } });
    expect(save).toBeDisabled(); expect(screen.getByText(/That time has passed/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '2027-01-20' } });
    fireEvent.change(screen.getByLabelText('Time in Kenya'), { target: { value: '19:30' } });
    fireEvent.click(save);
    expect(await screen.findByText('Moved. It goes out Wednesday 20 January at 7:30 pm in Kenya, once posting is on.')).toBeInTheDocument();
    expect(mockRun).toHaveBeenCalledWith(expect.stringMatching(/^\/posting\/posts\/.+33\/move$/), { expected_version: 3, local_time: '2027-01-20T19:30:00' }, expect.anything());
  });
  test('taking a post back asks first, and tells the truth when a place already had it', async () => {
    state = { planned: 1, on: 1 };
    mockRun.mockResolvedValue({ already: 1 });
    show(<ScheduledPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Nairobi’s unpaid bills/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Take it back' }));
    expect(mockRun).not.toHaveBeenCalled(); expect(screen.getByText('Take it back?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Take it back' }));
    expect(await screen.findByText(/one place already had it, so it may still show up there/)).toBeInTheDocument();
    expect(mockRun.mock.calls[0][0]).toMatch(/\/posts\/.+\/cancel$/);
  });
  test('a change somebody else made first is not guessed at', async () => {
    state = { planned: 1, on: 1 };
    mockRun.mockRejectedValue(new SocialApiError('VERSION_CONFLICT', 'raw words from the server'));
    show(<ScheduledPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Nairobi’s unpaid bills/ }));
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '2027-01-20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change the time' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Somebody changed this post while this was open.');
    expect(screen.queryByText(/raw words/)).toBeNull();
  });
  test('the reports say how often, and no date', async () => {
    show(<ScheduledPage />);
    const box = (await screen.findByText('Prices for December')).closest('ul')!;
    expect(within(box).getAllByRole('listitem').map(item => item.textContent)).toEqual(['Prices for DecemberCentral Bank. Comes out every month',
      'Debt bulletin after SeptemberNational Treasury. Comes out every month', 'Next county reportController of Budget. Every three months']);
  });
  test('the server not answering is not an empty month', async () => {
    (api.get as jest.Mock).mockRejectedValue(new Error('x'));
    show(<ScheduledPage />);
    expect(await screen.findByText(/we don’t know what is scheduled/)).toBeInTheDocument();
  });
});

describe('Posted', () => {
  test('a number we can’t read is never 0', async () => {
    state = { posted: 'real', on: 1 };
    const { container } = show(<PostedPage />);
    expect(await screen.findAllByText('We can’t tell yet how many liked it or came over.')).toHaveLength(2);
    expect(screen.getByText('We can’t tell yet how many saw it, liked it or shared it.')).toBeInTheDocument();
    expect(Array.from(container.querySelectorAll('.count b')).map(b => b.textContent)).toEqual(['4,210', '1,940']);
    expect(screen.getByText(/Nothing counts who comes from a post/)).toBeInTheDocument();
  });
  test('a 0 that was read is shown as 0', async () => {
    const answer = fixtures.answer(new URL('http://x/api/v1/admin/social/studio/posted?page=1'), { posted: 'drawn' })[1];
    answer.posts[0].places[1].shared = 0;
    (api.get as jest.Mock).mockResolvedValue({ data: answer });
    const { container } = show(<PostedPage />);
    await screen.findByText('Brought the most readers');
    expect(Array.from(container.querySelectorAll('.count b')).map(b => b.textContent)).toContain('0');
  });
  test('Instagram never shows who came over, even if a number arrives', async () => {
    const answer = fixtures.answer(new URL('http://x/api/v1/admin/social/studio/posted?page=1'), { posted: 'drawn' })[1];
    answer.posts[0].places = [{ ...answer.posts[0].places[1], came_over: 9 }]; answer.posts.length = 1;
    (api.get as jest.Mock).mockResolvedValue({ data: answer });
    show(<PostedPage />);
    expect(await screen.findByText('shared it', { exact: false })).toBeInTheDocument();
    expect(screen.queryByText(/came over/)).toBeNull();
  });
  test('trying again asks first, because it goes out for real', async () => {
    state = { posted: 'drawn', on: 1 };
    mockRun.mockResolvedValue(true);
    show(<PostedPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Try again/ }));
    expect(mockRun).not.toHaveBeenCalled();
    expect(screen.getByText('“1 of 47 counties is clean” goes out to Instagram right away.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(mockRun).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Trying Instagram again.')).toBeInTheDocument();
  });
  test.each([[3, 'See the 3 to check', '/admin/posts'], [0, 'Write a post', '/admin/posts/new'], [null, 'See what to check', '/admin/posts']])('nothing posted, and %s to check', async (waiting, words, href) => {
    count = waiting;
    show(<PostedPage />);
    expect(await screen.findByText('Nothing has been posted yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: words })).toHaveAttribute('href', href);
    expect(screen.getByRole('link', { name: 'Turn posting on' })).toHaveAttribute('href', '/admin/settings');
  });
  test('an answer in another shape is refused', () => {
    const answer = fixtures.answer(new URL('http://x/api/v1/admin/social/studio/posted?page=1'), { posted: 'drawn' })[1];
    answer.posts[0].places[0].saw = '4210';
    expect(() => decodePosted(answer)).toThrow();
  });
});
