import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DELETED, NEEDS_A_LOOK } from '@/browser-fixtures/admin-redesign/data';
import NeedsALook from '@/app/admin/data/needs-a-look/page';
import api from '@/lib/api/axios';
import { readNeedsLook } from '@/lib/admin/sources';
import { dialogs, refused } from '@/tests/adminPeople';

/** The buttons on Needs a look, against a small made-up server that remembers. */
jest.mock('next/navigation', () => ({ useParams: () => ({}), useRouter: () => ({ replace: jest.fn() }), usePathname: () => '/admin/data/needs-a-look' }));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: true, isLoading: false }) }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'admin-one' } }) }));
const get = api.get as jest.Mock, post = api.post as jest.Mock;
const LOOK = '/admin/sources/needs-a-look';

let answer: typeof NEEDS_A_LOOK, client: QueryClient;
function open() {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } });
  render(<QueryClientProvider client={client}><NeedsALook /></QueryClientProvider>);
}
/** The first finding is off the list. */
const without = () => { answer = { ...answer, held_back: { ...answer.held_back, total: 1, items: answer.held_back.items.slice(1) } }; };
beforeEach(() => {
  jest.resetAllMocks();
  dialogs();
  answer = NEEDS_A_LOOK;
  get.mockImplementation(async (path: string) => ({ data: path === LOOK ? answer : path === `${LOOK}/deleted` ? DELETED : { total: 0, page: 1, page_size: 25, has_more: false, items: [] } }));
});
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const press = async (name: string | RegExp) => fireEvent.click(await button(name));
const asked = () => screen.getByRole('dialog');
const answerWith = async (name: string) => { await act(async () => { fireEvent.click(within(asked()).getByRole('button', { name })); }); };

test('each finding has only the buttons that can help it', async () => {
  open();
  const [homa, national] = within(await screen.findByRole('region', { name: 'Findings held back' })).getAllByRole('listitem');
  const names = (row: HTMLElement) => within(row).getAllByRole('button').map(one => one.textContent);
  expect(names(homa)).toEqual(['Add the page: Homa Bay County, 2021/22', 'Delete it: Homa Bay County, 2021/22']);
  expect(names(national)).toEqual(['Delete it: National government, 2024/25']);
  expect(screen.queryByText(/Read it again|deleted/)).not.toBeInTheDocument();
});

test('deleting asks first, then takes it off the list, tells the menu, and can be undone', async () => {
  open();
  await press(/^Delete it ?: Homa Bay/);
  expect(asked()).toHaveTextContent('Delete this finding?Homa Bay County, 2021/22. It leaves this list and never shows on the site. You can bring it back.');
  await answerWith('Keep it');
  expect(screen.queryByText('Delete this finding?')).not.toBeInTheDocument();
  expect(post).not.toHaveBeenCalled();

  await press(/^Delete it ?: Homa Bay/);
  const told = jest.spyOn(client, 'invalidateQueries');
  post.mockImplementationOnce(async () => { without(); answer = { ...answer, deleted: 1 }; return { data: { ok: true } }; });
  await answerWith('Delete it');
  expect(post.mock.calls).toEqual([[`${LOOK}/findings/3/delete`, undefined]]);
  expect(await screen.findByText('Deleted. It never shows on the site.')).toBeInTheDocument();
  expect(told).toHaveBeenCalledWith({ queryKey: ['admin', 'waiting'] });
  expect(screen.getByText('9,539 findings are on the site. 1 is held back until you decide.')).toBeInTheDocument();

  post.mockImplementationOnce(async () => { answer = NEEDS_A_LOOK; return { data: { ok: true } }; });
  await press('Undo');
  expect(await screen.findByText('It’s back on the list.')).toBeInTheDocument();
  expect(post).toHaveBeenLastCalledWith(`${LOOK}/findings/3/bring-back`, undefined);
  expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
});

test('a finding deleted another day can be found and brought back', async () => {
  without(); answer = { ...answer, deleted: 1 };
  open();
  await press('See 1 deleted');
  const list = await screen.findByRole('region', { name: 'Deleted findings' });
  expect(await within(list).findByText('Homa Bay County, 2021/22')).toBeInTheDocument();
  post.mockRejectedValueOnce(refused(409, 'This finding was already brought back. Nothing was changed.'));
  await press(/^Bring it back/);
  expect(await screen.findByRole('alert')).toHaveTextContent('This finding was already brought back. Nothing was changed.');
  post.mockImplementationOnce(async () => { answer = NEEDS_A_LOOK; return { data: { ok: true } }; });
  await press(/^Bring it back/);
  expect(await screen.findByText('It’s back on the list.')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Deleted findings' })).not.toBeInTheDocument();
});

test('a page goes to be checked, and a page without the words says so and keeps the box open', async () => {
  open();
  await press(/^Add the page/);
  const add = () => within(asked()).getByRole('button', { name: 'Add it' }), field = () => within(asked()).getByLabelText('Page number');
  expect(add()).toBeDisabled();
  for (const wrong of ['0', '-1', '2.5', 'ix']) { fireEvent.change(field(), { target: { value: wrong } }); expect(add()).toBeDisabled(); }
  fireEvent.change(field(), { target: { value: '12' } });
  post.mockRejectedValueOnce(refused(422, 'The finding’s words aren’t on page 12. Nothing was changed.'));
  await answerWith('Add it');
  expect(await within(asked()).findByRole('alert')).toHaveTextContent('The finding’s words aren’t on page 12. Nothing was changed.');
  expect(field()).toHaveValue('12');

  const told = jest.spyOn(client, 'invalidateQueries');
  fireEvent.change(field(), { target: { value: '13' } });
  post.mockImplementationOnce(async () => { without(); answer = { ...answer, on_the_site: 9540 }; return { data: { ok: true, page: 13, refreshed: true } }; });
  await answerWith('Add it');
  expect(post).toHaveBeenLastCalledWith(`${LOOK}/findings/3/page`, { page: 13 });
  expect(await screen.findByText('It’s on the site. Some pages take up to a day to show it.')).toBeInTheDocument();
  expect(screen.getByText('9,540 findings are on the site. 1 is held back until you decide.')).toBeInTheDocument();
  // The public pages too, so this browser doesn't go on showing an older copy.
  expect(told).toHaveBeenCalledWith();
  expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
});

test.each([[refused(503, 'PRIVATE')], [new Error('PRIVATE')], [refused(422, 'Invalid operations parameters')]])('a failure nobody can explain says so, and the list is read again', async error => {
  open();
  await press(/^Delete it ?: Homa Bay/);
  const before = get.mock.calls.length;
  post.mockRejectedValueOnce(error);
  await answerWith('Delete it');
  expect(await within(asked()).findByRole('alert')).toHaveTextContent('That didn’t work, and we can’t tell how far it got. Look at the list again.');
  expect(get.mock.calls.length).toBeGreaterThan(before);
  expect(document.body).not.toHaveTextContent(/PRIVATE/);
});

test('clearing asks first, and sends exactly the files that were on the page', async () => {
  open();
  await press('Clear the list');
  expect(asked()).toHaveTextContent('Clear the list?209 files leave this list. We keep the files. One that fails later shows up here as new.');
  post.mockImplementationOnce(async () => {
    answer = { ...answer, files: { total: 1, used_by_findings: 0, ids: [500], groups: [{ publisher: 'County treasuries', count: 1, first_added: '2027-01-01T00:00:00Z', last_added: '2027-01-01T00:00:00Z' }] } };
    return { data: { ok: true, files: 209 } };
  });
  await answerWith('Clear the list');
  expect(post.mock.calls).toEqual([[`${LOOK}/files/clear`, { ids: NEEDS_A_LOOK.files.ids }]]);
  expect(await screen.findByText('The list is cleared.')).toBeInTheDocument();
  expect(await button('See all 1')).toBeInTheDocument();
});

test('files a finding uses can’t be cleared, and an empty list says so', async () => {
  answer = { ...answer, files: { ...answer.files, used_by_findings: 2 } };
  open();
  await button('See all 209');
  expect(screen.queryByRole('button', { name: 'Clear the list' })).not.toBeInTheDocument();
  expect(screen.queryByText(/You can clear them/)).not.toBeInTheDocument();
  answer = { ...answer, files: { total: 0, used_by_findings: 0, ids: [], groups: [] } };
  await act(async () => { await client.invalidateQueries(); });
  expect(await screen.findByText('No file is waiting for a look.')).toBeInTheDocument();
});

test('two presses send one change', async () => {
  open();
  await press(/^Delete it ?: Homa Bay/);
  let finish = (_: unknown) => {};
  post.mockImplementation(() => new Promise(done => { finish = done; }));
  const yes = within(asked()).getByRole('button', { name: 'Delete it' });
  fireEvent.click(yes); fireEvent.click(yes);
  await waitFor(() => expect(yes).toBeDisabled());
  expect(post).toHaveBeenCalledTimes(1);
  await act(async () => finish({ data: { ok: true } }));
});

test('an answer that doesn’t say which files it counted is refused', () => {
  expect(() => readNeedsLook({ ...NEEDS_A_LOOK, files: { ...NEEDS_A_LOOK.files, ids: [1] } })).toThrow();
  expect(readNeedsLook(NEEDS_A_LOOK).files!.ids).toHaveLength(209);
});
