import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import Privacy from '@/components/admin/people/Privacy';
import { ME, OTHER, dialogs, refused, settle, show } from '@/tests/adminPeople';

const mockGet = jest.fn(), mockPatch = jest.fn(), mockPost = jest.fn(), mockDelete = jest.fn(), mockReplace = jest.fn();
let mockUser: { id: string; roles: unknown }, mockLogin: string, mockParams: URLSearchParams;
jest.mock('next/navigation', () => ({ usePathname: () => '/admin/settings/people', useSearchParams: () => mockParams, useRouter: () => ({ push: jest.fn(), replace: mockReplace }) }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: mockUser, authUser: { id: mockLogin }, isAuthenticated: true, isLoading: false }) }));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: {
  get: (...a: unknown[]) => mockGet(...a), patch: (...a: unknown[]) => mockPatch(...a), post: (...a: unknown[]) => mockPost(...a), delete: (...a: unknown[]) => mockDelete(...a),
} }));

const ID = '33333333-3333-4333-8333-333333333333';
const request = (more: object = {}) => ({
  id: ID, kind: 'delete', covers: ['account', 'sign_up'], state: 'needs_second', asked_on: '2026-12-20', added_at: '2026-12-21T09:00:00Z',
  added_by_you: false, finished_at: null, hidden_address: 'r••••@example.invalid', ...more,
});
const facebook = (total: number) => ({ requests: total ? [{ id: 'one', kind: 'data_deletion', state: 'pending_retention_review', resolution: 'indexed', affected_count: 1 }] : [],
  total, page: 1, page_size: 20, has_more: false, workflow_enabled: false, execution_enabled: false, policies: {} });

let requests: object[], messages: boolean, admins: number, fromFacebook: () => Promise<unknown>;
beforeEach(() => {
  jest.resetAllMocks();
  dialogs();
  mockUser = { id: ME, roles: ['admin'] }; mockLogin = ME; mockParams = new URLSearchParams();
  requests = []; messages = true; admins = 2; fromFacebook = async () => facebook(0);
  mockGet.mockImplementation(async (path: string) => {
    if (path === '/admin/users/stats') return { data: { admin_users: admins } };
    if (path === '/admin/users/requests') return { data: { requests, messages } };
    if (path === `/admin/users/requests/${ID}`) return { data: { ...requests[0], address: 'reader@example.invalid' } };
    if (path.startsWith('/admin/social/privacy/requests')) return { data: await fromFacebook() };
    throw refused(404, 'no');
  });
  mockPost.mockResolvedValue({ data: { ok: true } });
});
async function open() {
  show(<Privacy />);
  fireEvent.click(await screen.findByRole('button', { name: /^Open the request/ }));
  await screen.findByText('reader@example.invalid');
  return within(screen.getByRole('dialog'));
}

test('the words of the drawing when no one has asked', async () => {
  admins = 1;
  show(<Privacy />);
  expect(await screen.findByRole('heading', { name: 'No one has asked' })).toBeVisible();
  expect(screen.getByText('When someone asks to see or delete their data, it shows up here.')).toBeVisible();
  expect(screen.getByText('You’re the only admin, so a request to delete can’t be finished.')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Add an admin' })).toHaveAttribute('href', '/admin/settings/people');
  expect(screen.getAllByRole('button', { name: 'Add a request that came by email' })).toHaveLength(1);
  expect(within(screen.getByRole('region', { name: 'What happens to a request' })).getAllByRole('listitem').map(one => one.textContent)).toEqual([
    'Someone asksTo see what we hold about them, or to be deleted', 'You pick what it coversTheir account, their sign-up, messages they sent',
    'A second admin agreesSo no one person can delete someone’s data', 'It’s done and recordedThe record keeps the date, not their details']);
});

test('the notice is only for a count that says one', async () => {
  const real = mockGet.getMockImplementation()!;
  mockGet.mockImplementation((path: string) => path.endsWith('/stats') ? Promise.reject(new Error('down')) : real(path));
  show(<Privacy />);
  await screen.findByRole('heading', { name: 'No one has asked' });
  await settle();
  expect(screen.queryByText(/only admin/)).not.toBeInTheDocument();
});

test.each(['ours', 'Facebook’s'])('“No one has asked” is never said when %s can’t be read', async which => {
  const real = mockGet.getMockImplementation()!;
  if (which === 'ours') mockGet.mockImplementation((path: string) => path === '/admin/users/requests' ? Promise.reject(new Error('down')) : real(path));
  else fromFacebook = async () => { throw new Error('down'); };
  show(<Privacy />);
  expect(await screen.findByText(which === 'ours' ? /we don’t know who has asked/ : /We can’t tell right now whether anyone asked through Facebook/, {}, { timeout: 4000 })).toBeVisible();
  expect(screen.queryByText('No one has asked')).not.toBeInTheDocument();
});

test('requests from Facebook keep their own steps', async () => {
  fromFacebook = async () => facebook(1);
  show(<Privacy />);
  expect(await screen.findByRole('region', { name: 'Requests from Facebook' })).toBeVisible();
  expect(await screen.findByText(/Privacy approval is disabled/)).toBeVisible();
  expect(screen.queryByText('No one has asked')).not.toBeInTheDocument();
});

test('the address is in full only on the request itself', async () => {
  requests = [request()];
  show(<Privacy />);
  expect(await screen.findByText('r••••@example.invalid. Asked 20 December 2026')).toBeVisible();
  expect(screen.queryByText('reader@example.invalid')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /^Open the request/ }));
  expect(await screen.findByText('reader@example.invalid')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  await settle();
  expect(screen.queryByText('reader@example.invalid')).not.toBeInTheDocument();
});

test('the one who added it can’t agree, and is told why', async () => {
  requests = [request({ added_by_you: true })];
  const box = await open();
  expect(box.getByText('You added this request, so another admin has to agree. Nothing is deleted until then.')).toBeVisible();
  expect(box.queryByRole('button', { name: /Agree/ })).not.toBeInTheDocument();
});

test('a second admin agrees', async () => {
  requests = [request()];
  const box = await open();
  expect(box.getByText('If you agree, this is deleted right away. It can’t be undone.')).toBeVisible();
  fireEvent.click(box.getByRole('button', { name: 'Agree and delete' }));
  expect(await screen.findByText('Done. Their data is deleted.')).toBeVisible();
  expect(mockPost).toHaveBeenCalledWith(`/admin/users/requests/${ID}/agree`, {});
});

test('a deletion that failed is never shown as done', async () => {
  requests = [request()];
  const box = await open();
  mockPost.mockRejectedValue(refused(503, 'User service is unavailable.'));
  fireEvent.click(box.getByRole('button', { name: 'Agree and delete' }));
  expect(await screen.findByText('That didn’t work, and we can’t tell how far it got. Look at the request again.')).toBeVisible();
  expect(screen.queryByText(/Their data is deleted/)).not.toBeInTheDocument();
});

test.each([['unfinished', 'delete', ['Finish deleting', 'Close']], ['to_answer', 'see', ['Download what we hold', 'Mark as answered', 'Drop the request', 'Close']],
  ['done', 'delete', ['Close']]])('what can be done when it is %s', async (state, kind, buttons) => {
  requests = [request({ state, kind })];
  const box = await open();
  expect(box.getAllByRole('button').map(one => one.textContent)).toEqual(buttons);
});

describe('adding one', () => {
  async function form() {
    show(<Privacy />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a request that came by email' }));
    fireEvent.change(screen.getByLabelText('Their email'), { target: { value: 'reader@example.invalid' } });
    return within(screen.getByRole('dialog'));
  }
  test('sends what was picked', async () => {
    mockPost.mockResolvedValue({ data: { ...request(), address: 'reader@example.invalid' } });
    const box = await form();
    fireEvent.click(box.getByRole('button', { name: 'See their data' }));
    fireEvent.click(box.getByRole('checkbox', { name: /Their account/ }));
    fireEvent.click(box.getByRole('checkbox', { name: /Messages they sent/ }));
    fireEvent.change(box.getByLabelText('The day they asked'), { target: { value: '2026-12-20' } });
    fireEvent.click(box.getByRole('button', { name: 'Add it' }));
    await waitFor(() => expect(mockPost).toHaveBeenCalledWith('/admin/users/requests', { email: 'reader@example.invalid', kind: 'see', covers: ['sign_up'], asked_on: '2026-12-20' }));
    expect(await screen.findByText('The request is on the list.')).toBeVisible();
  });
  test('covers everything we can hold unless told otherwise, messages too', async () => {
    mockPost.mockResolvedValue({ data: { ...request({ covers: ['messages'] }), address: 'reader@example.invalid' } });
    const box = await form();
    expect(box.getByRole('checkbox', { name: /Messages they sent/ })).toBeChecked();
    fireEvent.click(box.getByRole('button', { name: 'Add it' }));
    await waitFor(() => expect(mockPost).toHaveBeenCalledWith('/admin/users/requests', expect.objectContaining({ covers: ['account', 'sign_up', 'messages'] })));
  });
  test('before the tables are there, messages can’t be picked, and it says why', async () => {
    messages = false;
    mockPost.mockResolvedValue({ data: { ...request(), address: 'reader@example.invalid' } });
    const box = await form();
    expect(box.getByRole('checkbox', { name: /Messages they sent/ })).toBeDisabled();
    expect(box.getByRole('checkbox', { name: /Messages they sent/ })).not.toBeChecked();
    expect(box.getByText('Nobody can send us messages on the site yet')).toBeVisible();
    fireEvent.click(box.getByRole('button', { name: 'Add it' }));
    await waitFor(() => expect(mockPost).toHaveBeenCalledWith('/admin/users/requests', expect.objectContaining({ covers: ['account', 'sign_up'] })));
  });
  test('says when we hold nothing', async () => {
    mockPost.mockRejectedValue(refused(404, 'We hold nothing under that address.'));
    const box = await form();
    fireEvent.click(box.getByRole('button', { name: 'Add it' }));
    expect(await screen.findByText('We hold nothing under that address.')).toBeVisible();
  });
  test('needs something to cover and a day that has been', async () => {
    const box = await form();
    fireEvent.change(box.getByLabelText('The day they asked'), { target: { value: '2999-01-01' } });
    expect(box.getByRole('button', { name: 'Add it' })).toBeDisabled();
  });
});

test('nothing is read or kept for anyone but this admin', async () => {
  requests = [request()];
  const view = show(<Privacy />);
  await screen.findAllByText(/r••••@example.invalid/);
  mockUser = { id: OTHER, roles: [] }; mockLogin = OTHER;
  const before = mockGet.mock.calls.length;
  view.again();
  await settle();
  expect(screen.queryByText(/r••••@example.invalid/)).not.toBeInTheDocument();
  expect(mockGet).toHaveBeenCalledTimes(before);
});
