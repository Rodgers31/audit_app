import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { answer, ASSETS } from '@/browser-fixtures/admin-redesign/posting.cjs';
import { FIGURES } from '@/browser-fixtures/admin-redesign/figures.cjs';
import type { PostFigure } from '@/components/admin/kit/types';
import PicturesPage from '@/app/admin/posts/pictures/PicturesPage';
import PictureChooser from '@/components/admin/posts/PictureChooser';
import { storePicture } from '@/lib/admin/savePicture';
import api from '@/lib/api/axios';

jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: '00000000-0000-4000-8000-000000000001' } }) }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: true }) }));
jest.mock('next/navigation', () => ({ usePathname: () => '/admin/posts/pictures' }));
jest.mock('@/lib/admin/savePicture', () => ({ ...jest.requireActual('@/lib/admin/savePicture'), storePicture: jest.fn() }));

const get = jest.mocked(api.get), post = jest.mocked(api.post), store = jest.mocked(storePicture);
let state: Record<string, unknown>;
const serve = () => get.mockImplementation((async (path: string, config?: { params?: Record<string, string> }) => {
  if (path === '/admin/waiting') throw new Error('not here');
  const url = new URL(`http://site.test/api/v1${path}`);
  Object.entries(config?.params ?? {}).forEach(([name, value]) => url.searchParams.set(name, String(value)));
  const found = answer(url, state);
  if (!found || found[0] !== 200) throw new Error('unanswered');
  return { data: found[1] };
}) as never);
const show = (what: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{what}</QueryClientProvider>);

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function open() { this.open = true; };
  HTMLDialogElement.prototype.close = function shut() { this.open = false; };
  URL.createObjectURL = () => 'blob:here'; URL.revokeObjectURL = () => undefined;
});
beforeEach(() => { jest.clearAllMocks(); state = {}; serve(); });

describe('Pictures', () => {
  it('fills each style from a figure of its own, and starts a post from it', async () => {
    show(<PicturesPage />);
    const use = await screen.findAllByRole('link', { name: /^Use it/ });
    expect(use.map(link => link.getAttribute('href'))).toEqual(
      ['big', 'note', 'receipt', 'stamp', 'bar'].map(style => `/admin/posts/new?figure=${encodeURIComponent(FIGURES.find(figure => figure.picture.style === style)!.key)}&style=${style}`));
  });

  it('says so when no figure fits a style, and gives it no button', async () => {
    get.mockImplementation(async path => path === '/admin/post-figures' ? { data: { figures: [FIGURES[0]], page: 1, pages: 1 } } : Promise.reject(new Error('x')));
    show(<PicturesPage />);
    expect(await screen.findAllByText('No figure on the site fits this one right now.')).toHaveLength(4);
    expect(screen.getAllByRole('link', { name: /^Use it/ })).toHaveLength(1);
  });

  it('says why nothing can be added while the store is off', async () => {
    show(<PicturesPage />);
    expect(await screen.findByText('Pictures can’t be saved yet. The picture store is off.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Choose a file' })).toBeDisabled();
    expect(await screen.findByText(/You haven’t added any yet/)).toBeVisible();
  });

  it('asks for a description before it saves', async () => {
    state = { store: true };
    store.mockResolvedValue(ASSETS[0] as never);
    show(<PicturesPage />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Choose a file' })).toBeEnabled());
    const input = screen.getByLabelText('Choose a file', { selector: 'input' });
    fireEvent.change(input, { target: { files: [new File(['x'], 'plan.gif', { type: 'image/gif' })] } });
    expect(screen.getByRole('alert')).toHaveTextContent('Use a JPEG or PNG picture, or an MP4 video.');
    const file = new File(['x'], 'market.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [file] } });
    expect(screen.getByRole('button', { name: 'Save it' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Describe it, for people who can’t see it'), { target: { value: ' A market with no roof. ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save it' }));
    expect(await screen.findByText(/Saved. It is in “Yours”/)).toBeVisible();
    expect(store.mock.calls[0][0]).toMatchObject({ file, words: 'A market with no roof.' });
  });

  it('lists yours with the posts that use them, and what a failed upload left behind', async () => {
    state = { store: true, own: true };
    show(<PicturesPage />);
    expect(await screen.findByRole('link', { name: 'Narok’s unfinished market' })).toHaveAttribute('href', '/admin/posts/00000000-0000-4000-8000-000000000011');
    expect(await screen.findByText('1 upload didn’t finish.')).toBeVisible();
    expect(screen.getByText(/It still takes 2 MB, until somebody clears it by hand/)).toBeVisible();
    expect(screen.getByText('3 MB of 200 MB used')).toBeVisible();
    expect(screen.getByRole('link', { name: /^Use it\s?: A half-built market in Narok, with no roof\.$/ })).toHaveAttribute('href', `/admin/posts/new?picture=${ASSETS[0].id}`);
    // Only the one no post uses can be put away, and it asks first.
    fireEvent.click(await screen.findByRole('button', { name: 'Put away' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('it still takes its space');
    expect(post).not.toHaveBeenCalled();
    // A lost answer is asked for again with the same key, so it is done once.
    post.mockRejectedValueOnce(new Error('lost reply')).mockResolvedValueOnce({ data: { ...ASSETS[1], state: 'archived', version: 3 } } as never);
    const yes = screen.getByRole('button', { name: 'Put it away' });
    fireEvent.click(yes); await within(screen.getByRole('dialog')).findByRole('alert');
    fireEvent.click(yes); await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const keys = post.mock.calls.map(call => (call[2] as { headers: Record<string, string> }).headers['Idempotency-Key']);
    expect(keys).toEqual([keys[0], keys[0]]);
  });
});

describe('the picture on a post', () => {
  const choose = (figure: unknown, value: React.ComponentProps<typeof PictureChooser>['value'] = null) => {
    const onChange = jest.fn();
    show(<PictureChooser figure={figure as PostFigure} value={value} onChange={onChange} />);
    return onChange;
  };
  it('offers only the styles the figure has the numbers for', async () => {
    const onChange = choose(FIGURES[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Another style' }));
    const all = within(screen.getByRole('dialog')).getAllByRole('button').map(button => button.textContent);
    expect(all.map(words => words!.match(/(Torn note|Big number|Receipt|Bar|Stamp|Keep this one)$/)?.[1])).toEqual(['Torn note', 'Big number', 'Receipt', 'Bar', 'Keep this one']);
    fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button')[3]);
    expect(onChange).toHaveBeenCalledWith({ style: 'bar' });
  });
  it('says so when there is only one', () => {
    choose(FIGURES[3]);
    // A stamp is a verdict, but its two numbers can still be a list or a share.
    expect(screen.getByRole('button', { name: 'Another style' })).toBeEnabled();
    const one = { ...FIGURES[2], picture: { ...FIGURES[2].picture, parts: [] } };
    choose(one);
    expect(screen.getByText('This figure only fits the receipt.')).toBeVisible();
  });
  it('takes one of your own, and the way back to the figure’s', async () => {
    state = { store: true, own: true };
    const onChange = choose(FIGURES[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Use my own' }));
    fireEvent.click(await screen.findByRole('button', { name: /A half-built market/ }));
    expect(onChange).toHaveBeenCalledWith({ assetId: ASSETS[0].id, asset: ASSETS[0] });
    const back = choose(FIGURES[0], { assetId: ASSETS[0].id });
    fireEvent.click(screen.getByRole('button', { name: 'Use the figure’s picture' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Big number$/ }));
    expect(back).toHaveBeenCalledWith({ style: 'big' });
  });
});
