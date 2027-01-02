import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { createHash, webcrypto } from 'node:crypto';
import { TextDecoder } from 'node:util';
import { addedOne, county, MadeUpNewReports, national, NO_TABLE, out, OUT_ID, stuck } from '@/browser-fixtures/admin-redesign/newReports';
import { added, COUNTY, MadeUpReports, reports, WANTED } from '@/browser-fixtures/admin-redesign/reports';
import { WAITING } from '@/browser-fixtures/admin-redesign/today';
import OldPage from '@/app/admin/data/add/page';
import Page from '@/app/admin/data/new-reports/page';
import { readFile, readReports } from '@/lib/admin/reports';

const mockAsk = jest.fn(), mockRedirect = jest.fn();
let mockSearch = '';
jest.mock('next/navigation', () => ({ usePathname: () => '/admin/data/new-reports', useSearchParams: () => new URLSearchParams(mockSearch), useRouter: () => ({ replace: jest.fn(), push: jest.fn() }), redirect: (to: string) => mockRedirect(to) }));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: (path: string) => mockAsk('GET', path), post: (path: string, body: unknown) => mockAsk('POST', path, body) } }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: true, isLoading: false }) }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'admin-one' } }) }));

/** The browser's way to the store. What it is given is kept, and nothing leaves. */
class MadeUpSend {
  static all: MadeUpSend[] = [];
  upload: { onprogress?: (event: unknown) => void } = {};
  headers: Record<string, string> = {};
  onload?: () => void; onerror?: () => void; status = 0; method = ''; url = ''; body: unknown;
  constructor() { MadeUpSend.all.push(this); }
  open(method: string, url: string) { this.method = method; this.url = url; }
  setRequestHeader(name: string, value: string) { this.headers[name] = value; }
  send(body: unknown) { this.body = body; }
  async ends(status: number) { this.status = status; if (status === 200) store.sent = true; await act(async () => { if (status) this.onload?.(); else this.onerror?.(); await jest.advanceTimersByTimeAsync(20); }); }
}

let store: MadeUpReports, server: MadeUpNewReports;
beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2027-01-02T15:41:00Z') });
  jest.clearAllMocks();
  mockSearch = ''; MadeUpSend.all = [];
  Object.defineProperty(globalThis, 'XMLHttpRequest', { value: MadeUpSend, configurable: true });
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
  Object.assign(globalThis, { TextDecoder });
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  holds([]);
});
afterEach(() => jest.useRealTimers());

function holds(those: ConstructorParameters<typeof MadeUpNewReports>[0]) {
  server = new MadeUpNewReports(those);
  store = new MadeUpReports(file => { server.added = [addedOne({ file: file.sha256, name: 'The counties’ report, first 9 months of 2025/26', year: '2025-26', part: 'first-9-months', added_at: '2027-01-02T15:41:00Z' })]; },
    sha256 => { server.added = server.added.filter(one => one.file !== sha256); server.reports = server.reports.filter(one => one.sha256 !== sha256); });
  mockAsk.mockImplementation(async (method: string, path: string, body: never) => {
    if (path === '/admin/waiting') return { data: { ...WAITING, new_reports: { count: server.count() } } };
    const answer = path.startsWith('/admin/reports') ? store.ask(method, path, body) : server.ask(method, path, body);
    if (answer === 'never') throw new Error('timeout');
    if (answer.status >= 400) throw Object.assign(new Error('refused'), { response: answer });
    return { data: answer.data };
  });
}
const wait = (ms = 0) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
/** Reading and fingerprinting a file is real work, so it gets real time. */
const reads = async () => { for (let i = 0; i < 20; i++) { await act(async () => { await new Promise(jest.requireActual('timers').setImmediate); await jest.advanceTimersByTimeAsync(5); }); } };
async function open() {
  const view = render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } })}><Page /></QueryClientProvider>);
  await wait(20);
  return view;
}
function pdf(words: string, name = 'report.pdf') {
  const file = new File([words], name, { type: 'application/pdf' });
  file.arrayBuffer = async () => new Uint8Array(Buffer.from(words, 'latin1')).buffer;
  return file;
}
const pick = async (...files: File[]) => { fireEvent.change(screen.getByLabelText('The PDF'), { target: { files } }); await reads(); };
const box = (name: string) => screen.getByRole('region', { name });
const press = async (name: string | RegExp, inside = document.body) => { fireEvent.click(within(inside).getByRole('button', { name })); await wait(20); };
const GOOD = '%PDF-1.4 a county report %%EOF';
async function add(words = GOOD) {
  await pick(pdf(words));
  fireEvent.change(screen.getByLabelText('The report’s own address'), { target: { value: ` ${COUNTY} ` } });
  await press('Add it');
}
const asked = () => mockAsk.mock.calls.filter(([method]) => method !== 'GET').map(([, path]) => path);

/* ── The list ── */

test('it opens as drawn: what waits, what comes next, and the box to add one', async () => {
  holds([county(), stuck()]);
  await open();
  expect(screen.getByRole('heading', { level: 1, name: 'New reports' })).toBeInTheDocument();
  const waiting = box('Waiting for you'), [second, first] = within(waiting).getAllByRole('listitem');
  expect(first).toHaveTextContent('The national report, first 9 months of 2025/26');
  expect(first).toHaveTextContent('One table couldn’t be read');
  expect(within(first).getByRole('link', { name: /^See why/ })).toHaveAttribute('href', `/admin/data/new-reports/${stuck().id}`);
  expect(second).toHaveTextContent('The counties’ report, 2025/26');
  expect(second).toHaveTextContent('Controller of Budget, 25 September 2026. 8 figures to look at first');
  expect(within(second).getByRole('link', { name: /^Look at it/ })).toHaveAttribute('href', `/admin/data/new-reports/${county().id}`);
  expect(box('What comes next')).toHaveTextContent('The counties’ and national reports, first 6 months of 2026/27Controller of Budget. Not out yet. We look every night');
  expect(box('What comes next')).not.toHaveTextContent(/bulletin/i);
  expect(box('Add one yourself')).toHaveTextContent('Drop the PDF hereor pick it from your computer. Up to 64 MB');
  expect(screen.queryByRole('region', { name: 'On the site now' })).toBeNull();
});

test('the tab is second, and has the same number as the list', async () => {
  holds([county(), stuck()]);
  await open();
  const tabs = within(screen.getByRole('navigation', { name: 'New reports sections' })).getAllByRole('link');
  expect(tabs[1]).toHaveTextContent('New reports2 waiting');
  expect(tabs[1]).toHaveAttribute('href', '/admin/data/new-reports');
});

test('one that is out and kept from us leads to the box, with its address filled in', async () => {
  holds([]);
  server.out = [out({ came: 'asked_human' })];
  const view = await open();
  const row = within(box('Waiting for you')).getByRole('listitem');
  expect(row).toHaveTextContent('Their site asked us to prove we’re human, so we left. You can save it in your browser and add it');
  const link = within(row).getByRole('link', { name: /^Add it/ });
  expect(link).toHaveAttribute('href', `/admin/data/new-reports?add=${OUT_ID}#add`);
  view.unmount();
  mockSearch = `add=${OUT_ID}`;
  await open();
  expect(document.activeElement).toHaveTextContent('Add one yourself');
  await pick(pdf(GOOD));
  expect(screen.getByLabelText('The report’s own address')).toHaveValue(out().url);
});

test('what was put up can be found again, and what was put back keeps its place in the list', async () => {
  holds([county({ state: 'up', put_up_at: '2027-01-02T15:00:00Z', put_up_by_you: true, pages: 'refreshed', pages_refreshed_at: '2027-01-02T15:01:00Z', can_put_up: false, can_put_back: true }),
    national({ put_back_at: '2027-01-02T15:10:00Z', left_to_confirm: 0 })]);
  await open();
  const up = box('On the site now');
  expect(within(up).getAllByRole('listitem')).toHaveLength(1);
  expect(up).toHaveTextContent('The counties’ report, 2025/26On the siteYou put it on the site on 2 January');
  expect(within(up).getByRole('link', { name: /^Look at it/ })).toHaveAttribute('href', `/admin/data/new-reports/${county().id}`);
  const back = box('Waiting for you');
  expect(back).toHaveTextContent('The old figures are back. Every page shows what it showed before. The new report is still here');
  expect(within(back).getByRole('link', { name: /^Look at it again/ })).toBeInTheDocument();
});

test('pages that are behind can be refreshed from the list', async () => {
  holds([county({ state: 'up', put_up_at: '2027-01-02T15:00:00Z', put_up_by_you: true, pages: 'late', can_put_up: false, can_put_back: true })]);
  await open();
  expect(box('On the site now')).toHaveTextContent('It’s on the site. Some pages still show the old figures. They change by themselves within a day');
  await press('Refresh them now');
  expect(asked()).toEqual([`/admin/new-reports/${county().id}/refresh-pages`]);
  expect(box('On the site now')).toHaveTextContent('You put it on the site on 2 January');
});

test('a list that can’t be told is never an empty one', async () => {
  holds([]);
  server.more = NO_TABLE;
  const view = await open();
  expect(box('Waiting for you')).toHaveTextContent('The database isn’t ready for new reports yet.');
  expect(box('Waiting for you')).not.toHaveTextContent('Nothing is waiting');
  expect(screen.queryByRole('region', { name: 'What comes next' })).toBeNull();
  view.unmount();
  server.refuse.list = { status: 500, data: { detail: 'x' } };
  await open();
  expect(box('Waiting for you')).toHaveTextContent(/We can’t/);
  expect(box('Waiting for you')).not.toHaveTextContent('Nothing is waiting');
});

test('with nothing waiting it says so', async () => {
  await open();
  expect(box('Waiting for you')).toHaveTextContent('Nothing is waitingWe look for new reports every night');
});

test('the old address leads here', () => { OldPage(); expect(mockRedirect).toHaveBeenCalledWith('/admin/data/new-reports'); });

/* ── Adding one ── */

test('a right report is sent straight to the store, and read by itself as soon as it is there', async () => {
  await open();
  await add();
  const sha256 = createHash('sha256').update(GOOD).digest('hex');
  expect(mockAsk).toHaveBeenCalledWith('POST', '/admin/reports', { sha256, bytes: GOOD.length, address: COUNTY });
  const [sent] = MadeUpSend.all;
  expect([sent.method, sent.url, sent.headers]).toEqual(['PUT', 'https://store.invalid/one', { 'Content-Type': 'application/pdf', 'If-None-Match': '*' }]);
  act(() => sent.upload.onprogress!({ lengthComputable: true, loaded: 43, total: 100 }));
  expect(box('Add one yourself')).toHaveTextContent('Sending it43% sent. Keep this page open.');
  // Nothing is read before all of it is there.
  expect(server.asked).toEqual([]);
  await sent.ends(200);
  expect(server.asked).toEqual([{ what: 'read', body: { file: sha256 } }]);
  const waiting = box('Waiting for you');
  expect(waiting).toHaveTextContent('The counties’ report, first 9 months of 2025/26You added it at 9:41 am. It is being read now, which takes a few minutes. You can close this page');
  expect(within(waiting).getByRole('img', { name: 'Being read' })).toBeInTheDocument();
  expect(within(waiting).queryByRole('button')).toBeNull();
  // It ends up in the list as a report like any other.
  server.reads = () => { server.added = []; server.reports = [county({ sha256, added_by_owner: true })]; };
  await wait(5_100); await wait(5_100); await wait(20);
  expect(within(waiting).getByRole('link', { name: /^Look at it/ })).toBeInTheDocument();
  expect(server.asked).toHaveLength(1);
});

test('a page that was closed finds its reading again, and asks for no second one', async () => {
  const view = await open();
  await add();
  await MadeUpSend.all[0].ends(200);
  view.unmount();
  await open();
  expect(box('Waiting for you')).toHaveTextContent('It is being read now');
  expect(server.asked).toHaveLength(1);
});

test('a reading that stopped says why, and can be tried again or thrown away', async () => {
  const file = 'a'.repeat(64), run = '0f8c2f0e-7c1a-4b55-8a8e-000000000009';
  server.added = [addedOne({ file, added_at: '2027-01-02T15:30:00Z', reading: { run, state: 'failed', asked_at: '2027-01-02T15:31:00Z', why: { code: 'github_cut_off', text: 'GitHub stopped it.' } } })];
  store.state = reports({ files: [added({ sha256: file })] });
  await open();
  const waiting = box('Waiting for you');
  expect(waiting).toHaveTextContent('GitHub stopped it.');
  await press('Throw it away', waiting);
  const sure = screen.getByRole('dialog', { name: 'Throw this report away?' });
  expect(sure).toHaveTextContent('We delete our copy of the file. Nothing on the site moves. You can add it again later.');
  await press('Keep it', sure);
  expect(store.asked).toEqual([]);
  await press('Try again', waiting);
  expect(server.asked).toEqual([{ what: 'read', body: { file } }]);
  expect(waiting).toHaveTextContent('It is being read now');
});

test('throwing it away asks first, really deletes it, and a refusal is said in the server’s words', async () => {
  const file = 'a'.repeat(64);
  server.added = [addedOne({ file })];
  store.state = reports({ files: [added({ sha256: file })] });
  await open();
  store.refuse['throw-away'] = { status: 503, data: { code: 'store_silent', text: 'We can’t reach the private place for reports right now. Try again in a minute.' } };
  await press('Throw it away', box('Waiting for you'));
  await press('Throw it away', screen.getByRole('dialog'));
  expect(within(box('Waiting for you')).getByText('We can’t reach the private place for reports right now. Try again in a minute.')).toBeInTheDocument();
  await press('Throw it away', box('Waiting for you'));
  await press('Throw it away', screen.getByRole('dialog'));
  expect(box('Waiting for you')).toHaveTextContent('It is thrown away. Nothing on the site moved.');
  expect(box('Waiting for you')).toHaveTextContent('Nothing is waiting');
});

test('GitHub that can’t be asked is said on the row, and the file is kept', async () => {
  await open();
  await add();
  server.refuse.read = { status: 409, data: { code: 'github_locked', text: 'GitHub locked the account over billing, so nothing can be read.' } };
  await MadeUpSend.all[0].ends(200);
  const waiting = box('Waiting for you');
  expect(waiting).toHaveTextContent('It hasn’t been read yet');
  expect(within(waiting).getByText('GitHub locked the account over billing, so nothing can be read.')).toBeInTheDocument();
  expect(within(waiting).getByRole('button', { name: 'Read it' })).toBeEnabled();
});

test('what isn’t a PDF, is too big or comes in twos is stopped before anything is asked or sent', async () => {
  await open();
  await pick(pdf('PK a spreadsheet'));
  expect(screen.getByText('That isn’t a PDF. Nothing was added.')).toHaveAttribute('role', 'alert');
  const big = pdf(GOOD);
  Object.defineProperty(big, 'size', { value: 64 * 1024 * 1024 + 1 });
  await pick(big);
  expect(screen.getByText('That file is bigger than 64 MB, and we can’t read one that big.')).toBeInTheDocument();
  await pick(pdf(GOOD), pdf(GOOD));
  expect(screen.getByText('Add one report at a time.')).toBeInTheDocument();
  expect(asked()).toEqual([]); expect(MadeUpSend.all).toEqual([]);
});

test('a dropped file is taken like a chosen one', async () => {
  await open();
  fireEvent.drop(screen.getByText('Drop the PDF here').parentElement!, { dataTransfer: { files: [pdf(GOOD, 'dropped.pdf')] } });
  await reads();
  expect(box('Add one yourself')).toHaveTextContent('dropped.pdf');
});

test('an address that isn’t the publisher’s is refused in the server’s words, and the file is kept', async () => {
  await open();
  await pick(pdf(GOOD));
  fireEvent.change(screen.getByLabelText('The report’s own address'), { target: { value: 'https://example.invalid/report.pdf' } });
  await press('Add it');
  expect(screen.getByLabelText('The report’s own address')).toHaveAccessibleDescription(/That isn’t a report’s own address on the Controller of Budget’s site/);
  expect(box('Add one yourself')).toHaveTextContent('report.pdf'); expect(MadeUpSend.all).toEqual([]);
});

test.each([
  [0, 'The file didn’t get through. Look at your connection, then add it again.'], [403, 'The private place for reports didn’t take the file. Add it again.'],
])('a store that answers %s is said, and nothing is read', async (status, words) => {
  await open();
  await add();
  await MadeUpSend.all[0].ends(status);
  expect(screen.getByText(words)).toBeInTheDocument();
  expect(store.asked).toEqual(['ask']); expect(server.asked).toEqual([]);
});

test('a link that was used already is settled by what the server finds there', async () => {
  await open();
  await add();
  store.sent = true;
  await MadeUpSend.all[0].ends(412);
  expect(store.asked).toEqual(['ask', 'arrived']); expect(server.asked).toHaveLength(1);
});

test('a file that changed on the way is said, and nothing is read', async () => {
  await open();
  await add();
  const [file] = store.state.files;
  store.refuse.arrived = { status: 200, data: { ...file, state: 'refused', reason: { code: 'changed_on_the_way', text: 'What arrived isn’t the file you chose. Add it again.' } } };
  await MadeUpSend.all[0].ends(200);
  expect(screen.getByText('What arrived isn’t the file you chose. Add it again.')).toBeInTheDocument();
  expect(server.asked).toEqual([]);
});

test('a file the fix for national spending waits for needs no address, and is kept without being read', async () => {
  await open();
  await pick(pdf('%PDF-wanted'));
  expect(mockAsk).toHaveBeenCalledWith('POST', '/admin/reports', { sha256: WANTED[0], bytes: 11 });
  await MadeUpSend.all[0].ends(200);
  expect(box('Add one yourself')).toHaveTextContent('We have it: the national report for 2024/25, the full year. It stays private until the fix reads it.');
  expect(server.asked).toEqual([]);
});

test('one that was being sent when its page was closed can go on, or be chosen again', async () => {
  store.state = reports({ files: [added({ state: 'asked', asked_at: '2027-01-02T15:38:00Z' })] });
  await open();
  expect(box('Add one yourself')).toHaveTextContent('You began adding a report at 9:38 am.');
  await press('See if it arrived');
  expect(screen.getByText('The file hasn’t arrived yet.')).toBeInTheDocument();
  store.sent = true;
  await press('See if it arrived');
  expect(server.asked).toHaveLength(1);
});

test('without the store the page opens, says so, and takes nothing', async () => {
  store.state = reports({ why_not: { code: 'no_store', text: 'The private place for reports isn’t set up yet, so nothing can be added.' } });
  await open();
  const choose = screen.getByRole('button', { name: 'Choose a file' });
  expect(choose).toBeDisabled(); expect(choose).toHaveAccessibleDescription('The private place for reports isn’t set up yet, so nothing can be added.');
  fireEvent.drop(screen.getByText('Drop the PDF here').parentElement!, { dataTransfer: { files: [pdf(GOOD)] } });
  await reads();
  expect(box('Add one yourself')).not.toHaveTextContent('report.pdf');
});

test('a broken answer about the files is never shown as a good one', () => {
  expect(readReports(reports())).toMatchObject({ why_not: null, files: [] }); expect(readFile(added())).toEqual(added());
  for (const change of [{ state: 'loaded' }, { kind: 'x' }, { part: 'Q9' }, { address: 'javascript:alert(1)' }, { wanted: 1 }]) expect(() => readFile({ ...added(), ...change })).toThrow();
  for (const change of [{ why_not: undefined }, { most_bytes: -1 }, { waiting: null }, { switched_off: undefined }]) expect(() => readReports({ ...reports(), ...change })).toThrow();
});
