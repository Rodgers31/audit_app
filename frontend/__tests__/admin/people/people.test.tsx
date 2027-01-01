import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import People from '@/components/admin/people/People';
import { ME, OTHER, dialogs, listOf, me, person, refused, settle, show } from '@/tests/adminPeople';

const mockGet = jest.fn(), mockPatch = jest.fn(), mockPost = jest.fn(), mockDelete = jest.fn(), mockReplace = jest.fn();
let mockUser: { id: string; roles: unknown }, mockLogin: string, mockParams: URLSearchParams;
jest.mock('next/navigation', () => ({ usePathname: () => '/admin/settings/people', useSearchParams: () => mockParams, useRouter: () => ({ push: jest.fn(), replace: mockReplace }) }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: mockUser, authUser: { id: mockLogin }, isAuthenticated: true, isLoading: false }) }));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: {
  get: (...a: unknown[]) => mockGet(...a), patch: (...a: unknown[]) => mockPatch(...a), post: (...a: unknown[]) => mockPost(...a), delete: (...a: unknown[]) => mockDelete(...a),
} }));

let people: ReturnType<typeof person>[], admins: number;
beforeEach(() => {
  jest.resetAllMocks();
  dialogs();
  mockUser = { id: ME, roles: ['admin'] }; mockLogin = ME; mockParams = new URLSearchParams();
  people = [person(), me()]; admins = 1;
  mockReplace.mockImplementation((to: string) => { mockParams = new URLSearchParams(to.split('?')[1]); });
  mockGet.mockImplementation(async (path: string, { params }: { params?: { q?: string } } = {}) => {
    if (path === '/admin/users/stats') return { data: { admin_users: admins } };
    if (path === '/admin/users') return { data: listOf(...people.filter(one => one.email!.includes(params?.q ?? ''))) };
    const one = people.find(one => path === `/admin/users/${one.id}`);
    if (one) return { data: { ...one, app_metadata: {}, user_metadata: {}, updated_at: null } };
    throw refused(404, 'User or profile not found.');
  });
});

const box = (name: string) => within(screen.getByRole('region', { name }));
async function pickOther() {
  mockParams = new URLSearchParams(`person=${OTHER}`);
  const view = show(<People />);
  await screen.findByRole('region', { name: 'reader@example.invalid' });
  await screen.findByRole('button', { name: 'Delete' });
  return view;
}
const answer = (roles: string[]) => ({ data: { ...person({ roles }), app_metadata: {}, user_metadata: {}, updated_at: null, ok: true, audit_recorded: true } });

test('the words of the drawing, with yourself first', async () => {
  people = [me()];
  show(<People />);
  expect(await screen.findByText('1 account. Anyone can sign up; only admins see these pages.')).toBeVisible();
  expect(box('People').getByText('You')).toBeVisible();
  expect(box('People').getByText('owner@example.invalid. Since 5 March 2026')).toBeVisible();
  expect(box('People').getByText('Admin')).toBeVisible();
  expect(box('Your account').getByText(/^Everything in the admin/)).toBeVisible();
  expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
});

test('the only admin can’t be changed or deleted, and the page says so first', async () => {
  show(<People />);
  expect(await screen.findByText('Everything in the admin. You’re the only admin, so this can’t change')).toBeVisible();
  expect(screen.getByText('You type their email to confirm. You can’t delete the last admin')).toBeVisible();
  for (const name of ['Change', 'Delete']) {
    expect(screen.getByRole('button', { name })).toBeDisabled();
    expect(screen.getByRole('button', { name })).toHaveAccessibleDescription(/only admin|last admin/);
  }
  expect(screen.getByRole('button', { name: 'Send the link' })).toBeEnabled();
});

test.each([['two admins', 2], ['no answer', null]])('your own account stays yours with %s, and “only admin” is never guessed', async (_, count) => {
  if (count === null) { const real = mockGet.getMockImplementation()!; mockGet.mockImplementation((path: string, more: object) => path.endsWith('/stats') ? Promise.reject(new Error('down')) : real(path, more)); } else admins = count;
  show(<People />);
  expect(await screen.findByText('Everything in the admin. Another admin can change yours')).toBeVisible();
  await settle();
  expect(screen.queryByText(/You’re the only admin/)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
});

test('picking a person shows theirs', async () => {
  const view = show(<People />);
  fireEvent.click(await screen.findByRole('button', { name: 'reader@example.invalid' }));
  expect(mockReplace).toHaveBeenCalledWith(`/admin/settings/people?person=${OTHER}`, { scroll: false });
  view.again();
  expect(box('reader@example.invalid').getByText('Use the site. They can’t open the admin')).toBeVisible();
});

test('a link to one person works when they aren’t on the page of the list', async () => {
  const real = mockGet.getMockImplementation()!;
  mockGet.mockImplementation(async (path: string, more: object) => path === '/admin/users' ? { data: listOf(me()) } : real(path, more));
  mockParams = new URLSearchParams(`person=${OTHER}`);
  show(<People />);
  expect(await screen.findByRole('region', { name: 'reader@example.invalid' })).toBeVisible();
});

test('making someone an admin asks first', async () => {
  await pickOther();
  mockPatch.mockResolvedValue(answer(['citizen', 'admin']));
  fireEvent.click(screen.getByRole('button', { name: 'Change' }));
  expect(mockPatch).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Make them an admin?' })).getByRole('button', { name: 'Make them an admin' }));
  expect(await screen.findByText('reader@example.invalid is an admin now.')).toBeVisible();
  expect(mockPatch).toHaveBeenCalledWith(`/admin/users/${OTHER}/roles`, { roles: ['citizen', 'admin'] });
});

test('an answer that isn’t a yes is never shown as done', async () => {
  await pickOther();
  mockPatch.mockResolvedValue({ data: { ...answer(['citizen', 'admin']).data, ok: false } });
  fireEvent.click(screen.getByRole('button', { name: 'Change' }));
  fireEvent.click(screen.getByRole('button', { name: 'Make them an admin' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('That didn’t work, and we can’t tell why.');
  expect(screen.queryByText(/is an admin now/)).not.toBeInTheDocument();
});

test('a link is sent once asked, and says when the history missed it', async () => {
  await pickOther();
  mockPost.mockResolvedValue({ data: { ok: true, audit_recorded: false, email: 'reader@example.invalid' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send the link' }));
  expect(mockPost).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send the link' }));
  expect(await screen.findByText('We sent a link to reader@example.invalid. It couldn’t be written to the history.')).toBeVisible();
  expect(mockPost).toHaveBeenCalledTimes(1);
});

test('deleting needs their email typed', async () => {
  await pickOther();
  mockDelete.mockResolvedValue({ data: { ok: true, audit_recorded: true } });
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  const ask = within(screen.getByRole('dialog', { name: 'Delete this account?' }));
  expect(ask.getByRole('button', { name: 'Delete' })).toBeDisabled();
  fireEvent.change(ask.getByLabelText('Type their email to confirm'), { target: { value: 'reader@example.inval' } });
  expect(ask.getByRole('button', { name: 'Delete' })).toBeDisabled();
  fireEvent.change(ask.getByLabelText('Type their email to confirm'), { target: { value: 'Reader@example.invalid' } });
  fireEvent.click(ask.getByRole('button', { name: 'Delete' }));
  expect(await screen.findByText('reader@example.invalid’s account is deleted.')).toBeVisible();
  expect(mockDelete).toHaveBeenCalledWith(`/admin/users/${OTHER}`);
});

describe('Add an admin', () => {
  async function add(email: string) {
    show(<People />);
    await screen.findByText('You');
    fireEvent.click(screen.getByRole('button', { name: 'Add an admin' }));
    expect(screen.getByText(/They need to sign up first/)).toBeVisible();
    fireEvent.change(screen.getByLabelText('Their email'), { target: { value: email } });
    fireEvent.click(screen.getByRole('button', { name: 'Add them' }));
  }
  test('gives an account that exists the role', async () => {
    mockPatch.mockResolvedValue(answer(['citizen', 'admin']));
    await add(' Reader@example.invalid ');
    await waitFor(() => expect(mockPatch).toHaveBeenCalledWith(`/admin/users/${OTHER}/roles`, { roles: ['citizen', 'admin'] }));
    expect(await screen.findByText('Reader@example.invalid is an admin now.')).toBeVisible();
  });
  test.each([
    ['nobody@example.invalid', {}, 'Nobody has signed up with that email. Ask them to sign up first.'],
    ['ader@example.invalid', {}, 'Nobody has signed up with that email. Ask them to sign up first.'],
    ['owner@example.invalid', {}, 'They’re already an admin.'],
    ['reader@example.invalid', { email_confirmed: false }, 'They signed up but haven’t confirmed their email yet. Ask them to open the link we sent.'],
  ])('%s %j', async (email, more, words) => {
    people = [person(more), me()];
    await add(email);
    expect(await screen.findByText(words)).toBeVisible();
    expect(mockPatch).not.toHaveBeenCalled();
  });
});

describe('with more people', () => {
  beforeEach(() => {
    const many = Array.from({ length: 20 }, (_, i) => person({ id: `11111111-1111-4111-8111-${String(i).padStart(12, '0')}`, email: `user${i}@example.invalid` }));
    const real = mockGet.getMockImplementation()!;
    mockGet.mockImplementation(async (path: string, more: { params: { page: number; q?: string } }) => path !== '/admin/users' ? real(path, more)
      : more.params.q ? { data: listOf(many[7]) }
        : { data: { users: more.params.page === 1 ? many : [me()], total: 21, page: more.params.page, page_size: 20, has_more: more.params.page === 1 } });
  });
  test('there are pages', async () => {
    show(<People />);
    expect(await screen.findByText('1 of 2')).toBeVisible();
    expect(screen.getByText(/^21 accounts/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('2 of 2')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });
  test('search starts at the first page, and the address never holds what was typed', async () => {
    show(<People />);
    fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a person by email' }), { target: { value: 'user7' } });
    expect(await screen.findByRole('button', { name: 'user7@example.invalid' })).toBeVisible();
    expect(mockGet).toHaveBeenLastCalledWith('/admin/users', expect.objectContaining({ params: { page: 1, page_size: 20, q: 'user7' } }));
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByText(/^21 accounts/)).toBeVisible();
  });
});

test('a broken answer is not an empty list, and can be asked for again', async () => {
  const real = mockGet.getMockImplementation()!;
  mockGet.mockImplementation(async (path: string, more: object) => path === '/admin/users' ? { data: { ...listOf(), total: 'broken' } } : real(path, more));
  show(<People />);
  expect((await screen.findAllByText(/we don’t know who has an account/, {}, { timeout: 4000 }))[0]).toBeVisible();
  expect(screen.queryByText(/0 accounts/)).not.toBeInTheDocument();
  mockGet.mockImplementation(real);
  fireEvent.click(box('People').getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('You')).toBeVisible();
});

describe('whose eyes', () => {
  test.each(['admin', 'not-admin', { admin: false }, ['admin', NaN], ['admin', true], ['admin', null], ['admin', ''], null, []])('roles %p read nothing', async roles => {
    mockUser = { id: ME, roles };
    show(<People />);
    await settle();
    expect(mockGet).not.toHaveBeenCalled();
  });
  test('a login that isn’t the profile reads nothing', async () => {
    mockUser = { id: OTHER, roles: ['admin'] };
    show(<People />);
    await settle();
    expect(mockGet).not.toHaveBeenCalled();
  });
  test('a role we don’t know beside admin is fine', async () => {
    mockUser = { id: ME, roles: ['citizen', 'admin', 'legacy-auditor'] };
    show(<People />);
    expect(await screen.findByText('You')).toBeVisible();
  });

  const changes = [
    ['another admin signs in', () => { mockUser = { id: OTHER, roles: ['admin'] }; mockLogin = OTHER; people = []; }],
    ['the role is taken away', () => { mockUser = { id: ME, roles: [] }; }],
  ] as const;
  test.each(changes)('everything private is gone when %s', async (_, happens) => {
    const view = show(<People />);
    await screen.findByRole('button', { name: 'reader@example.invalid' });
    happens();
    view.again();
    expect(screen.queryByText(/reader@example.invalid/)).not.toBeInTheDocument();
  });
  test.each(changes)('a late answer does nothing after %s', async (_, happens) => {
    const view = await pickOther();
    let finish!: (value: unknown) => void;
    mockDelete.mockReturnValue(new Promise(done => { finish = done; }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.change(screen.getByLabelText('Type their email to confirm'), { target: { value: 'reader@example.invalid' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(mockDelete).toHaveBeenCalledTimes(1));
    happens();
    view.again();
    const write = jest.spyOn(view.client, 'setQueryData');
    await act(async () => finish({ data: { ok: true, audit_recorded: true } }));
    await settle();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect(screen.queryByText(/is deleted/)).not.toBeInTheDocument();
  });
});
