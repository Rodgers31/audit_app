import type { Health } from '@/lib/admin/health';
import type { Night, NightSource, Nights, Reason, SourceState, Waiting } from '@/components/admin/kit/types';

/** Made-up facts in the shapes the server promises, close to the nights of December 2026. */
export const NAMES = ['audits', 'counties_budget', 'county_officials', 'debt_timeline', 'economic_indicators', 'fiscal_summary', 'imf_weo', 'learning_hub',
  'national_budget', 'national_debt', 'national_gdp', 'pending_bills', 'population', 'revenue_by_source', 'stalled_projects'];
type Missed = Record<string, [SourceState, Reason | null]>;
export const why = (code: string, text = ''): Reason => ({ code, text });
export const TEN = why('took_too_long', 'It took too long. We stopped after 10 minutes.');
export const SLOW = why('publisher_too_slow', 'Their site was too slow. We stopped after 10 minutes.');
export const NO_TIME = why('time_used_up', 'The earlier sources used up the time. This one was cut off.');

export function night(date: string, missed: Missed = {}, more: Partial<Night> = {}): Night {
  const sources = NAMES.map((source): NightSource => ({
    source, state: missed[source] ? missed[source][0] : 'loaded', reason: missed[source]?.[1] ?? null,
    started_at: `${date}T02:10:00Z`, finished_at: `${date}T02:20:00Z`, minutes: 10, job_id: 1,
  }));
  const many = Object.keys(missed).length;
  return {
    night: date, due_at: `${date}T02:00:00Z`, state: !many ? 'loaded' : many === NAMES.length ? 'failed' : 'partly',
    started_at: `${date}T02:10:16Z`, finished_at: `${date}T03:00:10Z`, run_finished_at: `${date}T03:05:07Z`,
    sources_total: NAMES.length, sources_loaded: NAMES.length - many, checks: { state: 'passed', total: 11 }, pages_refreshed: true,
    reason: null, record_url: null, github: 'ok', github_asked_at: `${date}T13:00:00Z`, sources, ...more,
  };
}
const nothing = (state: SourceState | null) => NAMES.map((source): NightSource => ({ source, state, reason: null, started_at: null, finished_at: null, minutes: null, job_id: null }));
export const idle = (date: string, more: Partial<Night> = {}) => night(date, {}, {
  state: 'not_started', started_at: null, finished_at: null, run_finished_at: null, sources_loaded: 0, sources: nothing('not_started'),
  checks: { state: 'not_run', total: null }, pages_refreshed: false, reason: why('github_billing_lock'), ...more,
});
export const due = (date: string, more: Partial<Night> = {}) => idle(date, { state: 'due', sources: nothing(null), checks: null, pages_refreshed: null, reason: null, ...more });

export const nightsOf = (newest: Night, ...earlier: Night[]): Nights => {
  const next = new Date(Date.parse(newest.due_at) + 86_400_000).toISOString().replace('.000', '');
  return { nights: [newest, ...earlier], next_due_at: next, github: newest.github, github_asked_at: newest.github_asked_at };
};

export const HEALTH: Health = {
  checked_at: '2027-01-01T14:00:00Z', checking: false,
  website: { state: 'up', addresses: [{ address: 'auditgava.com', state: 'up' }, { address: 'auditgava.org', state: 'up' }] },
  database: { state: 'up', findings: 9539, counties: 47, loans: 102 },
  github: { state: 'ok', asked_at: '2027-01-01T13:55:00Z', last_load: 'on_time' },
  errors: { state: 'ok', found: { new: 0, more: false } }, visitors: { state: 'ok', now: 'normal' },
  version: { state: 'ok', since: '2026-12-29T18:21:00Z', updates_waiting: 1, updates_asked_at: '2027-01-01T13:55:00Z' },
  posts: { scheduled: 0, posted: 0, platforms: [{ platform: 'facebook', on: false }, { platform: 'instagram', on: false }] },
  readers: { sign_ups: 3, confirmed: 0, newsletters_sent: 0 }, emails: { site_down: true, load_not_started: true },
};
export const WAITING: Waiting = {
  posts_to_check: { count: 3, oldest_at: '2026-11-01T18:00:00Z' }, findings_held_back: { count: 2 }, new_reports: { count: 1 }, mistakes: { on: false, count: null },
  github: { state: 'ok', url: null, asked_at: '2027-01-01T13:55:00Z' },
};
export const LOCKED: Waiting = { ...WAITING, github: { state: 'locked', url: null, asked_at: '2027-01-01T13:55:00Z' } };

/* ── The same facts for the browser tests, as the three drawn mornings ── */

const LOADED: Record<string, number> = { 19: 7, 20: 12, 21: 12, 22: 11, 23: 9, 24: 14, 25: 13, 26: 15, 27: 11, 28: 14, 29: 10 };
const missing = (many: number): Missed => Object.fromEntries(NAMES.slice(0, many).map(name => [name, ['no_answer', SLOW]]));
const THREE: Missed = { counties_budget: ['no_answer', SLOW], pending_bills: ['no_answer', SLOW], fiscal_summary: ['cut_off', NO_TIME] };
const before = Object.entries(LOADED).map(([day, loaded]) => night(`2026-12-${day}`, missing(NAMES.length - loaded))).reverse();
const bad = night('2026-12-30', THREE, { checks: { state: 'failed', total: 11 }, pages_refreshed: false });
const good = night('2026-12-31', {}, { started_at: '2026-12-31T02:09:30Z', run_finished_at: '2026-12-31T02:51:49Z' });

/** What each drawn morning knew, and the time it was. */
export const MORNINGS = {
  Main: { now: '2027-01-01T14:00:00Z', nights: nightsOf(idle('2027-01-01'), good, bad, ...before), waiting: LOCKED, health: { ...HEALTH, github: { ...HEALTH.github!, state: 'locked' as const, last_load: 'not_started' as const } } },
  TodayGood: { now: '2026-12-31T14:00:00Z', nights: nightsOf(good, bad, ...before), waiting: WAITING, health: HEALTH },
  TodayBad: { now: '2026-12-30T14:00:00Z', nights: nightsOf(bad, ...before), waiting: WAITING, health: HEALTH },
};
export const ALERT_SETTINGS = {
  choices: { load_not_started: true, site_down: true, three_nights: true, post_not_out: true, mistake_reported: true, post_waiting: true, morning: true },
  time_zone: 'America/Chicago', off: null as null | 'switched_off' | 'no_email',
  note: { subject: 'Last night’s load didn’t start', lines: ['GitHub locked the account over billing. The site is up and showing Wednesday’s figures.', '3 posts are waiting for you.'] },
};
const respond = (data: unknown) => Response.json(data, { headers: { 'Cache-Control': 'private,no-store' } });
/** Answers for this card's own addresses, or nothing for anybody else's. */
export function today(path: string): Response | undefined {
  if (path === '/admin/health') return respond({ ...MORNINGS.Main.health, checked_at: new Date().toISOString(), server: { state: 'up' } });
  if (path === '/admin/alerts') return respond(ALERT_SETTINGS);
}
