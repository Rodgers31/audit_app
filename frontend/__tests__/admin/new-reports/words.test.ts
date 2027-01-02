import { addedOne, county, everyCounty, LOOKED, MadeUpNewReports, national, NO_TABLE, NOTHING, out, stuck } from '@/browser-fixtures/admin-redesign/newReports';
import {
  byChange, canBeAdded, checkSaid, lookFirstLine, newestFirst, nextRows, outRow, problemSaid, readEveryCounty, readNewReports, readOneReport, totalSaid, waitingRow, whenRead, atTime, jumpName, noteSeen, todaysReport, type Check, type Came,
} from '@/lib/admin/newReports';

jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: null }) }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: false }) }));

const list = (...those: ReturnType<typeof county>[]) => readNewReports(new MadeUpNewReports(those).list());
const failed = (detail: object, page: number | null = null): Check => ({ ok: false, code: 'x', page, link: null, detail: detail as Record<string, unknown> });

describe('an answer that isn’t the promised shape is refused', () => {
  const broken = (base: object, change: object) => ({ ...base, ...change });
  test('the list', () => {
    expect(list(county(), stuck()).count).toBe(2); expect(readNewReports(NO_TABLE).count).toBeNull();
    const good = new MadeUpNewReports([county()]).list();
    // A count nobody could read is never a 0, and never goes without its reason.
    for (const change of [{ count: null }, { why_not: NO_TABLE.why_not }, { count: -1 }, { count: '1' }, { waiting: null }, { looked: {} }, { on_site: { county: [] } }, { out: [{}] }, { added: [{ file: 1 }] },
      { out: [out({ came: 'x' })] }, { out: [out({ url: 'javascript:alert(1)' })] }, { waiting: [{ ...good.waiting[0], state: 'up' }] }, { next: [{ kind: 'county', year: '2026', part: null }] }]) expect(() => readNewReports(broken(good, change))).toThrow(/^Invalid admin/);
  });
  test('one report', () => {
    const good = new MadeUpNewReports([county()]).one(county().id);
    expect(readOneReport(good).seen).toBe(county().seen);
    const [total] = county().totals as object[], [jump] = county().look_first as object[];
    for (const change of [{ seen: 'x' }, { state: 'gone' }, { can_put_up: undefined }, { left_to_confirm: null }, { totals: [{ ...total, old: null }] }, { totals: [{ ...total, old_absent: 'left_out' }] }, { totals: [{ ...total, new: NaN }] },
      { look_first: [{ ...jump, county: null }] }, { look_first: [{ ...jump, link: 'http://cob.go.ke/x' }] }, { put_up_at: 'yesterday' }, { pages: 'soon' }, { url: 'data:text/html,x' }]) expect(() => readOneReport(broken(good, change))).toThrow(/^Invalid admin/);
  });
  test('every county', () => { expect(readEveryCounty(everyCounty()).counties).toHaveLength(47); expect(() => readEveryCounty({ ...everyCounty(), counties: [{ county: 'nandi', name: 'Nandi', figures: {} }] })).toThrow(); });
});

describe('figures', () => {
  const total = (old: number | null, now: number | null, unit: 'KES' | 'of_100' | 'projects' = 'KES') => totalSaid({ what: 'spent', unit, old, new: now, old_absent: old === null ? 'not_on_site' : null, new_absent: now === null ? 'left_out' : null });
  test('two that differ are never printed the same, and a blank is words', () => {
    expect(total(2931.7e9, 3104.2e9)).toEqual(['KES 2,931.7B', 'KES 3,104.2B']);
    expect(total(100.01e9, 100.02e9)).toEqual(['KES 100.01B', 'KES 100.02B']);
    expect(total(100e9, 100e9 + 1)).toEqual(['KES 100,000,000,000', 'KES 100,000,000,001']);
    expect(total(null, 5e9)).toEqual(['Not on the site', 'KES 5.0B']); expect(total(5e9, null)).toEqual(['KES 5.0B', 'Left out by the report']);
    expect(total(0, 12, 'projects')).toEqual(['0', '12']);
  });
  test('the biggest change first, what was left out before it, and no change last', () => {
    const line = (name: string, old: number | null, now: number | null) => ({ county: name, name, figures: { spent: { old, new: now, old_absent: old === null ? 'left_out' : null, new_absent: now === null ? 'left_out' : null, page: 1, link: null } } });
    const lines = [line('same', 5, 5), line('tenth', 100, 110), line('gone', 9, null), line('half', 100, 50), line('triple', 10, 30), line('new', null, 7), line('neither', null, null)] as unknown as Parameters<typeof byChange>[0];
    expect(byChange(lines, 'spent').map(one => one.name)).toEqual(['gone', 'triple', 'half', 'tenth', 'new', 'same', 'neither']);
  });
});

test.each([
  [{ problem: 'table_not_found', table: 'Table 2.4' }, 'One table couldn’t be read', 'We couldn’t find Table 2.4 in it'],
  [{ problem: 'county_missing', county: 'tana-river', table: 'Table 2.1' }, 'One county is missing', 'Tana River is missing from Table 2.1'],
  [{ problem: 'groups_do_not_add_up' }, 'The groups don’t add up', 'The groups don’t add up to the report’s total'],
  [{ problem: 'gap_too_big', table: 'Table 2.9', by: -3_100_000_000, unit: 'KES' }, 'One table doesn’t add up', 'Table 2.9 misses its own printed total by KES 3.1 billion, more than any report we hold'],
  [{ problem: 'not_a_report' }, 'The file couldn’t be opened', 'We couldn’t open this file as a report'],
  [{ problem: 'something_new', table: 'Table 1' }, 'We couldn’t read all of it', 'Table 1'],
])('what went wrong, in plain words: %j', (detail, title, note) => { expect(checkSaid(failed(detail))).toEqual({ title, note }); });

test('what a cover says is words, cut short, and never more', () => {
  const said = `https://example.invalid ${'x'.repeat(200)}`;
  const { note } = checkSaid(failed({ problem: 'wrong_cover', said }));
  expect(note).toBe(`The cover says “${said.slice(0, 80)}”, so this isn’t the report we expected`);
});

test('the line above the figures says why they are there', () => {
  const of = (report: object) => readOneReport(new MadeUpNewReports([report as ReturnType<typeof county>]).one((report as { id: string }).id));
  expect(lookFirstLine(of(county()))).toBe('8 figures at least doubled or halved since the last report. That can be true, or a misprint in the report.');
  expect(lookFirstLine(of(national()))).toMatch(/^\d+ offices got or spent at least twice as much as the year before, or half\./);
  expect(lookFirstLine(of(county({ part: 'first-9-months' })))).toBe('8 figures doubled, halved or went down since the last report. That can be true, or a misprint in the report.');
  const rows = (county().look_first as object[]).map(row => ({ ...row, why: 'differs' }));
  expect(lookFirstLine(of(county({ look_first: rows.slice(0, 1) })))).toBe('1 figure isn’t the same as the one on the site now.');
  expect(lookFirstLine(of(county({ look_first: rows })))).toBe('8 figures aren’t the same as the ones on the site now.');
});

test.each<[Came, string]>([['asked_human', 'Their site asked us to prove we’re human, so we left.'], ['turned_away', 'Their site turned us away.'], ['no_answer', 'Their site didn’t answer.'], ['looked', 'Their site didn’t give us the file.'], ['not_read', 'Their site didn’t give us the file.']])(
  'one that is out and %s', (came, words) => expect(outRow(readNewReports({ ...NOTHING, count: 1, out: [out({ came })] }).out[0]).note).toContain(words));

test('what comes next says only what we could see', () => {
  const next = (looked: object) => nextRows(readNewReports({ ...NOTHING, looked })).map(row => `${row.title}: ${row.note}`);
  expect(next(LOOKED)).toEqual(['The counties’ and national reports, first 6 months of 2026/27: Controller of Budget. Not out yet. We look every night']);
  expect(next({ county: null, national: null })).toEqual(['The counties’ and national reports, first 6 months of 2026/27: Controller of Budget. We haven’t looked yet']);
  expect(next({ ...LOOKED, national: { at: '2027-01-02T03:00:00Z', came: 'turned_away' } })).toEqual(['The counties’ report, first 6 months of 2026/27: Controller of Budget. Not out yet. We look every night',
    'The national report, first 6 months of 2026/27: Controller of Budget. Their site didn’t let us in last time, so we can’t tell if it is out']);
});

test('their own file that isn’t the same as the one the owner added', () => {
  const row = (figures: number) => waitingRow(list(county({ differs: { id: 'x', figures } })).waiting[0]);
  expect(row(1)).toMatchObject({ mark: 'late', title: 'The counties’ report, 2025/26', note: 'The Controller of Budget’s own file isn’t the same as the one you added. 1 figure differs' });
  expect(row(3).note).toMatch(/3 figures differ$/);
});

test('the newest months come first, and a report is only worth adding while it is kept from us', () => {
  const rows = [{ year: '2024/25', part: null }, { year: '2026/27', part: 'first-3-months' as const }, { year: '2025/26', part: null }, { year: '2025/26', part: 'first-9-months' as const }];
  expect(newestFirst(rows).map(row => `${row.year} ${row.part ?? ''}`.trim())).toEqual(['2026/27 first-3-months', '2025/26', '2025/26 first-9-months', '2024/25']);
  const some = readNewReports({ ...NOTHING, count: 1, out: [out({ kind: 'county' })] });
  expect(['counties_budget', 'pending_bills', 'stalled_projects', 'national_budget', 'audits'].filter(name => canBeAdded(some, name))).toEqual(['counties_budget', 'pending_bills', 'stalled_projects']);
  expect(canBeAdded(undefined, 'counties_budget')).toBe(false); expect(todaysReport(list())).toBeNull();
});

test('when we read it, where the reader is', () => {
  const zone = 'America/Chicago', now = Date.parse('2027-01-02T15:41:00Z'), read = (read_at: string | null, added_by_owner = false) => whenRead({ read_at, added_by_owner }, now, zone);
  expect(read('2027-01-02T03:00:00Z')).toBe('last night'); expect(read('2027-01-02T03:00:00Z', true)).toBe('on 1 January'); expect(read('2027-01-02T15:00:00Z', true)).toBe('today');
  expect(read('2026-12-28T03:00:00Z')).toBe('on 27 December'); expect(read(null)).toBeNull();
  expect(atTime('2027-01-02T15:41:00Z', now, zone)).toBe('at 9:41 am'); expect(atTime('2026-12-30T15:41:00Z', now, zone)).toBe('on 30 December, 9:41 am');
});

test('who a figure belongs to, and where readers see its note', () => {
  const jump = { county: null, office: 'State Department for the Blue Economy', what: 'given', why: 'doubled', old: 1, new: 2, page: null, link: null, note: null };
  expect(jumpName(jump)).toBe('Blue Economy, money given'); expect(noteSeen(jump)).toBe('under Blue Economy');
  expect(noteSeen({ ...jump, office: null, county: 'muranga', what: 'own_income' })).toBe('beside Murang’a’s own income');
  expect(problemSaid(null)).toBe('We couldn’t read all of it'); expect(addedOne().file).toMatch(/^[0-9a-f]{64}$/);
});
