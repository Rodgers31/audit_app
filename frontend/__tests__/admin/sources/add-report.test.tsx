import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { createHash, webcrypto } from 'node:crypto';
import { TextDecoder } from 'node:util';
import { CHANGES, MadeUpRuns, place } from '@/browser-fixtures/admin-redesign/runs';
import { added, checked, COUNTY, MadeUpReports, missing, reports, waitingFor, WANTED } from '@/browser-fixtures/admin-redesign/reports';
import Page from '@/app/admin/data/add/page';
import RunPage from '@/app/admin/data/run/[source]/page';
import { readFile, readReports, takesFile } from '@/lib/admin/reports';
import type { Run } from '@/lib/admin/runs';

const mockAsk = jest.fn();
jest.mock('next/navigation', () => ({ useParams: () => ({ source: 'stalled_projects' }), usePathname: () => '/admin/data/add', useRouter: () => ({ replace: jest.fn() }), notFound: () => { throw new Error('NOT_FOUND'); } }));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: {
  get: (path: string) => mockAsk('GET', path), post: (path: string, body: unknown) => mockAsk('POST', path, body), put: (path: string, body: unknown) => mockAsk('PUT', path, body),
} }));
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
  async ends(status: number) { this.status = status; if (status === 200) server.sent = true; await act(async () => { if (status) this.onload?.(); else this.onerror?.(); await jest.advanceTimersByTimeAsync(20); }); }
}

let server: MadeUpReports, runs: MadeUpRuns;
beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2027-01-01T15:41:00Z') });
  jest.clearAllMocks();
  MadeUpSend.all = [];
  Object.defineProperty(globalThis, 'XMLHttpRequest', { value: MadeUpSend, configurable: true });
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
  Object.assign(globalThis, { TextDecoder });
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  finds(checked());
});
afterEach(() => jest.useRealTimers());

/** What each check ends as. A load finds the same. */
function finds(run: Run) {
  runs = new MadeUpRuns(() => Date.now(), asked => {
    const at = '2027-01-01T15:41:00Z', until = new Date(Date.now() + 3_600_000).toISOString();
    return [{}, { state: 'started', started_at: at }, asked.kind === 'try' ? { ...run, id: asked.id, file: asked.file, load_until: run.load_until && until } : { ...checked({ kind: 'load' }), id: asked.id, file: asked.file, load_until: null, over: false }, { over: true, ...(asked.kind === 'load' && { pages_refreshed: true }) }];
  });
  server = new MadeUpReports(runs);
  mockAsk.mockImplementation(async (method: string, path: string, body: never) => {
    const { status, data } = path.startsWith('/admin/runs/') ? runs.ask(method, path, body) : server.ask(method, path, body);
    if (status >= 400) throw Object.assign(new Error('refused'), { response: { status, data } });
    if (path.startsWith('/admin/runs/') && (method === 'POST' || path.includes('/run/'))) server.follow(data as Run);
    return { data };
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
const CHECK = 'We check it before it goes on the site';
/** From choosing the file until its check is over. */
async function addAndCheck() { await add(); await MadeUpSend.all[0].ends(200); await wait(5_100); await wait(5_100); }

test('it opens as drawn: the two we wait for, the real limit, and an example without buttons', async () => {
  await open();
  expect(screen.getByRole('heading', { level: 1, name: 'Add a report' })).toBeInTheDocument();
  expect(screen.getByText('For when a publisher’s site won’t let our computer in. You open the report, we do the rest.')).toBeInTheDocument();
  const waiting = box('Reports we’re waiting for');
  expect(waiting).toHaveTextContent('A fix for national spending is ready and needs these two.');
  expect(waiting).toHaveTextContent('National report, 2024/25Controller of Budget. The full year');
  expect(waiting).toHaveTextContent('National report, 2025/26Controller of Budget. The first three months');
  for (const link of within(waiting).getAllByRole('link', { name: /^Open their page/ })) expect(link).toHaveAttribute('href', 'https://cob.go.ke/reports/national-government-budget-implementation-review-reports/');
  const one = box('Add one');
  expect(one).toHaveTextContent('Drop the PDF hereor pick it from your computer. Up to 64 MB');
  expect(one).toHaveTextContent('You can add a report for Stalled projects and the national report for part of a year.');
  expect(one).toHaveTextContent('We can’t take a file yet for County budgets, Unpaid bills and the full-year national report.');
  const example = box(CHECK);
  expect(example).toHaveTextContent('An example of what you would see after adding a file.');
  for (const words of ['It is the Controller of Budget’s report', 'The cover names them and the year, 2025/26', 'The tables add up', 'Every county’s lines match its printed total', '421 figures read, 3 changed', 'See each one beside the old figure']) expect(example).toHaveTextContent(words);
  expect(within(example).queryAllByRole('button')).toEqual([]);
});

test('a right report is sent straight to the store, checked by itself, shown, and put on the site', async () => {
  await open();
  await add();
  const body = { sha256: createHash('sha256').update(GOOD).digest('hex'), bytes: GOOD.length, address: COUNTY };
  expect(mockAsk).toHaveBeenCalledWith('POST', '/admin/reports', body);
  const [sent] = MadeUpSend.all;
  expect([sent.method, sent.url, sent.headers]).toEqual(['PUT', 'https://store.invalid/one', { 'Content-Type': 'application/pdf', 'If-None-Match': '*' }]);
  expect(sent.body).toBeInstanceOf(File);
  act(() => sent.upload.onprogress!({ lengthComputable: true, loaded: 43, total: 100 }));
  expect(box('Add one')).toHaveTextContent('Sending it43% sent. Keep this page open.');
  expect(server.asked).toEqual(['ask']);

  await sent.ends(200);
  expect(server.asked).toEqual(['ask', 'arrived']);
  expect(mockAsk).toHaveBeenCalledWith('POST', '/admin/runs/stalled_projects', { kind: 'try', file: body.sha256 });
  const result = box(CHECK), status = within(result).getByRole('status');
  expect(result).toHaveTextContent('County report, 2025/26, the first nine months. For Stalled projects.');
  expect(status).toHaveTextContent('GitHub has our request. It hasn’t started yet.');
  expect(within(result).queryByRole('button')).toBeNull();
  await wait(5_100);
  expect(status).toHaveTextContent('GitHub is reading it now. You can close this page. It goes on, and you find it here again.');
  await wait(5_100);
  expect(result).toHaveTextContent('The cover names them and the year, 2025/26, for the first nine months');
  expect(result).toHaveTextContent('The tables add upThe lines match the printed total in every county we could check, 20 of them');
  expect(result).toHaveTextContent(`421 figures read, ${CHANGES.length} changed`);

  await press(`See the ${CHANGES.length}`, result);
  const changes = box('What would change');
  expect(changes).toHaveTextContent('now KES 14,628,000,000');
  expect(changes).toHaveTextContent('new KES 14,928,000,000');
  expect(runs.asked).toHaveLength(1);
  await press('Put it on the site', result);
  const sure = screen.getByRole('dialog', { name: 'Put it on the site?' });
  expect(sure).toHaveTextContent(`${CHANGES.length} figures on the site will change. You can put the old ones back.`);
  await press('Put it on the site', sure);
  expect(mockAsk).toHaveBeenCalledWith('POST', '/admin/runs/stalled_projects', { kind: 'load', of: '00000000-0000-4000-8000-000000000001', file: body.sha256 });
  expect(status).toHaveTextContent('It hasn’t started yet.');
  for (let i = 0; i < 4; i++) await wait(5_100);
  expect(result).toHaveTextContent(`It is on the site${CHANGES.length} figures changed. The pages show them now.`);
  expect(within(result).getByRole('link', { name: 'Put the old figures back' })).toHaveAttribute('href', '/admin/data/run/stalled_projects');
  // The figures rest on it now.
  expect(within(result).queryByRole('button', { name: 'Throw it away' })).toBeNull();
});

test('what isn’t a PDF, is too big or comes in twos is stopped before anything is asked or sent', async () => {
  await open();
  await pick(pdf('PK a spreadsheet'));
  expect(screen.getByRole('alert')).toHaveTextContent('That isn’t a PDF. Nothing was added.');
  const big = pdf(GOOD);
  Object.defineProperty(big, 'size', { value: 64 * 1024 * 1024 + 1 });
  await pick(big);
  expect(screen.getByRole('alert')).toHaveTextContent('That file is bigger than 64 MB, and we can’t read one that big.');
  await pick(pdf(GOOD), pdf(GOOD));
  expect(screen.getByRole('alert')).toHaveTextContent('Add one report at a time.');
  expect(server.asked).toEqual([]); expect(MadeUpSend.all).toEqual([]);
});

test('a dropped file is taken like a chosen one', async () => {
  await open();
  fireEvent.drop(screen.getByText('Drop the PDF here').parentElement!, { dataTransfer: { files: [pdf(GOOD, 'dropped.pdf')] } });
  await reads();
  expect(box('Add one')).toHaveTextContent('dropped.pdf');
});

test('an address that isn’t the publisher’s is refused in the server’s words, and the file is kept', async () => {
  await open();
  await pick(pdf(GOOD));
  fireEvent.change(screen.getByLabelText('The report’s own address'), { target: { value: 'https://example.invalid/report.pdf' } });
  await press('Add it');
  expect(screen.getByLabelText('The report’s own address')).toHaveAccessibleDescription(/That isn’t a report’s own address on the Controller of Budget’s site/);
  expect(box('Add one')).toHaveTextContent('report.pdf'); expect(MadeUpSend.all).toEqual([]);
});

test.each([
  [0, 'The file didn’t get through. Look at your connection, then add it again.'], [403, 'The private place for reports didn’t take the file. Add it again.'],
])('a store that answers %s is said, and nothing is checked', async (status, words) => {
  await open();
  await add();
  await MadeUpSend.all[0].ends(status);
  expect(screen.getByText(words)).toBeInTheDocument();
  expect(server.asked).toEqual(['ask']); expect(runs.asked).toEqual([]);
});

test('a link that was used already is settled by what the server finds there', async () => {
  await open();
  await add();
  server.sent = true;
  await MadeUpSend.all[0].ends(412);
  expect(server.asked).toEqual(['ask', 'arrived']); expect(runs.asked).toHaveLength(1);
});

test('a file that changed on the way is said, and nothing is checked', async () => {
  await open();
  await add();
  const [file] = server.state.files;
  server.refuse.arrived = { status: 200, data: { ...file, state: 'refused', reason: { code: 'changed_on_the_way', text: 'What arrived isn’t the file you chose. Add it again.' } } };
  await MadeUpSend.all[0].ends(200);
  expect(screen.getByText('What arrived isn’t the file you chose. Add it again.')).toBeInTheDocument();
  expect(runs.asked).toEqual([]);
});

test('a file we wait for needs no address, is kept, and is never offered for the site', async () => {
  await open();
  await pick(pdf('%PDF-wanted'));
  expect(mockAsk).toHaveBeenCalledWith('POST', '/admin/reports', { sha256: WANTED[0], bytes: 11 });
  await MadeUpSend.all[0].ends(200);
  expect(box('Add one')).toHaveTextContent('We have it: the national report for 2024/25, the full year. It stays private until the fix reads it.');
  const waiting = box('Reports we’re waiting for');
  expect(waiting).toHaveTextContent('needs one more.'); expect(waiting).toHaveTextContent('We have it');
  expect(within(waiting).getAllByRole('link')).toHaveLength(1);
  expect(runs.asked).toEqual([]); expect(screen.queryByRole('button', { name: 'Put it on the site' })).toBeNull();
});

test.each([
  ['wrong_report', 'This isn’t the report its address says it is. The cover names another one.', 'We didn’t take it', false],
  ['tables_differ', 'The tables in this report don’t add up to their own totals, so we didn’t take it.', 'We didn’t take it', false],
  ['file_broken', 'That PDF is broken or not all there.', 'We didn’t take it', false],
  ['github_cut_off', 'GitHub stopped it.', 'We couldn’t check it', true],
])('a check that ends in %s says why, and only a passing trouble offers another try', async (code, text, title, again) => {
  finds(checked({ state: 'failed', result: null, load_until: null, reason: { code, text } }));
  await open();
  await addAndCheck();
  const result = box(CHECK);
  expect(result).toHaveTextContent(`${title}${text} Nothing on the site moved.`);
  expect(within(result).queryByRole('button', { name: 'Put it on the site' })).toBeNull();
  expect(!!within(result).queryByRole('button', { name: 'Check it again' })).toBe(again);
  expect(within(result).getByRole('button', { name: 'Throw it away' })).toBeEnabled();
});

test.each([
  [{ checked: 20, match: 12 }, 'Some tables don’t add upIn 12 of 20 counties the lines match the printed total. We can’t tell if the others were printed that way'],
  [{ checked: 0, match: 0 }, 'We couldn’t add up the tables'], [null, 'We couldn’t add up the tables'],
])('"The tables add up" only when they do: %j', async (tables, words) => {
  finds(checked({}, tables));
  await open();
  await addAndCheck();
  expect(box(CHECK)).toHaveTextContent(words); expect(box(CHECK)).not.toHaveTextContent('The tables add up');
});

test('nothing new means nothing to put on the site', async () => {
  const nothing = checked();
  finds({ ...nothing, load_until: null, result: { ...nothing.result!, would_change: 0, same: 421, changes: [], changes_total: 0 } });
  await open();
  await addAndCheck();
  expect(box(CHECK)).toHaveTextContent('421 figures read, none changedThere is nothing to put on the site');
  expect(within(box(CHECK)).getAllByRole('button').map(button => button.textContent)).toEqual(['Throw it away']);
});

test('throwing it away asks first, really deletes it, and brings the example back', async () => {
  await open();
  await addAndCheck();
  await press('Throw it away', box(CHECK));
  const sure = screen.getByRole('dialog', { name: 'Throw this report away?' });
  await press('Keep it', sure);
  expect(server.asked).toEqual(['ask', 'arrived']);
  await press('Throw it away', box(CHECK));
  server.refuse['throw-away'] = { status: 503, data: { code: 'store_silent', text: 'We can’t reach the private place for reports right now. Try again in a minute.' } };
  await press('Throw it away', screen.getByRole('dialog'));
  expect(within(box(CHECK)).getByRole('alert')).toHaveTextContent('We can’t reach the private place for reports right now.');
  await press('Throw it away', box(CHECK));
  await press('Throw it away', screen.getByRole('dialog'));
  expect(box(CHECK)).toHaveTextContent('It is thrown away. Nothing on the site moved.');
  expect(box(CHECK)).toHaveTextContent('An example of what you would see');
});

test('a page that was closed finds its check again, and asks for no second one', async () => {
  const view = await open();
  await add();
  await MadeUpSend.all[0].ends(200);
  view.unmount();
  await open();
  await wait(5_100); await wait(5_100);
  expect(within(box(CHECK)).getByRole('button', { name: 'Put it on the site' })).toBeEnabled();
  expect(runs.asked).toHaveLength(1);
});

test('one that was being sent when its page was closed can go on, or be chosen again', async () => {
  server.state = reports({ files: [added({ state: 'asked' })] });
  await open();
  expect(box('Add one')).toHaveTextContent('You began adding a report at 9:38 am.');
  await press('See if it arrived');
  expect(screen.getByRole('alert')).toHaveTextContent('The file hasn’t arrived yet.');
  server.sent = true;
  await press('See if it arrived');
  expect(runs.asked).toHaveLength(1);
});

test('a check older than an hour has to be made again', async () => {
  await open();
  await addAndCheck();
  await wait(61 * 60_000);
  const result = box(CHECK);
  expect(within(result).queryByRole('button', { name: 'Put it on the site' })).toBeNull();
  expect(within(result).getByRole('button', { name: 'Check it again' })).toHaveAccessibleDescription('We checked it more than an hour ago, and the site may have moved since.');
  await press('Check it again', result);
  expect(runs.asked.map(one => one.kind)).toEqual(['try', 'try']);
});

test('what is in the way is said on the button, and a refusal in the server’s words', async () => {
  server.state = reports({ files: [added()] });
  runs.places.stalled_projects = { why_not: { code: 'night_soon', text: 'The night’s load starts soon.' } };
  const view = await open();
  const check = within(box(CHECK)).getByRole('button', { name: 'Check it' });
  expect(check).toBeDisabled(); expect(check).toHaveAccessibleDescription('The night’s load starts soon.');
  view.unmount();
  runs.places.stalled_projects = { can_run: false };
  await open();
  expect(within(box(CHECK)).getByRole('button', { name: 'Check it' })).toHaveAccessibleDescription('Nothing can be started from here yet. The server has no key for GitHub.');
});

test('without the store the page opens, says so, and takes nothing', async () => {
  server.state = reports({ why_not: { code: 'no_store', text: 'The private place for reports isn’t set up yet, so nothing can be added.' } });
  await open();
  const choose = screen.getByRole('button', { name: 'Choose a file' });
  expect(choose).toBeDisabled(); expect(choose).toHaveAccessibleDescription('The private place for reports isn’t set up yet, so nothing can be added.');
  fireEvent.drop(screen.getByText('Drop the PDF here').parentElement!, { dataTransfer: { files: [pdf(GOOD)] } });
  await reads();
  expect(box('Add one')).not.toHaveTextContent('report.pdf');
  expect(box('Reports we’re waiting for')).toHaveTextContent('National report, 2024/25');
});

test('a source that keeps missing is listed with its page, and says when it takes no file', async () => {
  server.state = reports({ waiting: [...waitingFor(), missing('stalled_projects', true), missing('counties_budget', false, 5)] });
  await open();
  const waiting = box('Reports we’re waiting for');
  expect(waiting).toHaveTextContent('needs the first two.');
  expect(waiting).toHaveTextContent('Stalled projectsController of Budget. It missed 4 of the last seven nights.Open');
  expect(waiting).toHaveTextContent('County budgetsController of Budget. It missed 5 of the last seven nights. We can’t take a file for it yet.');
});

test('with both files here and nothing missing it doesn’t ask for more', async () => {
  server.state = reports({ waiting: waitingFor(true, true) });
  await open();
  expect(box('Reports we’re waiting for')).toHaveTextContent('We have both files the fix for national spending needs.');
  expect(within(box('Reports we’re waiting for')).queryAllByRole('link')).toEqual([]);
});

test('when a source can take the file next, it goes on with that one', async () => {
  server.state = reports({ files: [added({ uses: [{ source: 'stalled_projects', ready: true, loaded: true }, { source: 'counties_budget', ready: true, loaded: false }], run: { id: 'r', source: 'stalled_projects' } })] });
  const load = { ...checked({ kind: 'load', id: 'r', pages_refreshed: true, load_until: null }) };
  const real = mockAsk.getMockImplementation()!;
  mockAsk.mockImplementation(async (method: string, path: string, body: never) => path === '/admin/runs/run/r' ? { data: load } : real(method, path, body));
  await open();
  await press('Go on with County budgets');
  await press('Check it');
  expect(runs.asked).toEqual([{ source: 'counties_budget', kind: 'try' }]);
});

test('when our server can’t be read it says so, and offers to try again', async () => {
  mockAsk.mockRejectedValue(new Error('down'));
  await open(); await wait(50);
  expect(screen.getByText(/which reports we are waiting for/)).toBeInTheDocument();
  expect(screen.queryByText('Drop the PDF here')).toBeNull();
});

test('a broken answer is never shown as a good one', () => {
  expect(readReports(reports())).toEqual(reports()); expect(readFile(added())).toEqual(added());
  for (const change of [{ state: 'loaded' }, { kind: 'x' }, { part: 'Q9' }, { address: 'javascript:alert(1)' }, { wanted: 1 }, { uses: null }, { run: 'x' }]) expect(() => readFile({ ...added(), ...change })).toThrow();
  for (const change of [{ why_not: undefined }, { most_bytes: -1 }, { waiting: null }, { switched_off: undefined }, { uses: [{}] }]) expect(() => readReports({ ...reports(), ...change })).toThrow();
  expect(takesFile(undefined, 'stalled_projects')).toBe(false); expect(takesFile(reports(), 'counties_budget')).toBe(false); expect(takesFile(reports(), 'national_budget')).toBe(true);
});

test('the run page loads a handed-in report with the same file', async () => {
  const mine = checked({ load_until: '2027-01-01T16:36:00Z' });
  mockAsk.mockImplementation(async (method: string, path: string) => ({ data: method === 'GET' && !path.includes('/run/') ? place('stalled_projects', { last: mine }) : { ...mine, kind: 'load', state: 'asked', over: false, result: null } }));
  render(<QueryClientProvider client={new QueryClient()}><RunPage /></QueryClientProvider>);
  await wait(20);
  await press('Load it', box('What you get back'));
  await press('Load it', screen.getByRole('dialog'));
  expect(mockAsk).toHaveBeenCalledWith('POST', '/admin/runs/stalled_projects', { kind: 'load', of: mine.id, file: 'a'.repeat(64) });
});
