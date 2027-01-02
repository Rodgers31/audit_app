import { fireEvent, screen, within } from '@testing-library/react';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import History from '@/components/admin/people/History';
import { csv } from '@/app/audits/saveCsv';
import { COLUMNS, asTable, byDay, dayOf, doer, readHistory, sentence, type HistoryEntry } from '@/lib/admin/history';
import { ME, OTHER, dialogs, settle, show } from '@/tests/adminPeople';

const mockGet = jest.fn(), mockPatch = jest.fn(), mockPost = jest.fn(), mockDelete = jest.fn(), mockReplace = jest.fn();
let mockUser: { id: string; roles: unknown }, mockLogin: string, mockParams: URLSearchParams;
jest.mock('next/navigation', () => ({ usePathname: () => '/admin/settings/people', useSearchParams: () => mockParams, useRouter: () => ({ push: jest.fn(), replace: mockReplace }) }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: mockUser, authUser: { id: mockLogin }, isAuthenticated: true, isLoading: false }) }));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: {
  get: (...a: unknown[]) => mockGet(...a), patch: (...a: unknown[]) => mockPatch(...a), post: (...a: unknown[]) => mockPost(...a), delete: (...a: unknown[]) => mockDelete(...a),
} }));

const entry = (more: Partial<HistoryEntry> = {}): HistoryEntry => ({
  key: `admin:${Math.random()}`, at: '2026-11-03T23:36:00Z', action: 'generation.controls_updated', who: 'you', who_address: null, post_id: null, person_id: null,
  request_id: null, about: null, roles_before: null, roles_after: null, only_tried: null, request_kind: null, reason: null, drafts: null, alert: null, alert_outcome: null, ...more,
});
let pages: Record<string, { entries: HistoryEntry[]; older: string | null } | Error>;
beforeEach(() => {
  jest.resetAllMocks();
  dialogs();
  mockUser = { id: ME, roles: ['admin'] }; mockLogin = ME; mockParams = new URLSearchParams();
  pages = { everything: { entries: [entry()], older: null } };
  mockGet.mockImplementation(async (_: string, { params }: { params: { group: string; before?: string } }) => {
    const page = pages[params.before ?? params.group];
    if (!page || page instanceof Error) throw page ?? new Error('down');
    return { data: page };
  });
});

describe('the words', () => {
  test.each([
    [{}, 'Changed the automatic draft settings'], [{ action: 'connection.publishing_access_verified' }, 'Checked a social account’s connection'],
    [{ action: 'generation.report_evidence_refreshed' }, 'Checked the source behind a draft again'],
    [{ action: 'generation.detected', drafts: 3 }, 'Asked for drafts. 3 were written'], [{ action: 'generation.detected', drafts: 1 }, 'Asked for drafts. 1 was written'],
    [{ action: 'generation.detected', drafts: 0 }, 'Asked for drafts. None were written'],
    [{ action: 'etl.trigger', only_tried: true }, 'Tried a data load. Nothing was changed'], [{ action: 'etl.trigger', only_tried: false }, 'Started a data load'],
    [{ action: 'etl.trigger' }, 'Started a data load'],
    [{ action: 'users.update_roles', roles_before: ['citizen'], roles_after: ['citizen', 'admin'] }, 'Made a person an admin'],
    [{ action: 'users.update_roles', roles_before: ['admin'], roles_after: ['citizen'] }, 'Took the admin role from a person'],
    [{ action: 'users.update_roles' }, 'Changed what a person can do'],
    [{ action: 'sources.try_asked', about: 'Unpaid bills' }, 'Asked to try a source: Unpaid bills'], [{ action: 'sources.load_asked', about: 'Unpaid bills' }, 'Asked to load a source: Unpaid bills'],
    [{ action: 'sources.all_asked', about: null }, 'Asked to run the whole load'],
    [{ action: 'sources.put_back_asked', about: 'Unpaid bills' }, 'Asked to put the old figures back, and to stop reading it every night: Unpaid bills'],
    [{ action: 'sources.night_off', about: 'Unpaid bills' }, 'Stopped reading a source every night: Unpaid bills'],
    [{ action: 'reports.handed_in' }, 'Handed in a report'], [{ action: 'reports.thrown_away' }, 'Threw away a report that was handed in'],
    [{ action: 'sources.night_on' }, 'Started reading a source every night again'],
    [{ action: 'something.new' }, 'something.new'], [{ action: 'constructor' }, 'constructor'], [{ action: '' }, 'No name was saved'],
  ] as [Partial<HistoryEntry>, string][])('%j', (more, words) => expect(sentence(entry(more))).toBe(words));

  test.each([
    ['post.plan_saved', 'Saved when a post should go out'], ['post.held_back', 'Took a post out of the queue'],
    ['post.waiting_moved', 'Moved a post to another time'], ['alerts.settings', 'Changed the alert emails'],
  ])('%s', (action, words) => expect(sentence(entry({ action }))).toBe(words));

  test.each([
    ['site_down', 'sent', 'Sent an email about the site being down'], ['morning', 'sent', 'Sent the morning note'],
    ['load_not_started', 'sending', 'Got an email ready about a load that didn’t start. We can’t tell if it went out'],
    ['morning', 'sending', 'Got the morning note ready. We can’t tell if it went out'],
    ['site_back', 'not_sent', 'Noted the site being back. No email was sent'],
    ['post_not_out', null, 'Noted a post that may not have gone out. We can’t tell if an email went out'],
    [null, 'sent', 'Sent an email to the admins'], [null, 'sending', 'Got an email to the admins ready. We can’t tell if it went out'],
    [null, null, 'Noted an alert. We can’t tell if an email went out'], ['constructor', 'sent', 'Sent an email to the admins'],
    [null, 'something_new', 'Noted an alert. We can’t tell if an email went out'],
  ])('an alert: %s, %s', (alert, alert_outcome, words) => expect(sentence(entry({ action: 'alerts.sent', who: 'site', alert, alert_outcome }))).toBe(words));

  test('a source has its name, and never the one in the code', () => {
    const { entries: [known, unknown] } = readHistory({ older: null, entries: [entry({ action: 'sources.night_off', about: 'counties_budget' }), entry({ action: 'sources.night_off', about: 'something_new' })] });
    expect(known.about).toBe('County budgets');
    expect(unknown.about).not.toBe('something_new');
    expect(asTable([known])[0]).toContain('Stopped reading a source every night: County budgets');
  });

  test('every action the server writes has a sentence', () => {
    const files = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap(one =>
      one.isDirectory() ? files(join(folder, one.name)) : one.name.endsWith('.py') ? [join(folder, one.name)] : []);
    const server = join(__dirname, '../../../../backend');
    // Every name that looks like one, however it is passed: in the call, or by a constant.
    const looksLikeOne = /["']((?:users|privacy|newsletter|mistakes|posts?|target|generation|controls|(?:platform_)?connection|automation|render|media|metrics|credential|account|provider_events|alerts|etl|sources|reports|posting|meta|threads)\.[a-z_]+)["']/g;
    // What X lets an app do, a file, and web addresses.
    const other = ['users.read', 'media.write', 'post.fields', 'reports.json', 'threads.com', 'threads.net', 'threads.py'];
    const named = (code: string) => Array.from(code.matchAll(looksLikeOne), match => match[1]);
    expect(named('SETTINGS, SENT = "alerts.settings", "alerts.sent"')).toEqual(['alerts.settings', 'alerts.sent']);
    const found = Array.from(new Set(['social', 'routers', 'services'].flatMap(folder => files(join(server, folder))).flatMap(file => named(readFileSync(file, 'utf8')))));
    expect(found.length).toBeGreaterThan(60);
    expect(found.filter(action => !other.includes(action) && sentence(entry({ action })) === action)).toEqual([]);
  });

  test('who did it', () => {
    expect([entry(), entry({ who: 'nightly' }), entry({ who: 'site' }), entry({ who: 'admin' }), entry({ who: 'admin', who_address: 's••••@example.invalid' })].map(doer))
      .toEqual(['You', 'The nightly load', 'The site', 'Another admin', 's••••@example.invalid']);
  });

  test('a day is the reader’s own, and another year says so', () => {
    const at = '2026-11-04T01:30:00Z';
    expect([dayOf(at, 'America/Chicago', new Date('2026-12-01')), dayOf(at, 'Africa/Nairobi', new Date('2026-12-01'))]).toEqual(['3 November', '4 November']);
    expect(dayOf(at, 'Africa/Nairobi', new Date('2027-02-01'))).toBe('4 November 2026');
    expect(byDay([entry({ at }), entry({ at: '2026-11-03T20:00:00Z' })], 'America/Chicago')).toHaveLength(1);
    expect(byDay([entry({ at }), entry({ at: '2026-11-03T20:00:00Z' })], 'Africa/Nairobi')).toHaveLength(2);
  });

  test('a cell in the saved list can’t run as a formula', () => {
    const file = csv(COLUMNS, asTable([entry({ reason: '=HYPERLINK("https://example.invalid")', action: '+cmd' })], 'UTC'));
    expect(file.split('\r\n')[1]).toBe(`3 November 2026,11:36 pm,You,'+cmd,,"'=HYPERLINK(""https://example.invalid"")"`);
  });

  test.each([{}, { entries: {} }, { entries: [{ ...entry(), who: 'root' }], older: null }, { entries: [{ ...entry(), at: '2026-02-30T00:00:00Z' }], older: null }, { entries: [{ ...entry(), only_tried: 'yes' }], older: null }])(
    'a wrong answer is refused %#', answer => expect(() => readHistory(answer)).toThrow());
});

test('newest first, by day, and a filter asks the server', async () => {
  pages.people = { entries: [entry({ action: 'newsletter.opened' })], older: null };
  show(<History />);
  expect(await screen.findByText('Changed the automatic draft settings')).toBeVisible();
  expect(screen.getByText(/^Newest first\. Times are .+ time\.$|^Newest first\. Times are /)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'People' }));
  expect(await screen.findByText('Opened a newsletter address')).toBeVisible();
  expect(screen.queryByText('Changed the automatic draft settings')).not.toBeInTheDocument();
});

test('older ones go under, and a failure keeps what is there', async () => {
  pages.everything = { entries: [entry()], older: 'next' };
  show(<History />);
  fireEvent.click(await screen.findByRole('button', { name: 'Show older' }));
  expect(await screen.findByText('The older ones didn’t load. Try again.', {}, { timeout: 4000 })).toBeVisible();
  expect(screen.getByText('Changed the automatic draft settings')).toBeVisible();
  pages.next = { entries: [entry({ action: 'post.created', at: '2026-11-01T10:00:00Z' })], older: null };
  fireEvent.click(screen.getByRole('button', { name: 'Show older' }));
  expect(await screen.findByText('Wrote a post')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Show older' })).not.toBeInTheDocument();
});

test('opening one shows what was kept and where it happened', async () => {
  pages.everything = { entries: [entry({ action: 'post.rejected', post_id: ME, reason: 'The figure is wrong' })], older: null };
  show(<History />);
  fireEvent.click(await screen.findByRole('button', { name: /Turned a post down/ }));
  const box = within(screen.getByRole('dialog', { name: 'Turned a post down' }));
  expect(box.getByText('The figure is wrong')).toBeVisible();
  expect(box.getByRole('link', { name: 'See the post' })).toHaveAttribute('href', `/admin/posts/${ME}`);
});

test('a list that can’t be read is not an empty one', async () => {
  pages = {};
  show(<History />);
  expect(await screen.findByText(/we don’t know who changed what/, {}, { timeout: 4000 })).toBeVisible();
  expect(screen.queryByText(/Nothing has been written/)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Download the list' })).not.toBeInTheDocument();
});

test('the next admin never sees the last one’s, and nobody else reads any', async () => {
  const view = show(<History />);
  await screen.findByText('You');
  pages.everything = { entries: [entry({ who: 'admin', who_address: 's••••@example.invalid' })], older: null };
  mockUser = { id: OTHER, roles: ['admin'] }; mockLogin = OTHER;
  view.again();
  expect(screen.queryByText('You')).not.toBeInTheDocument();
  expect(await screen.findByText('s••••@example.invalid')).toBeVisible();
  mockUser = { id: OTHER, roles: [] };
  const before = mockGet.mock.calls.length;
  view.again();
  await settle();
  expect(screen.queryByText('s••••@example.invalid')).not.toBeInTheDocument();
  expect(mockGet).toHaveBeenCalledTimes(before);
});
