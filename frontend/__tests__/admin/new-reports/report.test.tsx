import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { county, COUNTY_ID, everyCounty, MadeUpNewReports, national, NATIONAL_ID, out, OUT_ID, stuck, STUCK_ID } from '@/browser-fixtures/admin-redesign/newReports';
import { added, MadeUpReports, reports } from '@/browser-fixtures/admin-redesign/reports';
import { WAITING } from '@/browser-fixtures/admin-redesign/today';
import Counties from '@/app/admin/data/new-reports/[report]/counties/page';
import Page from '@/app/admin/data/new-reports/[report]/page';

const mockAsk = jest.fn(), mockRouter = { replace: jest.fn(), push: jest.fn() };
let mockId = '';
jest.mock('next/navigation', () => ({ useParams: () => ({ report: mockId }), usePathname: () => `/admin/data/new-reports/${mockId}`, useRouter: () => mockRouter, notFound: () => { throw new Error('NOT_FOUND'); } }));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: {
  get: (path: string) => mockAsk('GET', path), post: (path: string, body: unknown) => mockAsk('POST', path, body), put: (path: string, body: unknown) => mockAsk('PUT', path, body),
} }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: true, isLoading: false }) }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'admin-one' } }) }));

let server: MadeUpNewReports, files: MadeUpReports;
/** Set to hold every press back until it is called */
let hold: Promise<void> | null = null;
function serve(...those: ReturnType<typeof county>[]) {
  server = new MadeUpNewReports(those);
  files = new MadeUpReports();
  mockAsk.mockImplementation(async (method: string, path: string, body: never) => {
    if (path === '/admin/waiting') return { data: { ...WAITING, new_reports: { count: server.count() } } };
    if (method === 'POST' && hold) await hold;
    const answer = path.startsWith('/admin/reports') ? files.ask(method, path, body) : server.ask(method, path, body);
    if (answer === 'never') throw Object.assign(new Error('timeout of 60000ms exceeded'), { code: 'ECONNABORTED' });
    if (answer.status >= 400) throw Object.assign(new Error('refused'), { response: answer });
    return { data: JSON.parse(JSON.stringify(answer.data)) };
  });
}
beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2027-01-02T15:41:00Z') });
  jest.clearAllMocks(); hold = null;
  window.scrollTo = jest.fn();
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  serve(county());
});
afterEach(() => jest.useRealTimers());

const wait = (ms = 20) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
async function open(id = COUNTY_ID, What = Page) {
  mockId = id;
  const view = render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } })}><What /></QueryClientProvider>);
  await wait();
  return view;
}
const box = (name: string, inside: HTMLElement = document.body) => within(inside).getByRole('region', { name });
const button = (name: string | RegExp, inside: HTMLElement = document.body) => within(inside).getByRole('button', { name });
const press = async (name: string | RegExp, inside: HTMLElement = document.body) => { fireEvent.click(button(name, inside)); await wait(); };
const dialog = (name: string) => screen.queryByRole('dialog', { name });
const UP = 'Put it on the site', BACK = 'Put the old figures back', CHANGED = 'Something changed since you looked';
async function putUp(inside: HTMLElement = document.body) { await press(UP, box(UP, inside)); await press(UP, within(inside).getByRole('dialog', { name: 'Put it on the site?' })); }
const sent = (what: string) => server.asked.filter(one => one.what === what);

/* ── Looking ── */

test('a county report opens as drawn', async () => {
  await open();
  expect(screen.getByRole('heading', { level: 1, name: 'The counties’ report, 2025/26' })).toBeInTheDocument();
  expect(screen.getByText('Controller of Budget, published 25 September 2026. We read it last night. Readers don’t see it yet.')).toBeInTheDocument();
  const totals = within(screen.getByRole('table', { name: 'What readers would see' })).getAllByRole('row').map(row => row.textContent);
  expect(totals).toEqual(['FigureOn the site nowIn the new report', 'Money given to countiesNowKES 601.7BNewKES 648.2B', 'Money spentNowKES 470.7BNewKES 496.6B', 'Spent, of every 100 shillingsNow78.2New76.6',
    'Money counties raised themselvesNowKES 67.3BNewKES 96.1B', 'Unpaid billsNowKES 183.0BNewKES 172.5B', 'Stopped projectsNowNot in that reportNew189']);
  expect(box('What we checked')).toHaveTextContent('Blanks stay blank');
  expect(box('Where it will show')).toHaveTextContent('Home, Counties, all 47 county pages, Compare, Follow the money, and new posts. They all change together, and each county’s money score with them.');
  // In the heading on a wide screen, and at the foot of the box on a phone. Only one of them is ever there.
  for (const link of screen.getAllByRole('link', { name: /^See all 47 counties/ })) expect(link).toHaveAttribute('href', `/admin/data/new-reports/${COUNTY_ID}/counties`);
  expect(button(UP)).toBeEnabled();
  expect(server.asked).toEqual([]);
});

test('"Which", "See the other 5" and "See which" open in their place, and close again', async () => {
  await open();
  const checks = box('What we checked');
  await press('Which', checks);
  expect(within(checks).getByRole('list', { name: 'What the counties left out' })).toHaveTextContent('NandiUnpaid bills, page 52');
  await press('Hide them', checks);
  expect(within(checks).queryByRole('list', { name: 'What the counties left out' })).toBeNull();
  const first = box('Look at these first');
  expect(within(first).getAllByRole('listitem')).toHaveLength(3);
  await press('See the other 5', first);
  expect(within(first).getAllByRole('listitem')).toHaveLength(8);
  await press('Hide the other 5', first);
  expect(within(first).getAllByRole('listitem')).toHaveLength(3);
});

test('a report nobody knows, and a server that doesn’t answer, are not the same', async () => {
  const quiet = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  await expect(open('00000000-0000-4000-8000-000000000000')).rejects.toThrow('NOT_FOUND');
  quiet.mockRestore();
  mockAsk.mockRejectedValue(new Error('down'));
  await open(); await wait(50);
  expect(screen.getByText(/We can’t tell.*what is in this report|what is in this report/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: UP })).toBeNull();
});

/* ── One button ── */

test('it goes up only after a yes, with the `seen` of this page, and comes back the same way', async () => {
  await open();
  await press(UP);
  const sure = dialog('Put it on the site?')!;
  expect(sure).toHaveTextContent('Every page changes together, and so does each county’s money score. You can put the old figures back at any time.');
  await press('Not yet', sure);
  expect(server.asked).toEqual([]);
  const { seen } = server.find(COUNTY_ID);
  await putUp();
  expect(server.asked).toEqual([{ what: 'put-up', body: { seen } }]);
  const up = box('Readers see it now');
  expect(up).toHaveTextContent('You put it on the site at 9:41 am. All the pages were refreshed by 9:41 am.');
  expect(within(up).getByRole('link', { name: /^See it on the site/ })).toHaveAttribute('href', '/counties');
  expect(screen.queryByText(/Readers don’t see it yet/)).toBeNull();

  const now = server.find(COUNTY_ID).seen;
  await press(BACK);
  const back = dialog('Put the old figures back?')!;
  await press('Keep the new ones', back);
  expect(sent('put-back')).toEqual([]);
  await press(BACK);
  await press(BACK, dialog('Put the old figures back?')!);
  expect(sent('put-back')).toEqual([{ what: 'put-back', body: { seen: now } }]);
  expect(now).not.toBe(seen);
  expect(box('The old figures are back')).toHaveTextContent('Every page shows what it showed before. The new report is still here');
});

test('a second press while the first is on its way sends nothing', async () => {
  await open();
  let go = () => undefined as void;
  hold = new Promise(done => { go = done; });
  await press(UP);
  const yes = button(UP, dialog('Put it on the site?')!);
  // Two clicks in the same moment, before the page can draw anything.
  act(() => { fireEvent.click(yes); fireEvent.click(yes); });
  await wait();
  expect(button('Putting it on the site')).toBeDisabled();
  fireEvent.click(button('Putting it on the site')); await wait();
  expect(mockAsk.mock.calls.filter(([method]) => method === 'POST')).toHaveLength(1);
  go(); await wait();
  expect(box('Readers see it now')).toBeInTheDocument();
  expect(sent('put-up')).toHaveLength(1);
});

test('two tabs: the one that is behind has to look again, and never sends a newer `seen` by itself', async () => {
  const first = await open(), second = await open();
  const old = server.find(COUNTY_ID).seen;
  // The first one adds a note.
  await press(/^Add a note ?, Lamu/, first.container);
  fireEvent.change(within(first.container).getByLabelText('Your note'), { target: { value: 'A misprint.' } });
  await press('Save the note', first.container);
  expect(server.find(COUNTY_ID).seen).not.toBe(old);
  await putUp(second.container);
  expect(sent('put-up')).toEqual([{ what: 'put-up', body: { seen: old } }]);
  const stop = within(second.container).getByRole('dialog', { name: CHANGED });
  expect(stop).toHaveTextContent('The report, a note or the figures on the site changed after you opened this page. Look again before you decide.');
  expect(within(stop).getAllByRole('button').map(one => one.textContent)).toEqual(['Show the newest']);
  expect(server.find(COUNTY_ID).state).toBe('ready');
  expect(second.container).not.toHaveTextContent('A misprint.');
  await press('Show the newest', stop);
  expect(second.container).toHaveTextContent('A misprint.');
  expect(within(second.container).queryByRole('dialog', { name: CHANGED })).toBeNull();
  // Looking again is not a press.
  expect(sent('put-up')).toHaveLength(1);
  await putUp(second.container);
  expect(sent('put-up')[1].body).toEqual({ seen: server.find(COUNTY_ID).put_up_seen });
  expect(box('Readers see it now', second.container)).toBeInTheDocument();
});

test('a page that is behind is never caught up behind the owner’s back', async () => {
  await open();
  const old = server.find(COUNTY_ID).seen;
  server.set(COUNTY_ID, {});
  act(() => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('online')); });
  await wait(60_000);
  await putUp();
  expect(sent('put-up')).toEqual([{ what: 'put-up', body: { seen: old } }]);
  expect(dialog(CHANGED)).toBeInTheDocument();
});

test('an answer that never comes is neither: the server is asked, and what it says is shown', async () => {
  await open();
  server.refuse['put-up'] = 'lost';
  await putUp();
  expect(box('What came of it')).toHaveTextContent('We didn’t hear back at first, so we asked the server. Readers see it now.');
  expect(box('Readers see it now')).toBeInTheDocument();
  expect(sent('put-up')).toHaveLength(1);
});

test('a press that never arrived is said after a few looks, and can be made again', async () => {
  await open();
  server.refuse['put-up'] = 'down';
  await putUp();
  expect(box('What came of it')).toHaveTextContent('We didn’t hear back. We’re asking the server what readers see.');
  expect(button(/Putting it on the site|Put it on the site/)).toBeDisabled();
  await wait(3_000); await wait(3_000);
  expect(box('What came of it')).toHaveTextContent('We didn’t hear back, so we asked the server. Readers don’t see it. You can put it on the site again.');
  expect(sent('put-up')).toHaveLength(1);
  await putUp();
  expect(box('Readers see it now')).toBeInTheDocument();
});

test('when nobody answers at all, the page says it doesn’t know, and holds the button', async () => {
  await open();
  server.refuse['put-up'] = 'lost';
  const real = mockAsk.getMockImplementation()!;
  mockAsk.mockImplementation(async (method: string, path: string, body: never) => { if (method === 'GET' && path.endsWith(COUNTY_ID)) throw new Error('down'); return real(method, path, body); });
  await putUp(); await wait(3_000); await wait(3_000);
  const came = box('What came of it');
  expect(came).toHaveTextContent('We can’t reach the server, so we don’t know if readers see it now.');
  expect(button(UP)).toBeDisabled();
  expect(document.body).not.toHaveTextContent('Readers don’t see it. You can');
  mockAsk.mockImplementation(real);
  await press('Ask again', came);
  expect(box('What came of it')).toHaveTextContent('Readers see it now.');
  expect(sent('put-up')).toHaveLength(1);
});

test('a lost "put back" is told the same way', async () => {
  await open();
  await putUp();
  server.refuse['put-back'] = 'lost';
  await press(BACK); await press(BACK, dialog('Put the old figures back?')!);
  expect(box('What came of it')).toHaveTextContent('We didn’t hear back at first, so we asked the server. The old figures are back.');
});

test('a refusal is said in the server’s words, and nothing is called done', async () => {
  await open();
  server.refuse['put-up'] = { status: 409, data: { code: 'newer_is_up', text: 'A newer report is on the site already.' } };
  await putUp();
  expect(within(box(UP)).getByRole('alert')).toHaveTextContent('A newer report is on the site already.');
  expect(screen.queryByRole('region', { name: 'Readers see it now' })).toBeNull();
});

test('pages that stayed behind are said, and refreshed on request', async () => {
  await open();
  server.pages = 'late';
  await putUp();
  const late = box('Readers see it now');
  expect(late).toHaveTextContent('It’s on the siteSome pages still show the old figures. They change by themselves within a day');
  await press('Refresh them now', late);
  expect(box('Readers see it now')).toHaveTextContent('All the pages were refreshed by 9:41 am.');
});

/* ── A national report ── */

test('a national report can’t go up while one thing is unanswered', async () => {
  serve(national());
  await open(NATIONAL_ID);
  expect(screen.getAllByRole('row')[1]).toHaveTextContent('Money for ministries');
  expect(screen.queryByText(/money score/)).toBeNull();
  const decide = box(UP);
  expect(decide).toHaveTextContent('1 thing left to check');
  expect(button(UP, decide)).toBeDisabled();
  expect(button(UP, decide)).toHaveAccessibleDescription('Say if it’s right, or leave it out. Then you can put the report on the site.');
  fireEvent.click(button(UP, decide)); await wait();
  expect(dialog('Put it on the site?')).toBeNull(); expect(server.asked).toEqual([]);
  const check = box('Two things to check');
  expect(check).toHaveTextContent('How the budget changed during the yearKES 4.69 trillion, then 5.50 trillion, then 5.27 trillion');
  expect(check).toHaveTextContent('Unpaid bills on 30 June 2026KES 475.5 billion: ministries 109.9 billion, state companies 365.6 billion');
  await press(/^Leave it out/, check);
  expect(server.asked).toEqual([{ what: 'confirm', body: { what: 'unpaid_bills', answer: 'left_out' } }]);
  expect(check).toHaveTextContent('You left it out');
  expect(box(UP)).toHaveTextContent('Happy with it?');
  await press(/^Change ?, Unpaid bills/, check);
  expect(button(UP)).toBeDisabled();
  await press(/^It’s right/, check);
  await press(UP);
  expect(dialog('Put it on the site?')).toHaveTextContent('Every page changes together. You can put the old figures back at any time.');
  await press(UP, dialog('Put it on the site?')!);
  expect(screen.getByRole('link', { name: /^See it on the site/ })).toHaveAttribute('href', '/budget');
});

test('the promises that stay and the ones that don’t can be seen', async () => {
  serve(national());
  await open(NATIONAL_ID);
  const promised = box('What ministries promised');
  expect(promised).toHaveTextContent('13 of 24 stay');
  expect(promised).toHaveTextContent('The other 11 don’t show until somebody picks them');
  await press('See which', promised);
  expect(within(within(promised).getByRole('list', { name: 'Each promise' })).getAllByRole('listitem')).toHaveLength(24);
});

/* ── Notes ── */

test('a note is saved with its page, changed, and taken off again with no words', async () => {
  await open();
  await press(/^Add a note ?, Lamu/);
  const words = screen.getByLabelText('Your note');
  expect(words).toHaveFocus();
  expect(words).toHaveAccessibleDescription('Readers see it beside Lamu’s unpaid bills. Keep to what the report says.');
  expect(screen.getByLabelText('Page of the report')).toHaveValue('52');
  fireEvent.change(words, { target: { value: ' Two zeros are missing. ' } });
  await press('Save the note');
  expect(server.asked).toEqual([{ what: 'notes', body: { county: 'lamu', office: null, what: 'unpaid_bills', words: 'Two zeros are missing.', page: 52 } }]);
  expect(box('Look at these first')).toHaveTextContent('Your note, shown beside the figureTwo zeros are missing.');
  expect(button(/^Change the note ?, Lamu/)).toHaveFocus();
  await press(/^Change the note ?, Lamu/);
  fireEvent.change(screen.getByLabelText('Your note'), { target: { value: '' } });
  await press('Save the note');
  expect(server.asked[1]).toEqual({ what: 'notes', body: { county: 'lamu', office: null, what: 'unpaid_bills', words: '', page: null } });
  expect(box('Look at these first')).not.toHaveTextContent('Two zeros');
  expect(button(/^Add a note ?, Lamu/)).toHaveFocus();
});

test('how many letters are left is said only near the end, and a page that isn’t there is refused', async () => {
  await open();
  await press(/^Add a note ?, Lamu/);
  const type = (letters: number) => fireEvent.change(screen.getByLabelText('Your note'), { target: { value: 'x'.repeat(letters) } });
  type(250); expect(screen.queryByText(/left$/)).toBeNull();
  type(251); expect(screen.getByText('49 letters left')).toBeInTheDocument();
  type(299); expect(screen.getByText('1 letter left')).toBeInTheDocument();
  expect(screen.getByLabelText('Your note')).toHaveAttribute('maxlength', '300');
  fireEvent.change(screen.getByLabelText('Page of the report'), { target: { value: '9999' } });
  await press('Save the note');
  expect(screen.getByText('The report has no such page.')).toHaveAttribute('role', 'alert');
  expect(screen.getByLabelText('Your note')).toBeInTheDocument();
});

test('a note saved on a page that is behind asks the owner to look again', async () => {
  await open();
  server.set(COUNTY_ID, { look_first: (server.find(COUNTY_ID).look_first as object[]).map((row, i) => i === 1 ? { ...row, note: { words: 'Someone else’s.', page: 51, link: 'https://cob.go.ke/x#page=51' } } : row) });
  await press(/^Add a note ?, Lamu/);
  fireEvent.change(screen.getByLabelText('Your note'), { target: { value: 'Mine.' } });
  await press('Save the note');
  expect(dialog(CHANGED)).toBeInTheDocument();
  expect(document.body).not.toHaveTextContent('Someone else’s.');
  await press('Show the newest');
  expect(box('Look at these first')).toHaveTextContent('Someone else’s.');
  expect(box('Look at these first')).toHaveTextContent('Mine.');
});

/* ── Every county ── */

const rows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1).map(row => row.textContent);
test('a blank is shown as a blank: never 0, and never the biggest change', async () => {
  await open(COUNTY_ID, Counties);
  expect(rows()).toHaveLength(8);
  expect(rows()[0]).toBe('NandiNowKES 985.1MNewLeft out by the reportPage 52');
  expect(rows()[1]).toMatch(/^Lamu|^Elgeyo-Marakwet/);
  expect(screen.getByRole('table')).not.toHaveTextContent(/NewKES 0|New0|100%/);
  await press('Show all 47');
  expect(rows()).toHaveLength(47);
  fireEvent.click(screen.getByRole('button', { name: 'Stopped projects' })); await wait();
  expect(rows().find(row => row!.startsWith('Trans Nzoia'))).toBe('Trans NzoiaNowNot in that reportNewLeft out by the reportPage 45');
  fireEvent.click(screen.getByRole('button', { name: 'Money score' })); await wait();
  expect(screen.getAllByRole('columnheader').map(one => one.textContent)).toEqual(['County', 'On the site now', 'In the new report']);
});

test('every county is only beside what readers see now while they don’t see the report yet', async () => {
  serve(county({ state: 'up', put_up_at: '2027-01-02T15:00:00Z', can_put_up: false, can_put_back: true }));
  await open(COUNTY_ID, Counties);
  expect(mockRouter.replace).toHaveBeenCalledWith(`/admin/data/new-reports/${COUNTY_ID}`);
  expect(screen.queryByRole('table')).toBeNull();
});

test('half an answer about the counties is never shown', async () => {
  const real = mockAsk.getMockImplementation()!, broken = everyCounty();
  (broken.counties[3].figures.spent as { new: unknown }).new = null;
  mockAsk.mockImplementation(async (method: string, path: string, body: never) => path.endsWith('/counties') ? { data: broken } : real(method, path, body));
  await open(COUNTY_ID, Counties); await wait(50);
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.getByText(/what is in this report/)).toBeInTheDocument();
});

/* ── One we couldn't read ── */

test('one we couldn’t read says what went wrong, hands over plain details, and is read again on request', async () => {
  const copied: string[] = [];
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (words: string) => { copied.push(words); } }, configurable: true });
  serve(stuck());
  await open(STUCK_ID);
  expect(screen.getByText('Controller of Budget, May 2026. We couldn’t read all of it.')).toBeInTheDocument();
  const checks = box('What we checked');
  expect(checks).toHaveTextContent('One office’s table couldn’t be readTable 4.236, State Department for Social Protection, page 335. We found no total row in it');
  expect(screen.queryByRole('button', { name: UP })).toBeNull();
  await press('Copy the details');
  expect(button('Copied')).toBeInTheDocument();
  expect(copied[0]).toBe(['Report: The national report, first 9 months of 2025/26, Controller of Budget', `Address: ${stuck().url as string}`, `Fingerprint (SHA-256): ${stuck().sha256}`, 'Table: Table 4.236',
    'Office: State Department for Social Protection', 'Page: 335', 'What failed: One office’s table couldn’t be read. Table 4.236, State Department for Social Protection, page 335. We found no total row in it', 'Check: offices_have_totals, no_total_row'].join('\n'));
  server.reads = () => { server.reports = [national({ id: STUCK_ID })]; };
  await press('Try again');
  expect(box('What happens now')).toHaveTextContent('It is being read now, which takes a few minutes. You can close this page.');
  await wait(5_000); await wait(5_000); await wait();
  await waitFor(() => expect(box(UP)).toBeInTheDocument());
});

test('only one the owner added, and that was never up, can be thrown away', async () => {
  const mine = 'a'.repeat(64);
  const away = () => screen.queryByRole('button', { name: 'Throw it away' });
  const see = async (...those: Parameters<typeof serve>) => { serve(...those); files.state = reports({ files: [added({ sha256: mine })] }); return open(those[0].id); };
  (await see(county({ sha256: mine }))).unmount(); // We downloaded it ourselves.
  const view = await see(county({ sha256: mine, added_by_owner: true }));
  await press('Throw it away');
  expect(dialog('Throw this report away?')).toHaveTextContent('We delete our copy of the file, what we read from it, and your notes on it. Nothing on the site moves. You can add it again later.');
  await press('Throw it away', dialog('Throw this report away?')!);
  expect(files.asked).toEqual(['throw-away']);
  expect(mockRouter.push).toHaveBeenCalledWith('/admin/data/new-reports');
  view.unmount();
  const back = await see(county({ sha256: mine, added_by_owner: true, put_up_at: '2027-01-02T15:00:00Z', put_back_at: '2027-01-02T15:10:00Z' }));
  expect(away()).toBeNull(); back.unmount();
  const ours = await see(county({ sha256: mine }));
  expect(away()).toBeNull(); ours.unmount();
  await see(stuck({ sha256: mine, added_by_owner: true }));
  expect(away()).toBeInTheDocument();
});

test('one that isn’t here yet, or that made way for another, opens and says so', async () => {
  serve(county({ id: OUT_ID, state: 'out', checks: [], totals: [], look_first: [], can_put_up: false, read_at: null, sha256: null, name: out().name }));
  const view = await open(OUT_ID);
  expect(screen.getByRole('link', { name: 'Add it' })).toHaveAttribute('href', `/admin/data/new-reports?add=${OUT_ID}#add`);
  view.unmount();
  serve(county({ state: 'replaced', can_put_up: false }));
  await open();
  expect(box('This report')).toHaveTextContent('Another report for the same months took its place.');
  expect(screen.queryByRole('button', { name: UP })).toBeNull();
});
