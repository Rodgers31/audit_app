import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { CHANGES, MadeUpRuns, found, place, run } from '@/browser-fixtures/admin-redesign/runs';
import RunPage from '@/app/admin/data/run/[source]/page';
import OldRun from '@/app/admin/etl/page';
import OldCommand from '@/app/admin/etl/commands/[commandId]/page';
import { amount, readRun, readRunPlace, whyRefused, type Run, type RunPlace } from '@/lib/admin/runs';
import { sourceLabel } from '@/lib/admin/sourceLabels';

let mockSource = 'counties_budget', mockAdmin = true;
const mockRedirect = jest.fn(), mockAsk = jest.fn();
jest.mock('next/navigation', () => ({
  useParams: () => ({ source: mockSource }), usePathname: () => '/admin/data', useRouter: () => ({ replace: jest.fn() }),
  notFound: () => { throw new Error('NOT_FOUND'); }, redirect: (to: string) => mockRedirect(to),
}));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: {
  get: (path: string) => mockAsk('GET', path), post: (path: string, body: unknown) => mockAsk('POST', path, body), put: (path: string, body: unknown) => mockAsk('PUT', path, body),
} }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: mockAdmin, isLoading: false }) }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'admin-one' } }) }));

const NOW = new Date('2027-01-01T15:41:00Z');
const FIFTEEN = ['audits', 'counties_budget', 'county_officials', 'debt_timeline', 'economic_indicators', 'fiscal_summary', 'imf_weo', 'learning_hub',
  'national_budget', 'national_debt', 'national_gdp', 'pending_bills', 'population', 'revenue_by_source', 'stalled_projects'];
let server: MadeUpRuns;
beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  jest.clearAllMocks();
  mockSource = 'counties_budget'; mockAdmin = true;
  server = new MadeUpRuns(() => Date.now());
  mockAsk.mockImplementation(async (method: string, path: string, body: never) => {
    const { status, data } = server.ask(method, path, body);
    if (status >= 400) throw Object.assign(new Error('refused'), { response: { status, data } });
    return { data };
  });
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterEach(() => jest.useRealTimers());
const wait = (ms = 0) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
async function open(more: Partial<RunPlace> = {}) {
  server.places[mockSource] = { ...server.places[mockSource], ...more };
  const view = render(<QueryClientProvider client={new QueryClient()}><RunPage /></QueryClientProvider>);
  await wait(10);
  return view;
}
const start = () => screen.getByRole('button', { name: 'Start' });
const posts = () => mockAsk.mock.calls.filter(([method]) => method === 'POST');
const slip = () => screen.getByRole('region', { name: 'What you get back' });
const clickStart = async () => { fireEvent.click(start()); await wait(10); };

test('"Try it first" is chosen, the facts are the server’s, and nothing is asked for until Start', async () => {
  await open();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Run county budgets now');
  expect(screen.getByRole('radio', { name: /Try it first/ })).toBeChecked();
  expect(screen.getByText('2 to 9 minutes')).toBeInTheDocument();
  expect(screen.getByText(/^\d+(:\d\d)? [ap]m\. This won’t delay it$/)).toBeInTheDocument();
  expect(within(slip()).getByText('Not tried yet')).toBeInTheDocument();
  // No number is shown for a run that never was.
  expect(slip().textContent).not.toMatch(/\d/);
  expect(screen.queryByText(/An example/)).not.toBeInTheDocument();
  expect(posts()).toEqual([]);
});

test('it says "started" only when GitHub does, and shows each figure that would change', async () => {
  await open();
  await clickStart();
  expect(posts()).toEqual([['POST', '/admin/runs/counties_budget', { kind: 'try' }]]);
  expect(screen.getByRole('status')).toHaveTextContent('GitHub has our request. It hasn’t started yet.');
  expect(slip()).toHaveTextContent(/Asked at/); expect(slip()).not.toHaveTextContent(/Started/);
  expect(start()).toBeDisabled();
  await wait(5_100);
  expect(slip()).toHaveTextContent(/Started at/);
  expect(screen.getByRole('status')).toHaveTextContent('GitHub is reading it now.');
  await wait(5_100);
  expect(slip()).toHaveTextContent(/Tried at/);
  expect(screen.getByRole('status')).toHaveTextContent(`${CHANGES.length} figures we hold would change.`);
  const changes = screen.getByRole('region', { name: 'What would change' });
  expect(within(changes).getAllByRole('listitem')).toHaveLength(20);
  expect(within(changes).getAllByRole('listitem')[0]).toHaveTextContent('now KES 14,628,000,000→new KES 14,928,000,000');
  fireEvent.click(within(changes).getByRole('button', { name: `Show ${CHANGES.length}` }));
  expect(within(changes).getAllByRole('listitem')).toHaveLength(CHANGES.length);
  // Nothing more can come of it, so nobody is asked again.
  const asked = mockAsk.mock.calls.length;
  await wait(60_000);
  expect(mockAsk.mock.calls.slice(asked).filter(([, path]) => path.startsWith('/admin/runs/run/'))).toEqual([]);
});

test('"Load it" asks first, with the number that will change, and loads that very try', async () => {
  await open({ last: found('counties_budget') });
  fireEvent.click(within(slip()).getByRole('button', { name: 'Load it' }));
  const dialog = screen.getByRole('dialog', { name: 'Load County budgets for real?' });
  expect(dialog).toHaveTextContent(`${CHANGES.length} figures we hold will change. What readers see doesn’t change.`);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await wait(10);
  expect(posts()).toEqual([]);
  fireEvent.click(within(slip()).getByRole('button', { name: 'Load it' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Load it' }));
  await wait(10);
  expect(posts()).toEqual([['POST', '/admin/runs/counties_budget', { kind: 'load', of: found('counties_budget').id }]]);
  await wait(10_200);
  expect(screen.getByRole('status')).toHaveTextContent(`${CHANGES.length} figures we hold changed. What readers see didn’t change.`);
  await wait(5_100);
  expect(screen.getByRole('status')).toHaveTextContent(`${CHANGES.length} figures we hold changed. What readers see didn’t change.`);
  expect(screen.getByRole('region', { name: 'What changed' })).toBeInTheDocument();
});

test.each([
  ['county_officials', 'figures on the site will change. You can', 'figures changed. The pages show them now.'],
  ['fiscal_summary', 'figures we hold will change. Only the quiz’s debt question changes for readers.', 'figures we hold changed. Only the quiz’s debt question changed for readers.'],
  ['national_budget', 'figures we hold will change. What readers see doesn’t change.', 'figures we hold changed. What readers see didn’t change.'],
  ['national_gdp', 'figures we hold will change. What readers see doesn’t change.', 'figures we hold changed. What readers see didn’t change.'],
])('a load of %s says only what it does to the pages', async (source, before, after) => {
  mockSource = source;
  await open({ can_load: true, can_run: true, why_not: null, last: found(source) });
  fireEvent.click(within(slip()).getByRole('button', { name: 'Load it' }));
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveTextContent(before);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Load it' }));
  for (let i = 0; i < 4; i++) await wait(5_100);
  expect(screen.getByRole('status')).toHaveTextContent(after);
});

test('with part of the report refused, no change never reads as an unchanged report', async () => {
  const { result, ...rest } = run('counties_budget');
  await open({ last: { ...rest, result: { ...result!, same: null, refused: 3 } } });
  expect(screen.getByRole('status')).toHaveTextContent('We refused part of the report. Nothing in the rest of it would change, so there is nothing to load.');
  expect(slip()).toHaveTextContent(/Refused\s*3/);
  expect(document.body).not.toHaveTextContent(/hasn’t changed|Nothing new/);
});

test('and with something to change it says that part of it was refused', async () => {
  const last = found('counties_budget');
  await open({ last: { ...last, result: { ...last.result!, same: null, refused: 3 } } });
  expect(screen.getByRole('status')).toHaveTextContent(`${CHANGES.length} figures we hold would change. We refused part of the report.`);
  expect(within(slip()).getByRole('button', { name: 'Load it' })).toBeEnabled();
});

/* ── Putting the old ones back ── */

const LOADED = { run: '00000000-0000-4000-8000-000000000009', loaded_at: '2027-01-01T15:20:00Z', figures: 31, why_not: null };
const way = () => screen.getByRole('region', { name: 'Put the old figures back' });
const putBack = () => screen.getByRole('dialog', { name: 'Put the old figures of County budgets back?' });

test('the question before a load says that the old ones can be put back', async () => {
  await open({ last: found('counties_budget') });
  fireEvent.click(within(slip()).getByRole('button', { name: 'Load it' }));
  expect(screen.getByRole('dialog')).toHaveTextContent(`${CHANGES.length} figures we hold will change. What readers see doesn’t change. You can put the old ones back.`);
});

test('and doesn’t for one of the last two the night reads, where it wouldn’t be true', async () => {
  await open({ last: found('counties_budget'), nightly: { on: true, changed_at: null, can_switch: false } });
  fireEvent.click(within(slip()).getByRole('button', { name: 'Load it' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('will change.');
  expect(screen.getByRole('dialog')).not.toHaveTextContent(/put the old ones back/i);
});

test('without a load from here there is nothing to put back', async () => {
  await open({ last: found('counties_budget') });
  expect(screen.queryByRole('region', { name: 'Put the old figures back' })).not.toBeInTheDocument();
});

test('it says what that does to the night before you agree, then puts them back', async () => {
  await open({ back: LOADED });
  expect(way()).toHaveTextContent(/The load at \d+:20 [ap]m changed 31 figures\./);
  fireEvent.click(within(way()).getByRole('button', { name: 'Put them back' }));
  expect(putBack()).toHaveTextContent('31 figures we hold go back to what they were before that load. The next night would load the new ones again, so we also stop reading this source every night. You can turn that on again later.');
  fireEvent.click(within(putBack()).getByRole('button', { name: 'Cancel' }));
  await wait(10);
  expect(posts()).toEqual([]);
  fireEvent.click(within(way()).getByRole('button', { name: 'Put them back' }));
  fireEvent.click(within(putBack()).getByRole('button', { name: 'Put them back' }));
  await wait(10);
  expect(posts()).toEqual([['POST', '/admin/runs/counties_budget', { kind: 'put_back', of: LOADED.run }]]);
  expect(screen.getByRole('status')).toHaveTextContent('GitHub has our request. It hasn’t started yet.');
  expect(within(way()).getByRole('button')).toBeDisabled();
  await wait(5_100);
  expect(screen.getByRole('status')).toHaveTextContent('GitHub is putting them back now.');
  await wait(10_200);
  expect(slip()).toHaveTextContent(/Put back at/); expect(slip()).toHaveTextContent(/Figures put back\s*31/);
  expect(slip()).not.toHaveTextContent(/Refused|Figures read/);
  expect(screen.getByRole('status')).toHaveTextContent('31 figures are what they were before that load. What readers see didn’t change. This source isn’t read every night any more.');
  expect(screen.getByRole('region', { name: 'What changed' })).toHaveTextContent('The figure before, and the figure now.');
  expect(screen.queryByRole('region', { name: 'Put the old figures back' })).not.toBeInTheDocument();
});

test.each<[string, Partial<RunPlace>, string]>([
  ['off already', { nightly: { on: false, changed_at: null, can_switch: true } }, 'This source isn’t read every night, so they stay.'],
  ['never read by the night', { nightly: null }, 'The night doesn’t read this source, so they stay.'],
])('one that is %s says that and nothing about switching', async (_, more, words) => {
  await open({ back: LOADED, ...more });
  fireEvent.click(within(way()).getByRole('button', { name: 'Put them back' }));
  expect(putBack()).toHaveTextContent(words); expect(putBack()).not.toHaveTextContent(/we also stop/);
});

test('when they have changed again since, the button is off and says why', async () => {
  const text = 'The figures have changed again since that load, so the old ones can’t be put back.';
  await open({ back: { ...LOADED, why_not: { code: 'changed_since', text } } });
  expect(within(way()).getByRole('button', { name: 'Put them back' })).toBeDisabled();
  expect(within(way()).getByRole('button')).toHaveAccessibleDescription(text);
});

test('without the key it isn’t offered', async () => {
  await open({ back: LOADED, can_run: false });
  expect(screen.queryByRole('region', { name: 'Put the old figures back' })).not.toBeInTheDocument();
});

test('one that fails says why, and doesn’t say they went back', async () => {
  const last = run('counties_budget', { kind: 'put_back', state: 'failed', result: null, reason: { code: 'changed_since', text: 'The figures have changed again since that load, so the old ones can’t be put back.' } });
  await open({ last });
  expect(screen.getByRole('status')).toHaveTextContent(/^The figures have changed again/);
  expect(slip()).toHaveTextContent('Failed'); expect(slip()).not.toHaveTextContent('Put back at');
});

test.each<[string, Partial<Run>, string]>([
  ['no try', {}, 'Nothing would change, so there is nothing to load.'],
  ['a try that is too old', { ...found('x'), load_until: '2027-01-01T15:40:59Z' }, 'Try it first, then you can load it.'],
  ['a try that can’t tell', { result: { ...run('x').result!, would_change: null, changes_total: null, cant_tell: 'We can’t tell what would change for this one.' } }, 'We can’t tell what would change for this one.'],
])('"Load it" stays off after %s, and says why', async (_, last, why) => {
  await open({ last: { ...run('counties_budget'), ...last, source: 'counties_budget' } });
  fireEvent.click(screen.getByRole('radio', { name: /Load it/ }));
  expect(start()).toBeDisabled();
  expect(start()).toHaveAccessibleDescription(why);
  expect(within(slip()).queryByRole('button', { name: 'Load it' })).not.toBeInTheDocument();
});

test('the hour runs out while the page is open', async () => {
  await open({ last: found('counties_budget', { load_until: '2027-01-01T15:42:00Z' }) });
  expect(within(slip()).getByRole('button', { name: 'Load it' })).toBeEnabled();
  await wait(75_000);
  expect(within(slip()).queryByRole('button', { name: 'Load it' })).not.toBeInTheDocument();
});

test.each([
  ['github_billing_lock', 'GitHub locked the account over billing.'], ['github_no_start', 'GitHub never started it.'],
])('nothing started in two minutes (%s): it says so, and why', async (code, text) => {
  server.steps = () => [{}, { state: 'not_started', over: true, reason: { code, text } }];
  await open(); await clickStart(); await wait(5_100);
  expect(slip()).toHaveTextContent(/Didn’t start/i);
  expect(screen.getByRole('status')).toHaveTextContent(`${text} Nothing on the site moved.`);
  expect(document.body).not.toHaveTextContent(/Started at/);
  expect(start()).toBeEnabled();
});

test('a run that fails says why, with the way to GitHub, and a failed load never says that nothing moved', async () => {
  const failed = { state: 'failed' as const, result: null, reason: { code: 'took_too_long', text: 'It took too long. We stopped after 10 minutes.' } };
  const view = await open({ last: run('counties_budget', failed) });
  expect(screen.getByRole('status')).toHaveTextContent('It took too long. We stopped after 10 minutes. Nothing on the site moved.');
  expect(screen.getByRole('link', { name: /Open on GitHub/ })).toHaveAttribute('href', expect.stringContaining('https://github.com/'));
  view.unmount();
  await open({ last: run('counties_budget', { ...failed, kind: 'load' }) });
  expect(screen.getByRole('status')).not.toHaveTextContent('Nothing on the site moved');
});

test('a page that was closed halfway finds its run again, whoever started it', async () => {
  const usual = server.steps;
  server.steps = given => { const [, started, done] = usual(given); return [{}, started, {}, done]; };
  const first = await open();
  await clickStart(); await wait(5_100);
  first.unmount();
  await open();
  expect(slip()).toHaveTextContent(/Started at/);
  expect(start()).toBeDisabled();
  await wait(5_100);
  expect(slip()).toHaveTextContent(/Tried at/);
});

test('without the key there is no button, and the page says what is missing', async () => {
  await open({ can_run: false });
  expect(screen.queryByRole('button', { name: 'Start' })).not.toBeInTheDocument();
  expect(screen.queryByText(/This won’t delay it/)).not.toBeInTheDocument();
  expect(screen.getByText(/Nothing can be started from here yet\. The server has no key for GitHub\./)).toBeInTheDocument();
});

test.each([['night_soon', 'Tonight’s load starts soon, and this would delay it. Try again after it.'], ['busy', 'Another load is still going.']])('what is in the way (%s) turns Start off, says so, and passes by itself', async (code, text) => {
  await open({ why_not: { code, text } });
  expect(start()).toBeDisabled();
  expect(start()).toHaveAccessibleDescription(text);
  expect(screen.queryAllByText(/This won’t delay it/)).toHaveLength(code === 'night_soon' ? 0 : 1);
  server.places.counties_budget = { why_not: null };
  await wait(31_000);
  expect(start()).toBeEnabled();
});

test('two clicks at once ask once', async () => {
  await open();
  fireEvent.click(start()); fireEvent.click(start());
  await wait(10);
  expect(posts()).toHaveLength(1);
});

test('the other admin was first: the server’s sentence, and nothing says it started', async () => {
  await open();
  mockAsk.mockImplementationOnce(async () => { throw { response: { status: 409, data: { code: 'busy', text: 'Another load is still going.' } } }; });
  await clickStart();
  expect(screen.getByRole('alert')).toHaveTextContent('Another load is still going.');
  expect(within(slip()).getByText('Not tried yet')).toBeInTheDocument();
});

test('an answer that is lost isn’t called a start, or a failure', async () => {
  await open();
  mockAsk.mockImplementationOnce(async () => { throw new Error('Network Error at 10.0.0.1'); });
  await clickStart();
  expect(screen.getByRole('alert')).toHaveTextContent('We can’t reach the server, so we don’t know if it started.');
  expect(document.body).not.toHaveTextContent('10.0.0.1');
});

test('when the server can’t be read, there is no button and no number', async () => {
  mockAsk.mockRejectedValue(new Error('down'));
  await open(); await wait(2_000);
  expect(screen.getByText(/so we don’t know if it can be run now/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Start' })).not.toBeInTheDocument();
});

test.each([...FIFTEEN, 'opendata', 'cra'])('%s can be tried from its page', async source => {
  mockSource = source;
  await open(); await clickStart(); await wait(10_200);
  expect(server.asked).toEqual([{ source, kind: 'try' }]);
  expect(screen.getByText(sourceLabel(source), { selector: 'dd, dd *' })).toBeInTheDocument();
  expect(slip()).toHaveTextContent(/Tried at/);
});

test.each(['county_borrowing', 'nothing', '../users', 'constructor'])('%s has no run page', async source => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  mockSource = source;
  await expect(open()).rejects.toThrow('NOT_FOUND');
  expect(mockAsk).not.toHaveBeenCalled();
});

test('somebody who isn’t an admin asks for nothing', async () => {
  mockAdmin = false;
  await open();
  expect(mockAsk).not.toHaveBeenCalled();
});

test('the old run pages lead on, and nothing of them is left', () => {
  OldRun(); OldCommand();
  expect(mockRedirect.mock.calls).toEqual([['/admin/data'], ['/admin/settings/history']]);
  const old = join(__dirname, '../../../app/admin/etl');
  expect(readdirSync(old).sort()).toEqual(['commands', 'page.tsx']);
  expect(existsSync(join(__dirname, '../../../lib/admin/etlDispatch.ts'))).toBe(false);
});

describe('the reader', () => {
  test('takes the answers as they are', () => {
    for (const one of [run('cra'), found('cra'), { ...found('cra'), result: { ...found('cra').result!, report: null } }]) expect(readRun(one)).toEqual(one);
    expect(readRunPlace(place('opendata'))).toEqual(place('opendata'));
  });
  const good = found('cra');
  test.each<[string, unknown]>([
    ['nothing', null], ['a state nobody knows', { ...good, state: 'running' }], ['a finished run without its result', { ...good, result: null }],
    ['a result before the end', { ...good, state: 'started' }], ['a number left out without its reason', { ...good, result: { ...good.result!, would_change: null } }],
    ['a minus', { ...good, result: { ...good.result!, read: -1 } }], ['a link elsewhere', { ...good, record_url: 'https://github.com.example.invalid/' }],
    ['a script for a link', { ...good, record_url: 'javascript:alert(1)' }], ['a time that is none', { ...good, asked_at: 'today' }], ['"over" in words', { ...good, over: 'true' }],
  ])('refuses %s', (_, given) => expect(() => readRun(given)).toThrow(/^Invalid admin/));

  test.each([
    ['14928000000', 'KES', 'KES 14,928,000,000'], ['12.50', 'KES billion', 'KES 12.5 billion'], ['-3.10', 'percent', '-3.1%'], ['47', 'people', '47 people'],
    ['0', 'KES', 'KES 0'], ['A name', null, 'A name'], [null, 'KES', 'nothing'], ['1500.25', 'USD million', 'USD 1,500.25 million'],
  ])('%s in %s reads %s', (value, unit, words) => expect(amount(value, unit)?.replace('\u00a0', ' ')).toBe(words));

  test('the money is never left behind at the end of a line', () => expect(amount('14928000000', 'KES')).toBe('KES\u00a014,928,000,000'));

  test('only a refusal in the server’s own words is passed on', () => {
    const given = (status: number, data: unknown) => whyRefused({ response: { status, data } });
    expect(given(409, { text: 'Another load is still going.' })).toBe('Another load is still going.');
    for (const other of [given(500, { text: 'Traceback' }), given(409, { detail: 'x' }), whyRefused(new Error('x')), whyRefused(null)]) expect(other).toBeNull();
  });
});
