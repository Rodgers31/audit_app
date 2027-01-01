import { fireEvent, screen, within } from '@testing-library/react';
import Newsletter from '@/app/admin/readers/newsletter/page';
import { ME, dialogs, settle, show } from '@/tests/adminPeople';

const mockGet = jest.fn(), mockPatch = jest.fn(), mockPost = jest.fn(), mockDelete = jest.fn(), mockReplace = jest.fn();
let mockUser: { id: string; roles: unknown }, mockLogin: string, mockParams: URLSearchParams;
jest.mock('next/navigation', () => ({ usePathname: () => '/admin/settings/people', useSearchParams: () => mockParams, useRouter: () => ({ push: jest.fn(), replace: mockReplace }) }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: mockUser, authUser: { id: mockLogin }, isAuthenticated: true, isLoading: false }) }));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: {
  get: (...a: unknown[]) => mockGet(...a), patch: (...a: unknown[]) => mockPatch(...a), post: (...a: unknown[]) => mockPost(...a), delete: (...a: unknown[]) => mockDelete(...a),
} }));
jest.mock('@/lib/admin/waiting', () => ({ useWaiting: () => ({ data: undefined }) }));

const signUp = (id: number, state: string, more: object = {}) => ({ id, state, hidden_address: `${'amj'[id - 1]}••••@example.invalid`, signed_up_at: '2026-10-03T09:00:00Z', ...more });
let answer: unknown;
beforeEach(() => {
  jest.resetAllMocks();
  dialogs();
  mockUser = { id: ME, roles: ['admin'] }; mockLogin = ME; mockParams = new URLSearchParams();
  answer = { sign_ups_open: false, total: 3, newest: [signUp(1, 'not_confirmed'), signUp(2, 'confirmed'), signUp(3, 'left')] };
  mockGet.mockImplementation(async () => { if (answer instanceof Error) throw answer; return { data: answer }; });
});

test('who signed up, hidden, and that the box is off', async () => {
  show(<Newsletter />);
  expect(await screen.findByText('3 people signed up before the sign-up box came off.')).toBeVisible();
  const rows = within(screen.getByRole('list', { name: 'Sign-ups' })).getAllByRole('listitem').map(one => one.textContent);
  expect(rows).toEqual(['Show the address a••••@example.invalidSigned up 3 October 2026Not confirmed',
    'Show the address m••••@example.invalidSigned up 3 October 2026Confirmed', 'Show the address j••••@example.invalidLeft the listLeft']);
  expect(screen.getByText('Addresses stay hidden until you open one.')).toBeVisible();
  expect(screen.getByRole('region', { name: 'The sign-up box is off' })).toHaveTextContent('Nobody new can sign up, so we don’t collect emails we don’t use.');
  // Not known: the old sign-up could send a welcome.
  expect(screen.queryByText(/Nothing has ever been sent/)).not.toBeInTheDocument();
});

test('opening one shows that one', async () => {
  mockPost.mockResolvedValue({ data: { id: 1, address: 'amina@example.invalid' } });
  show(<Newsletter />);
  fireEvent.click(await screen.findByRole('button', { name: /a••••@example.invalid/ }));
  expect(await screen.findByText('amina@example.invalid')).toBeVisible();
  expect(mockPost.mock.calls).toEqual([['/admin/newsletter/1/open']]);
  expect(screen.getByRole('button', { name: /m••••@example.invalid/ })).toBeVisible();
});

test('one that can’t be opened stays hidden and says so', async () => {
  mockPost.mockRejectedValue(new Error('down'));
  show(<Newsletter />);
  fireEvent.click(await screen.findByRole('button', { name: /a••••@example.invalid/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('It couldn’t be opened. Try again.');
  expect(screen.getByRole('button', { name: /a••••@example.invalid/ })).toBeEnabled();
});

test.each([['a failure', () => new Error('down')], ['a wrong answer', () => ({ sign_ups_open: false, total: null, newest: [] })]])('%s is not zero sign-ups, and doesn’t say the box is off', async (_, given) => {
  answer = given();
  show(<Newsletter />);
  expect(await screen.findByText(/we don’t know who signed up/, {}, { timeout: 4000 })).toBeVisible();
  expect(screen.queryByText(/signed up before|No one signed up|sign-up box is off/)).not.toBeInTheDocument();
});

test('an address one admin opened is gone without the role', async () => {
  mockPost.mockResolvedValue({ data: { id: 1, address: 'amina@example.invalid' } });
  const view = show(<Newsletter />);
  fireEvent.click(await screen.findByRole('button', { name: /a••••@example.invalid/ }));
  await screen.findByText('amina@example.invalid');
  mockUser = { id: ME, roles: [] };
  view.again();
  await settle();
  expect(screen.queryByText('amina@example.invalid')).not.toBeInTheDocument();
});
