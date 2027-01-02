import { allLoaded, didNotStart, GITHUB_BILLING, githubUnread, mostMissed, monthsOf, outOf, NAMED_SOURCES, nightAnswer, notBegunYet, postsLine, runningNow, serverUnread, someMissed, today, type Answer, type Facts } from '@/lib/admin/overview';
import { out } from '@/browser-fixtures/admin-redesign/newReports';
import { reports } from '@/browser-fixtures/admin-redesign/reports';
import type { NewReports } from '@/lib/admin/newReports';
import type { Night } from '@/components/admin/kit/types';
import { due, HEALTH, idle, LOCKED, NAMES, night, nightsOf, NO_TIME, SLOW, TEN, WAITING, why } from '@/browser-fixtures/admin-redesign/today';

jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: null }) }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: false }) }));

const timeZone = 'America/Chicago';
const facts = (newest: Night, now: string, more: Partial<Facts> = {}, ...earlier: Night[]): Facts =>
  ({ nights: nightsOf(newest, ...earlier), health: HEALTH, waiting: WAITING, now: new Date(now), timeZone, ...more });
/** What the page prints, as one list to read. */
const read = (answer: Answer) => ({
  title: answer.title, line: answer.line, box: answer.box,
  slip: [answer.slip.title, ...answer.slip.lines.map(line => `${line.label}: ${line.value}${line.wrong ? ' (wrong)' : ''}`), `${answer.slip.total.label}: ${answer.slip.total.value}`, `[${answer.slip.stamp.text}]`],
  happened: answer.says[0].text, readers: answer.says[1].text, todo: answer.says[2].text, buttons: answer.buttons,
});
const THREE = { counties_budget: ['failed', TEN], pending_bills: ['failed', TEN], fiscal_summary: ['cut_off', NO_TIME] } as const;
const some = (missed: object) => missed as Parameters<typeof night>[1];

describe('the eight cases', () => {
  test('1. everything loaded', () => {
    const given = facts(night('2026-12-31'), '2026-12-31T14:00:00Z');
    expect(nightAnswer(given)).toEqual(allLoaded(given));
    expect(read(allLoaded(given))).toEqual({
      title: 'Everything loaded last night', line: 'The site is up to date.', box: 'Last night’s load',
      slip: ['Night of 30 December', 'Started: 8:10 pm', 'Finished: 9:05 pm', 'Sources loaded: 15 of 15', 'Checks passed: 11 of 11', 'Pages: Refreshed', '[All loaded]'],
      happened: 'Every source was read and every check passed.', readers: 'The findings, governors and loans from last night’s load. Budget figures change only when you put a report on the site.',
      todo: 'Nothing. The next load starts tonight at 8 pm.', buttons: ['night'],
    });
  });

  test('2. some did not load', () => {
    const given = facts(night('2026-12-30', some(THREE), { checks: { state: 'failed', total: 11 }, pages_refreshed: false }), '2026-12-30T14:00:00Z');
    expect(nightAnswer(given)).toEqual(someMissed(given));
    expect(read(someMissed(given))).toEqual({
      title: '3 of 15 sources didn’t load', line: 'The site is up. Those three show the figures we already had.', box: 'Last night’s load',
      slip: ['Night of 29 December', 'Started: 8:10 pm', 'Finished: 9:05 pm', 'Sources loaded: 12 of 15', 'Failed: 3 (wrong)', 'Pages: Not refreshed', '[3 failed]'],
      happened: 'County budgets and unpaid bills took too long. We stopped each after 10 minutes. That left no time for yearly budget totals.',
      readers: 'The figures we already had for those three. The pages weren’t refreshed, so the rest could be up to a day behind. Nothing was lost.',
      todo: 'Nothing yet. We try all three again tonight.', buttons: ['night'],
    });
  });

  describe('with what we know about new reports', () => {
    const MORNING = '2026-12-30T14:00:00Z', HUMAN = why('publisher_asked_human', 'Their site asked us to prove we are human, so we left.');
    const todo = (missed: object, more: Partial<ReturnType<typeof reports>> = {}, rest: Partial<Facts> = {}) => {
      const { todo, buttons } = read(someMissed(facts(night('2026-12-30', some(missed)), MORNING, { reports: reports(more), ...rest })));
      return [todo, buttons];
    };
    /** A newer report than ours is out, and their site keeps it from us. */
    const kept = (kind: 'county' | 'national') => ({ newReports: { out: [out({ kind })] } as unknown as Pick<NewReports, 'out'> });

    test('the drawn words, while a newer report is kept from us', () =>
      expect(todo({ counties_budget: ['failed', SLOW], pending_bills: ['failed', SLOW], fiscal_summary: ['cut_off', NO_TIME] }, {}, kept('county')))
        .toEqual(['Nothing yet. We try all three again tonight. If the site stays slow, add the report yourself.', ['night', 'report']]));
    test('no button when the newest is the one we hold, when it is the other kind, or when its site didn’t keep us out', () => {
      expect(todo({ counties_budget: ['failed', SLOW], pending_bills: ['failed', SLOW] })).toEqual(['Nothing yet. We try both again tonight.', ['night']]);
      expect(todo({ counties_budget: ['failed', SLOW] }, {}, kept('national'))).toEqual(['Nothing yet. We try it again tonight.', ['night']]);
      expect(todo({ stalled_projects: ['failed', NO_TIME] }, {}, kept('county'))).toEqual(['Nothing yet. We try it again tonight.', ['night']]);
    });
    test('a site that asks for a human isn’t called slow', () =>
      expect(todo({ stalled_projects: ['no_answer', HUMAN] }, {}, kept('county'))).toEqual(['Nothing yet. We try it again tonight. If the site keeps asking that, add the report yourself.', ['night', 'report']]));
    test('only what the next load reads is promised', () => {
      const three = { counties_budget: ['failed', TEN], pending_bills: ['failed', TEN], fiscal_summary: ['cut_off', NO_TIME] };
      expect(todo(three, { switched_off: ['counties_budget'] })[0]).toBe('Nothing yet. We try yearly budget totals and unpaid bills again tonight. You switched the rest off.');
      expect(todo(three, { switched_off: Object.keys(three) })[0]).toBe('Nothing. You switched all three off, so the next load leaves them out.');
      expect(todo({ counties_budget: ['failed', TEN] }, { switched_off: ['counties_budget'] })[0]).toBe('Nothing. You switched it off, so the next load leaves it out.');
      expect(todo(three, { switched_off: null })[0]).toBe('Nothing yet. We try all three again tonight.');
    });
    test('a bill to fix comes first, and then that is all', () =>
      expect(todo({ stalled_projects: ['failed', SLOW] }, {}, { waiting: LOCKED })).toEqual(['Fix the billing on GitHub.', ['billing', 'night']]));
  });

  test('3. most did not load', () => {
    const missed = Object.fromEntries(NAMES.slice(0, 11).map(name => [name, ['failed', why('unknown')]]));
    const given = facts(night('2026-12-30', some(missed)), '2026-12-30T14:00:00Z');
    expect(nightAnswer(given)).toEqual(mostMissed(given));
    expect(read(mostMissed(given))).toMatchObject({
      title: '11 of 15 sources didn’t load', line: 'The site is up. Most of it shows the figures we already had.',
      happened: 'The Auditor-General’s findings, county budgets and 9 others didn’t load, and we don’t know why.',
      readers: 'Mostly the figures we already had. Only four sources are new. Nothing was lost.', todo: 'Nothing yet. We try all 11 again tonight.',
    });
  });

  test('3. not one loaded', () => {
    const missed = Object.fromEntries(NAMES.map(name => [name, ['failed', why('unknown')]]));
    const given = facts(night('2027-01-01', some(missed)), '2027-01-01T14:00:00Z', {}, night('2026-12-31'));
    expect(read(nightAnswer(given))).toMatchObject({
      title: 'None of the 15 sources loaded', line: 'The site is up and showing Wednesday night’s figures.', readers: 'Wednesday night’s figures. They are all still right.',
      slip: expect.arrayContaining(['Sources loaded: 0 of 15', '[All failed]']),
    });
  });

  test('4. it did not start, because GitHub locked the account', () => {
    const given = facts(idle('2027-01-01'), '2027-01-01T14:00:00Z', { waiting: LOCKED }, night('2026-12-31'));
    expect(nightAnswer(given)).toEqual(didNotStart(given));
    expect(read(didNotStart(given))).toEqual({
      title: 'Last night’s load didn’t start', line: 'The site is up and showing Wednesday night’s figures.', box: 'Last night’s load',
      slip: ['Night of 31 December', 'Due to start: 8:00 pm', 'Started: no (wrong)', 'Sources loaded: 0 of 15', 'Checks: not run', 'Pages: Not touched', '[Didn’t start]'],
      happened: 'GitHub starts the nightly load. It has locked the account over a billing problem, so nothing could start.',
      readers: 'Wednesday night’s figures. They are all still right.',
      todo: 'Fix the billing on GitHub. The next load starts tonight at 8 pm.', buttons: ['billing', 'again'],
    });
  });

  test.each([
    ['github_no_start', 'GitHub starts the nightly load. It didn’t start it, and we don’t know why.'],
    ['unknown', 'GitHub says it started the load, but no source was read. We don’t know why.'],
  ])('4. it did not start for another reason: %s', (code, happened) => {
    const given = facts(idle('2027-01-01', { reason: why(code) }), '2027-01-01T14:00:00Z', {}, night('2026-12-31'));
    expect(read(didNotStart(given))).toMatchObject({ happened, todo: 'Nothing yet. The next load starts tonight at 8 pm.', buttons: ['night', 'again'] });
  });

  test('5. it is running', () => {
    const more: Partial<Night> = { state: 'running', sources_loaded: 6, finished_at: null, run_finished_at: null, checks: null, pages_refreshed: null };
    const sources = night('2027-01-01').sources.map((row, i) => ({ ...row, state: i < 6 ? 'loaded' as const : null }));
    const given = facts(night('2027-01-01', {}, { ...more, sources }), '2027-01-01T02:40:00Z');
    expect(nightAnswer(given)).toEqual(runningNow(given));
    expect(read(runningNow(given))).toEqual({
      title: 'Tonight’s load is running', line: 'The site is up.', box: 'Tonight’s load',
      slip: ['Night of 31 December', 'Started: 8:10 pm', 'Finished: not yet', 'Loaded so far: 6 of 15', 'Checks: not yet', 'Pages: Not yet', '[Running]'],
      happened: 'It started at 8:10 pm. 6 of 15 sources have loaded so far.', readers: 'The figures we already had. The pages are refreshed when it ends.',
      todo: 'Nothing. This page looks again by itself.', buttons: ['night'],
    });
    expect(runningNow({ ...given, now: new Date('2027-01-01T07:00:00Z') }).title).toBe('Last night’s load is still running');
  });

  test('6. before tonight’s load', () => {
    const given = facts(due('2027-01-01'), '2027-01-01T02:05:00Z', {}, night('2026-12-31'));
    expect(nightAnswer(given)).toEqual(notBegunYet(given));
    expect(read(notBegunYet(given))).toEqual({
      title: 'Tonight’s load hasn’t started yet', line: 'The site is up and showing Wednesday night’s figures.', box: 'Tonight’s load',
      slip: ['Night of 31 December', 'Due to start: 8:00 pm', 'Started: not yet', 'Sources loaded: 0 of 15', 'Checks: not yet', 'Pages: Not yet', '[Not started yet]'],
      happened: 'It was due at 8 pm. GitHub is often a few minutes late.', readers: 'Wednesday night’s figures. They are all still right.',
      todo: 'Nothing. This page looks again by itself.', buttons: ['again'],
    });
  });

  test('7. GitHub can’t be read, and our own records still answer', () => {
    const unread: Partial<Night> = { github: 'unreadable', checks: null, pages_refreshed: null, run_finished_at: null };
    const good = facts(night('2026-12-31', {}, unread), '2026-12-31T14:00:00Z');
    expect(nightAnswer(good)).toEqual(githubUnread(good));
    expect(read(githubUnread(good))).toEqual({
      title: 'Everything loaded last night', line: 'The site is up.', box: 'Last night’s load',
      slip: ['Night of 30 December', 'Started: 8:10 pm', 'Finished: 9:00 pm', 'Sources loaded: 15 of 15', 'Checks: can’t tell', 'Pages: Can’t tell', '[All loaded]'],
      happened: 'Every source was read. GitHub’s record can’t be read right now, so we can’t tell if the checks passed.',
      readers: 'We can’t tell if the pages were refreshed, so they could be up to a day behind.',
      todo: 'Nothing. The next load starts tonight at 8 pm.', buttons: ['night', 'again'],
    });
    const bad = facts(night('2026-12-30', some(THREE), unread), '2026-12-30T14:00:00Z');
    expect(read(nightAnswer(bad)).readers).toBe('The figures we already had for those three. We can’t tell if the pages were refreshed, so the rest could be up to a day behind. Nothing was lost.');
    const none = facts(idle('2027-01-01', { ...unread, reason: null }), '2027-01-01T14:00:00Z', {}, night('2026-12-31'));
    expect(read(nightAnswer(none))).toMatchObject({ title: 'Last night’s load didn’t start', happened: 'No source was read. We can’t reach GitHub’s record right now, so we don’t know why.' });
  });

  test('8. our own server can’t be read', () => {
    expect(serverUnread.title).toBe('We can’t tell how last night went');
    expect(`We can’t reach the server, so we don’t know ${serverUnread.unknown}.`).toBe('We can’t reach the server, so we don’t know how last night went.');
  });
});

describe('it only says what the record says', () => {
  const happened = (missed: object) => someMissed(facts(night('2026-12-30', some(missed)), '2026-12-30T14:00:00Z')).says[0].text;

  test('a publisher is blamed only when its site is marked as too slow', () => {
    expect(happened({ ...THREE, counties_budget: ['no_answer', SLOW], pending_bills: ['no_answer', SLOW] }))
      .toBe('The Controller of Budget’s site was very slow. We stopped waiting for county budgets and unpaid bills after 10 minutes each. That left no time for yearly budget totals.');
    expect(happened(THREE)).not.toMatch(/site/);
  });

  test.each([
    [{ pending_bills: ['failed', TEN] }, 'Unpaid bills took too long. We stopped it after 10 minutes.'],
    [{ pending_bills: ['no_answer', why('publisher_asked_human')] }, 'The Controller of Budget’s site asked us to prove we are human, so we left without unpaid bills.'],
    [{ audits: ['failed', why('publisher_down')] }, 'The Auditor-General’s site was down, so we left without the Auditor-General’s findings.'],
    [{ population: ['failed', why('publisher_turned_away')] }, 'The site for population turned us away, so we left without population.'],
    [{ audits: ['failed', why('figures_not_matched')] }, 'The new figures for the Auditor-General’s findings didn’t match a checked report, so we kept the old ones.'],
    [{ stalled_projects: ['failed', why('no_report_listed')] }, 'We found no report for stalled projects.'],
    [{ stalled_projects: ['failed', why('download_unfinished')] }, 'The report for stalled projects didn’t finish downloading.'],
    [{ fiscal_summary: ['not_started', NO_TIME] }, 'There was no time left for yearly budget totals.'],
    [{ fiscal_summary: ['not_started', null] }, 'Yearly budget totals didn’t load, and we don’t know why.'],
  ])('%j', (missed, sentence) => { expect(happened(missed)).toBe(sentence); });

  test('two sites that were slow each have their own sentence', () => {
    expect(happened({ pending_bills: ['no_answer', SLOW], national_debt: ['no_answer', SLOW] }))
      .toBe('The National Treasury’s site was very slow. We stopped waiting for who Kenya owes after 10 minutes. The Controller of Budget’s site was very slow. We stopped waiting for unpaid bills after 10 minutes.');
  });

  test('"still right" is for a last finished night that passed its checks', () => {
    const earlier = (checks: Night['checks']) => read(didNotStart(facts(idle('2027-01-01'), '2027-01-01T14:00:00Z', {}, night('2026-12-31', {}, { checks })))).readers;
    expect(earlier({ state: 'passed', total: 11 })).toBe('Wednesday night’s figures. They are all still right.');
    for (const checks of [{ state: 'failed', total: 11 } as const, { state: 'not_run', total: null } as const, null]) expect(earlier(checks)).toBe('Wednesday night’s figures. Nothing was lost.');
  });

  test('a check that failed is in the title, and nothing new is claimed', () => {
    const given = read(nightAnswer(facts(night('2026-12-31', {}, { checks: { state: 'failed', total: 11 }, pages_refreshed: false }), '2026-12-31T14:00:00Z')));
    expect(given).toMatchObject({ title: 'Everything loaded, but a check failed', line: 'The site is up.', happened: 'Every source was read, but a check found a problem.',
      readers: 'The pages weren’t refreshed, so they could be up to a day behind.', todo: 'Look at the whole night to see what the check found.' });
    expect(JSON.stringify(given)).not.toMatch(/Nothing new|updated/);
  });

  test('a locked account is the thing to fix, whatever happened last night', () => {
    for (const newest of [night('2026-12-30'), night('2026-12-30', some(THREE))]) {
      const given = nightAnswer(facts(newest, '2026-12-30T14:00:00Z', { waiting: LOCKED }));
      expect(given.says[2].text).toBe('Fix the billing on GitHub.');
      expect(given.buttons[0]).toBe('billing');
    }
    expect(GITHUB_BILLING).toBe('https://github.com/settings/billing');
  });

  test.each([['one', { audits: ['failed', TEN] }, 'We try it again tonight.'], ['two', { audits: ['failed', TEN], population: ['failed', TEN] }, 'We try both again tonight.']])('%s to try again', (_, missed, words) => {
    expect(someMissed(facts(night('2026-12-30', some(missed)), '2026-12-30T14:00:00Z')).says[2].text).toBe(`Nothing yet. ${words}`);
  });

  test('the site’s own state is never assumed', () => {
    const line = (health: Facts['health']) => didNotStart(facts(idle('2027-01-01'), '2027-01-01T14:00:00Z', { health }, night('2026-12-31'))).line;
    expect(line(undefined)).toBe('');
    expect(line({ ...HEALTH, website: { state: 'down', addresses: [] } })).toBe('The site didn’t open when we checked.');
    expect(line({ ...HEALTH, website: { state: 'unknown', addresses: [] } })).toBe('We can’t tell right now if the site is up.');
  });
});

describe('time, where the reader is', () => {
  test('in Nairobi the load is due in the morning', () => {
    const given = facts(idle('2027-01-01'), '2027-01-01T06:00:00Z', { timeZone: 'Africa/Nairobi' }, night('2026-12-31'));
    expect(read(didNotStart(given))).toMatchObject({
      title: 'Last night’s load didn’t start', readers: 'Thursday morning’s figures. They are all still right.', todo: 'Fix the billing on GitHub. The next load starts tomorrow at 5 am.',
    });
  });

  test('after this evening’s load the next one is tomorrow night', () => {
    const given = facts(night('2027-01-01'), '2027-01-01T04:30:00Z');
    expect(read(allLoaded(given))).toMatchObject({ title: 'Everything loaded tonight', box: 'Tonight’s load', todo: 'Nothing. The next load starts tomorrow night at 8 pm.', readers: 'The findings, governors and loans from tonight’s load. Budget figures change only when you put a report on the site.' });
  });

  test('figures from more than a week ago have a date', () => {
    const off = Array.from({ length: 8 }, (_, i) => idle(`2027-01-0${8 - i}`));
    const given = facts(off[0], '2027-01-08T14:00:00Z', {}, ...off.slice(1), night('2026-12-31'));
    expect(didNotStart(given).line).toBe('The site is up and showing the figures of 30 December.');
  });

  test('today’s date, and the months of the nights', () => {
    expect(today(new Date('2027-01-01T14:00:00Z'), timeZone)).toBe('Friday 1 January 2027');
    expect(monthsOf([night('2026-12-31'), night('2026-12-30')], timeZone)).toBe('December');
    expect(monthsOf([night('2027-01-03'), night('2026-12-30')], timeZone)).toBe('December and January');
  });
});

test('every source of the night has a name to say', () => { expect([...NAMED_SOURCES].sort()).toEqual([...NAMES].sort()); });

test('where posting is on and off', () => {
  const on = (facebook: boolean, instagram: boolean, posted = 0) => postsLine({ scheduled: 0, posted, platforms: [{ platform: 'facebook', on: facebook }, { platform: 'instagram', on: instagram }] });
  expect(on(false, false)).toBe('Nothing has ever been posted. Posting is off on Facebook and Instagram.');
  expect(on(true, false, 2)).toBe('Posting is on for Facebook. Posting is off on Instagram.');
  expect(on(true, true, 2)).toBe('Posting is on for Facebook and Instagram.');
});

describe('a source somebody switched off', () => {
  /** The same night with one source switched off: not in the count, and nobody missed it. */
  const without = (given: Night, off: string): Night => {
    const sources = given.sources.map(row => row.source === off ? { ...row, state: 'switched_off' as const, reason: why('switched_off', 'You switched it off.') } : row);
    return { ...given, sources, sources_total: given.sources_total - 1, sources_loaded: sources.filter(row => row.state === 'loaded').length };
  };

  test('is never one of the sources that didn’t load', () => {
    const two = night('2026-12-30', some({ counties_budget: ['failed', TEN], fiscal_summary: ['cut_off', NO_TIME] }));
    const answer = read(nightAnswer(facts(without(two, 'pending_bills'), '2026-12-30T14:00:00Z')));
    expect(answer.title).toBe('2 of 14 sources didn’t load');
    expect(answer.slip).toEqual(expect.arrayContaining(['Sources loaded: 12 of 14', 'Failed: 2 (wrong)', '[2 failed]']));
    expect(answer.happened).not.toMatch(/npaid bills/);
    expect(answer.todo).toBe('Nothing yet. We try both again tonight.');
  });

  test('and the page doesn’t say that every source was read', () => {
    const answer = read(nightAnswer(facts(without(night('2026-12-31'), 'pending_bills'), '2026-12-31T14:00:00Z')));
    expect(answer.title).toBe('Everything loaded last night');
    expect(answer.slip).toContain('Sources loaded: 14 of 14');
    expect(answer.happened).toBe('Every source that is switched on was read and every check passed.');
  });

  test('and the heading over the bars is true for every one of them', () => {
    const one = without(night('2026-12-31'), 'pending_bills'), two = without(one, 'population');
    expect(outOf([night('2026-12-30'), night('2026-12-29')])).toBe('15');
    expect(outOf([one, night('2026-12-30'), night('2026-12-29')])).toBe('14 or 15');
    expect(outOf([one, one])).toBe('14');
    expect(outOf([night('2027-01-01'), two, one, one])).toBe('13 to 15');
  });
});
