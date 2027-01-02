import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DECEMBER, NEEDS_A_LOOK, SOURCES, source } from '@/browser-fixtures/admin-redesign/data';
import { NOTHING, out } from '@/browser-fixtures/admin-redesign/newReports';
import Data from '@/app/admin/data/page';
import OneSource from '@/app/admin/data/sources/[source]/page';
import OneNight from '@/app/admin/data/nights/[night]/page';
import NeedsALook from '@/app/admin/data/needs-a-look/page';
import OldLink from '@/app/admin/ingestion/[jobId]/page';
import { RecordDetails } from '@/app/admin/data/Record';
import type { Night } from '@/components/admin/kit/types';
import api from '@/lib/api/axios';
import { parseIngestionJob } from '@/lib/admin/ingestion';
import { oneSite, readNeedsLook, readSource, readSources, usualTime, whatHappenedNext, notLoaded } from '@/lib/admin/sources';

let mockParams: Record<string, string> = {};
const mockReplace = jest.fn();
jest.mock('next/navigation', () => ({
  useParams: () => mockParams, useRouter: () => ({ replace: mockReplace }), usePathname: () => '/admin/data',
  notFound: () => { throw new Error('NOT_FOUND'); },
}));
let mockAdmin = true;
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: mockAdmin, isLoading: false }) }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'admin-one' } }) }));
const get = api.get as jest.Mock;

const refuse = (status: number) => Object.assign(new Error('refused'), { response: { status, data: { detail: 'PRIVATE' } } });
/** Answers by address. A function answers each time; an address left out is a 404. */
function serve(more: Record<string, unknown> = {}) {
  const answers: Record<string, unknown> = {
    '/admin/nights': { nights: DECEMBER, next_due_at: '2027-01-02T02:00:00Z', github: 'ok', github_asked_at: '2027-01-01T13:00:00Z' },
    ...Object.fromEntries(DECEMBER.map(night => [`/admin/nights/${night.night}`, night])),
    '/admin/sources': SOURCES, '/admin/sources/needs-a-look': NEEDS_A_LOOK, ...more,
  };
  get.mockImplementation(async (path: string) => {
    const answer = answers[path];
    if (answer === undefined) throw refuse(404);
    if (answer instanceof Error) throw answer;
    return { data: answer };
  });
}
function open(page: React.ReactNode, params: Record<string, string> = {}) {
  mockParams = params;
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } });
  return render(<QueryClientProvider client={client}>{page}</QueryClientProvider>);
}
beforeEach(() => { jest.clearAllMocks(); mockAdmin = true; serve(); });
const night = (date: string) => DECEMBER.find(one => one.night === date)!;
const box = (name: string) => screen.findByRole('region', { name });

/* ── Data ── */

test('every source and every night has its own row, mark and link', async () => {
  open(<Data />);
  const table = await screen.findByRole('table', { name: 'The last 14 nights' });
  const rows = within(table).getAllByRole('row').slice(1);
  expect(rows.map(row => within(row).getByRole('rowheader').textContent)).toEqual([
    'County budgetsController of Budget', 'Unpaid billsController of Budget', 'National spendingController of Budget', 'Stalled projectsController of Budget',
    'Auditor-General’s findingsAuditor-General', 'Yearly budget totalsNational Treasury', 'Who Kenya owesNational Treasury', 'Debt over the yearsCentral Bank',
    'Taxes by typeRevenue Authority', 'Prices and jobsCentral Bank, World Bank', 'Size of the economyWorld Bank', 'ForecastsIMF', 'PopulationKNBS, World Bank',
    'GovernorsCouncil of Governors', 'Learn pagesOurs']);
  const marks = within(rows[0]).getAllByRole('link').slice(1);
  expect(marks).toHaveLength(14);
  // The drawing's own row for county budgets, 18 to 31 December.
  expect(marks.map(mark => mark.querySelector('svg')!.dataset.mark![0]).join('')).toBe('dddffdddfdlfdn');
  expect(marks[11]).toHaveAttribute('href', '/admin/data/nights/2026-12-30');
  expect(await within(rows[0]).findByText('Yearly county report, 2025/26')).toBeInTheDocument();
});

test('the misses line is worked out, and is there only when one site is behind most of them', async () => {
  expect(oneSite(DECEMBER)).toEqual({ publisher: 'Controller of Budget', from: 19, of: 37, slowAndHuman: false });
  open(<Data />);
  const line = await box('Where the misses came from');
  expect(line).toHaveTextContent(/^19 of 37misses since \d+ December came from one site, the Controller of Budget’s\.$/);
  const few: Night[] = [night('2026-12-29')];
  expect(oneSite(few)).toMatchObject({ from: 4, of: 5 });
  expect(oneSite([{ ...few[0], sources: few[0].sources.filter(row => row.source !== 'fiscal_summary') }])).toBeNull();
  // Three of six is half. Three of seven is not.
  const row = (source: string) => ({ source, state: 'failed' as const, started_at: null, finished_at: null, minutes: null, reason: null, job_id: null });
  const some = (names: string[]) => [{ ...few[0], sources: names.map(row) }];
  const half = ['pending_bills', 'counties_budget', 'national_budget', 'audits', 'national_gdp', 'economic_indicators'];
  expect(oneSite(some(half))).toMatchObject({ from: 3, of: 6 });
  expect(oneSite(some([...half, 'population']))).toBeNull();
  // A night that didn't start is nobody's miss.
  expect(oneSite([night('2027-01-01')])).toBeNull();
});

/** A newer report of each kind than ours, that their site keeps from us */
const county = out({ kind: 'county', name: 'The counties’ report, first 3 months of 2026/27' }), national = out({ id: '5b0c9c1e-58a3-4a53-9d05-0f8b6d1f7e77', kind: 'national' });
const news = (...those: object[]) => ({ '/admin/new-reports': { ...NOTHING, count: those.length, out: those } });

test('the way to add a report shows only while a newer one than ours is kept from us', async () => {
  const words = 'You can open the report in your browser, save it, and add it here.';
  serve(news(county));
  const view = open(<Data />);
  const line = await box('Where the misses came from');
  expect(await within(line).findByRole('link', { name: 'Add a report' })).toHaveAttribute('href', '/admin/data/new-reports#add');
  expect(line).toHaveTextContent(words);
  view.unmount();
  // The newest is the one we hold. Adding it again would do nothing.
  serve(news());
  open(<Data />);
  await waitFor(() => expect(get).toHaveBeenCalledWith('/admin/new-reports', expect.anything()));
  await screen.findByRole('table');
  expect(screen.queryByRole('link', { name: 'Add a report' })).toBeNull(); expect(document.body).not.toHaveTextContent(words);
});

test('a source offers it only for its own kind of report, and leads to the new reports', async () => {
  const words = 'You can hand us the report. Open it in your own browser, save it, then add it here. It goes through the same checks as the nightly load.';
  for (const [name, those, offers] of [
    ['counties_budget', [county], true], ['pending_bills', [county], true], ['stalled_projects', [county], true], ['national_budget', [county], false], ['national_budget', [national], true],
    ['counties_budget', [national], false], ['counties_budget', [], false], ['imf_weo', [county, national], false],
  ] as const) {
    serve({ ...news(...those), [`/admin/sources/${name}`]: { ...source('counties_budget'), source: name } });
    const view = open(<OneSource />, { source: name });
    const missing = await box('If it keeps missing');
    if (offers) await waitFor(() => expect(missing).toHaveTextContent(words));
    else { await act(async () => { await new Promise(done => setTimeout(done, 30)); }); expect(missing).not.toHaveTextContent('hand us'); }
    expect(within(missing).queryByRole('link', { name: 'Add this report' })?.getAttribute('href')).toBe(offers ? '/admin/data/new-reports#add' : undefined);
    expect(screen.queryAllByRole('link', { name: 'New reports' }).some(link => link.getAttribute('href') === '/admin/data/new-reports' && !link.closest('nav'))).toBe(name !== 'imf_weo');
    view.unmount();
  }
});

test('when nobody can say which reports are out, both pages still show, and ask once', async () => {
  serve({ '/admin/sources/counties_budget': source('counties_budget') });
  for (const [page, name] of [[<Data key='data' />, 'The last 14 nights'], [<OneSource key='source' />, 'If it keeps missing']] as const) {
    jest.clearAllMocks();
    const view = open(page, { source: 'counties_budget' });
    expect(await box(name)).toBeInTheDocument();
    await act(async () => { await new Promise(done => setTimeout(done, 100)); });
    expect(await box(name)).not.toHaveTextContent('hand us');
    expect(get.mock.calls.filter(([path]) => path === '/admin/new-reports')).toHaveLength(1);
    view.unmount();
  }
});

test('a report we can’t read says so, and the nights still show', async () => {
  serve({ '/admin/sources': refuse(500) });
  open(<Data />);
  expect(await screen.findAllByText('We can’t tell right now', undefined, { timeout: 3000 })).toHaveLength(15);
  expect(screen.getByRole('table')).toBeInTheDocument();
  expect(screen.queryByText(/PRIVATE/)).not.toBeInTheDocument();
});

test('no answer about the nights is never shown as empty nights', async () => {
  serve({ '/admin/nights': refuse(500) });
  open(<Data />);
  expect(await screen.findByRole('alert', undefined, { timeout: 3000 })).toHaveTextContent('we don’t know how the nights went');
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  serve(); fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('table')).toBeInTheDocument();
});

test('the time of day is the one most nights have, in the reader’s own time', () => {
  expect(usualTime(DECEMBER, 'America/Chicago')).toBe('8 pm');
  expect(usualTime(DECEMBER, 'Africa/Nairobi')).toBe('5 am');
  expect(usualTime(DECEMBER, 'Asia/Kolkata')).toBe('7:30 am');
});

test('nobody but an admin asks the server for anything', async () => {
  mockAdmin = false; open(<Data />); await act(async () => {});
  expect(get).not.toHaveBeenCalled();
});

/* ── One source ── */

test('one source shows how long each night took, what we hold, and why it missed', async () => {
  serve({ '/admin/sources/counties_budget': source('counties_budget') });
  open(<OneSource />, { source: 'counties_budget' });
  const missed = await box('Why it missed');
  expect(within(missed).getAllByRole('listitem').map(item => item.textContent!.replace(/^\d+ December/, ''))).toEqual([
    'It took too long. We stopped after 10 minutes.', 'Their site asked us to prove we are human, so we left.', 'We found no county report on their page.',
    'The new figures didn’t match a checked report, so we kept the old ones.', 'The new figures didn’t match a checked report, so we kept the old ones.']);
  const chart = await box('How long it took each night');
  expect(chart).toHaveTextContent('We stop at 10 minutes');
  expect(within(chart).getAllByText(/^\d+ (December|January): /)).toHaveLength(14);
  const held = await box('What we hold');
  for (const value of ['Yearly county report, 2025/26', '25 September 2026', '421, for 47 counties', 'Every three months']) expect(held).toHaveTextContent(value);
  expect(within(held).getByRole('link')).toHaveAttribute('href', expect.stringContaining('cob.go.ke'));
  expect(screen.getByText('From the Controller of Budget. Readers get these from the counties’ report you put on the site.')).toBeInTheDocument();
  // Its load changes no page, so there is none to see it on.
  expect(screen.queryByRole('link', { name: /See it on the site/ })).toBeNull();
});

test('a source that never missed says so, and a date we don’t have is not made up', async () => {
  serve({ '/admin/sources/debt_timeline': source('debt_timeline') });
  open(<OneSource />, { source: 'debt_timeline' });
  expect(await box('Why it missed')).toHaveTextContent('It loaded every night.');
  expect(await box('What we hold')).toHaveTextContent('We don’t know the date');
});

test('what can’t be read is never "nothing", and a source with no nights draws no empty chart', async () => {
  const idle = DECEMBER.map(one => ({ ...night('2027-01-01'), night: one.night, due_at: one.due_at }));
  serve({
    '/admin/sources/national_debt': { ...source('national_debt'), held: null, report: null, last_read: null },
    '/admin/nights': { nights: idle, next_due_at: '2027-01-02T02:00:00Z', github: 'ok', github_asked_at: null },
  });
  open(<OneSource />, { source: 'national_debt' });
  expect(await box('What we hold')).toHaveTextContent('We can’t tell right now');
  expect(await screen.findByText('No night read it')).toBeInTheDocument();
  expect(screen.queryByText(/We stop at/)).not.toBeInTheDocument();
  expect(screen.queryByText('It loaded every night.')).not.toBeInTheDocument();
});

test('one that isn’t read every night shows its last read, and no nights', async () => {
  serve({ '/admin/sources/opendata': source('opendata') });
  open(<OneSource />, { source: 'opendata' });
  const last = await box('The last time it was read');
  expect(last).toHaveTextContent('This one isn’t read every night.');
  expect(get).not.toHaveBeenCalledWith('/admin/nights', expect.anything());
});

test('a name we don’t know is no page', () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  expect(() => open(<OneSource />, { source: '__proto__' })).toThrow('NOT_FOUND');
  expect(() => open(<OneNight />, { night: '2026-02-30' })).toThrow('NOT_FOUND');
  expect(get).not.toHaveBeenCalled();
  (console.error as jest.Mock).mockRestore();
});

/* ── One night ── */

test('one night shows who was read, what didn’t load, what readers saw and what came next', async () => {
  open(<OneNight />, { night: '2026-12-30' });
  const line = await box('Who was read, and when');
  expect(line).toHaveTextContent('The load has a set amount of time. Two slow reads used 20 minutes of it.');
  expect(within(line).getAllByRole('listitem')).toHaveLength(15);
  expect(line).toHaveTextContent('10 min, stopped'); expect(line).toHaveTextContent('ran out of time');
  const missed = await box('What didn’t load');
  expect(within(missed).getAllByRole('listitem').map(item => item.querySelector('a')!.getAttribute('href'))).toEqual([
    '/admin/data/sources/counties_budget', '/admin/data/sources/pending_bills', '/admin/data/sources/fiscal_summary']);
  expect(await box('What readers saw')).toHaveTextContent('The figures we already had for those three. The pages weren’t refreshed that night, so the rest could be up to a day behind.');
  expect(await box('What happened next')).toHaveTextContent(/All three loaded the next night, \d+ December\. Nothing was left to fix\./);
  expect(screen.getByText(/^12 of 15 sources loaded, from \d+:10 to \d+:00 [ap]m\.$/)).toBeInTheDocument();
});

test('a night that didn’t start says why, and draws no empty chart', async () => {
  open(<OneNight />, { night: '2027-01-01' });
  expect(await screen.findByText('The load didn’t start')).toBeInTheDocument();
  expect(screen.getByText('GitHub has locked the account over a billing problem.')).toBeInTheDocument();
  expect(screen.queryByText('Who was read, and when')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Show the record' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Open on GitHub/ })).toBeInTheDocument();
});

test('what came next counts only what had missed, and waits for the next night', () => {
  const next = night('2026-12-31'), rows = notLoaded(night('2026-12-30'));
  expect(whatHappenedNext(rows, { ...next, state: 'running' }, '30 December')).toBeNull();
  expect(whatHappenedNext([], next, '30 December')).toBeNull();
  expect(whatHappenedNext(rows, night('2027-01-01'), '31 December')).toBe('The next night, 31 December, didn’t start.');
  const without = (...names: string[]): Night => ({ ...next, state: 'partly', sources: next.sources.map(row => names.includes(row.source) ? { ...row, state: 'failed' } : row) });
  expect(whatHappenedNext(rows, without('pending_bills'), '30 December')).toBe('Two of the three loaded the next night, 30 December. Unpaid bills didn’t.');
  expect(whatHappenedNext(rows, without('pending_bills', 'counties_budget', 'fiscal_summary'), '30 December')).toBe('None of them loaded the next night, 30 December.');
  // Another source failing that night is still something left to fix.
  expect(whatHappenedNext(rows, without('audits'), '30 December')).toBe('All three loaded the next night, 30 December.');
});

test('a refresh nobody can vouch for is said to be unknown', async () => {
  open(<OneNight />, { night: '2026-12-29' });
  expect(await box('What readers saw')).toHaveTextContent('We can’t tell right now whether the pages were refreshed.');
});

/* ── The record ── */

const job = { id: 9, domain: 'opendata', status: 'failed', dry_run: false, started_at: '2026-10-08T12:00:00Z', finished_at: '2026-10-08T12:00:05Z', created_at: '2026-10-08T12:00:00Z',
  duration_seconds: 5, items_processed: 3, items_created: 2, items_updated: 1, errors: ['PRIVATE_ERROR'], error_count: 7, diagnostics_redacted: true, metadata: {} };

test.each([
  ['completed', false, 'accepted', null, 'Source extraction accepted'], ['failed', false, 'failed', null, 'Source check failed'],
  ['failed', false, 'not_checked', null, 'Source check did not start'], ['failed', false, 'ingestion_failed', null, 'Source checked · ingestion failed'],
  ['completed', true, 'preview', null, 'Dry-run preview'], ['completed_with_errors', false, 'quarantined', 'same_url_changed_bytes', 'Edition quarantined for review'],
])('the Economic Survey check of a %s read (trial %s, %s) is kept', (status, dry_run, check, review_reason, words) => {
  const failed = status !== 'completed';
  const row = { ...job, status, dry_run, error_count: failed ? 1 : 0, errors: failed ? ['PRIVATE_ERROR'] : [], metadata: { knbs_check: { status: check,
    checked_at: check === 'not_checked' ? null : job.started_at, review_reason, last_accepted: { report_year: 2026, extraction_id: 9, private_url: 'PRIVATE_URL' } } } };
  render(<RecordDetails record={parseIngestionJob(row)} />);
  const part = screen.getByRole('region', { name: 'The Economic Survey check' });
  expect(part).toHaveTextContent(words); expect(part).toHaveTextContent('2026 Economic Survey');
  if (check === 'not_checked') expect(part).toHaveTextContent('No check was recorded');
  if (review_reason) expect(part).toHaveTextContent('The published file changed at the same URL.');
  expect(document.body).not.toHaveTextContent(/PRIVATE/);
});

test('a check that can’t be read is left out, and the true number of errors stays', () => {
  render(<RecordDetails record={parseIngestionJob({ ...job, metadata: { knbs_check: { status: 'failed', checked_at: 'bad-time', review_reason: null, last_accepted: null } } })} />);
  expect(screen.queryByRole('region', { name: 'The Economic Survey check' })).not.toBeInTheDocument();
  expect(screen.getByText('Errors').nextSibling).toHaveTextContent('7');
  expect(document.body).not.toHaveTextContent(/PRIVATE/);
});

test('drafts nobody can count are not shown as none', () => {
  render(<RecordDetails record={parseIngestionJob({ ...job, metadata: { post_commit_generation: { state: 'failed', execution_unverified: true, processed: null,
    drafts_created: null, baselines: null, unchanged: null, refused: null, reason: 'PRIVATE_DIAGNOSTIC' } } })} />);
  expect(screen.getByText(/"execution_unverified": true/)).toHaveTextContent('"processed": null');
  expect(document.body).not.toHaveTextContent(/PRIVATE/);
});

/* ── Needs a look ── */

test('each finding held back says why and opens its report, and the files are counted by who published them', async () => {
  open(<NeedsALook />);
  const held = await box('Findings held back');
  expect(within(held).getAllByRole('listitem')).toHaveLength(2);
  expect(held).toHaveTextContent('We have no page number, so readers couldn’t check it.“Report of the Auditor-General');
  expect(held).not.toHaveTextContent('“(cid');
  expect(within(held).getAllByRole('link', { name: /Open the report/ })).toHaveLength(2);
  const files = await box('Old files we couldn’t read');
  expect(files).toHaveTextContent('113Auditor-GeneralAdded October 2025 to September 2026');
  expect(files).toHaveTextContent('2Treasury and Central BankAdded February 2026');
  expect(files).toHaveTextContent('No finding on the site uses any of them. You can clear them from the list.');
  expect(screen.getByText('9,539 findings are on the site. 2 are held back until you decide.')).toBeInTheDocument();
});

test('a part that can’t be read is never a 0, and files a finding uses are not called unused', async () => {
  serve({ '/admin/sources/needs-a-look': { on_the_site: null, held_back: null, deleted: null, files: { ...NEEDS_A_LOOK.files, used_by_findings: 3 } } });
  open(<NeedsALook />);
  expect(await box('Findings held back')).toHaveTextContent('We can’t tell right now.');
  expect(screen.queryByText(/No finding/)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Delete|Clear|Add/ })).not.toBeInTheDocument();
  expect(screen.queryByText(/^0/)).not.toBeInTheDocument();
});

/* ── Old links ── */

test.each([
  ['4688', { source: 'pending_bills', night: '2026-12-30' }, '/admin/data/nights/2026-12-30'],
  ['4598', { source: 'opendata', night: null }, '/admin/data/sources/opendata'],
  ['12', { source: null, night: null }, '/admin/data'],
  ['99', undefined, '/admin/data'], ['invalid', undefined, '/admin/data'], ['0', undefined, '/admin/data'],
])('an old link to %s opens the page that took its place', async (jobId, answer, to) => {
  serve({ [`/admin/sources/records/${jobId}`]: answer });
  open(<OldLink />, { jobId });
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(to));
});

test('an old link waits when the server can’t say where it leads', async () => {
  serve({ '/admin/sources/records/7': refuse(500) });
  open(<OldLink />, { jobId: '7' });
  expect(await screen.findByRole('alert', undefined, { timeout: 3000 })).toBeInTheDocument();
  expect(mockReplace).not.toHaveBeenCalled();
});

/* ── Answers that break the promise ── */

test('an answer of the wrong shape is refused, and a link that isn’t a web page is dropped', () => {
  const good = source('audits')!;
  expect(readSource(good).report?.url).toMatch(/^https:/);
  for (const bad of [null, [], {}, { ...good, held: false }, { ...good, held: 'yes' }, { ...good, limit_minutes: 0 }, { ...good, report: null }, { ...good, last_read: { at: 'x', figures: 1 } }]) {
    expect(() => readSource(bad)).toThrow();
  }
  expect(() => readSources({ sources: null })).toThrow();
  expect(readSources({ sources: [{ source: 'audits', held: true, report: { words: 'A', url: 'javascript:alert(1)', published: null, counties: null } }] }).audits.report!.url).toBeNull();
  expect(() => readNeedsLook({ ...NEEDS_A_LOOK, files: { ...NEEDS_A_LOOK.files, total: 1 } })).toThrow();
});
