import type { Night, NightSource, Nights, Waiting } from '@/components/admin/kit/types';
import type { StampTone } from '@/components/kit';
import type { Health } from './health';
import { clock, nightDate } from './nights';
import { canBeAdded, type NewReports } from './newReports';
import type { Reports } from './reports';
import { broughtToReaders, BUDGET_WAITS } from './sources';

/**
 * How did last night go? One function for each case, and each only says what
 * the record says. What nobody knows is said too, never left out or guessed.
 */
export interface Answer {
  title: string;
  /** After today's date, under the title */
  line: string;
  /** The heading of the box: the night may be this evening's */
  box: string;
  slip: {
    title: string;
    lines: { label: string; value: string; wrong?: boolean }[];
    total: { label: string; value: string };
    stamp: { text: string; tone: StampTone };
  };
  says: { label: 'What happened' | 'What readers see' | 'What to do'; text: string }[];
  /** The buttons, the main one first */
  buttons: ('billing' | 'night' | 'again' | 'report')[];
}

export interface Facts {
  nights: Nights;
  /** `undefined` while it loads or when it can't be read */
  health?: Health;
  waiting?: Waiting;
  /** Which sources the next night won't read. Left out when it isn't known. */
  reports?: Pick<Reports, 'switched_off'>;
  /** The reports that are out while their site keeps them from us. Left out when that isn't known. */
  newReports?: Pick<NewReports, 'out'>;
  now: Date;
  /** Only for tests. Left out, it is the reader's own. */
  timeZone?: string;
}

/* ── Names ── */

/** How a source is said inside a sentence, and whose site it is read from. */
const SOURCES: Record<string, { name: string; site?: string }> = {
  audits: { name: 'the Auditor-General’s findings', site: 'The Auditor-General’s site' },
  counties_budget: { name: 'county budgets', site: 'The Controller of Budget’s site' },
  county_officials: { name: 'governors', site: 'The Council of Governors’ site' },
  debt_timeline: { name: 'debt over the years', site: 'The Central Bank’s site' },
  economic_indicators: { name: 'prices and jobs' },
  fiscal_summary: { name: 'yearly budget totals', site: 'The National Treasury’s site' },
  imf_weo: { name: 'forecasts', site: 'The IMF’s site' },
  learning_hub: { name: 'the Learn pages' },
  national_budget: { name: 'national spending', site: 'The Controller of Budget’s site' },
  national_debt: { name: 'who Kenya owes', site: 'The National Treasury’s site' },
  national_gdp: { name: 'the size of the economy', site: 'The World Bank’s site' },
  pending_bills: { name: 'unpaid bills', site: 'The Controller of Budget’s site' },
  population: { name: 'population' },
  revenue_by_source: { name: 'taxes by type', site: 'The Revenue Authority’s site' },
  stalled_projects: { name: 'stalled projects', site: 'The Controller of Budget’s site' },
};
export const NAMED_SOURCES = Object.keys(SOURCES);

export const GITHUB_BILLING = 'https://github.com/settings/billing';

const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
const WORDS = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const inWords = (amount: number) => WORDS[amount] ?? String(amount);

/** "a", "a and b", "a, b and c", "a, b and 4 others" */
function names(rows: readonly NightSource[]): string {
  const all = rows.map(row => SOURCES[row.source]?.name ?? row.source.replaceAll('_', ' '));
  const shown = all.length > 3 ? [...all.slice(0, 2), `${all.length - 2} others`] : all;
  return shown.length < 2 ? shown.join('') : `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`;
}

/* ── Time, where the reader is ── */

const localDay = (moment: string | Date, timeZone?: string) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(moment));
const localHour = (moment: string, timeZone?: string) => Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone }).format(new Date(moment)));
const weekday = (moment: string, timeZone?: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone }).format(new Date(moment));
/** "8 pm", and "8:30 pm" when there are minutes */
const shortClock = (moment: string, timeZone?: string) => clock(moment, timeZone).replace(':00 ', ' ');

/** "Friday 1 January 2027" */
export const today = (now: Date, timeZone?: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone }).format(now).replace(',', '');

/** "December", or "December and January" when the nights cross into a new month. */
export function monthsOf(nights: readonly Night[], timeZone?: string): string {
  const month = (night: Night) => nightDate(night.due_at, timeZone).replace(/^\d+ /, '');
  return Array.from(new Set([...nights].reverse().map(month))).join(' and ');
}

/** How many sources a night had, true for all of them: "15", or "14 or 15" once one was switched off or on. */
export function outOf(nights: readonly Night[]): string {
  const totals = nights.map(night => night.sources_total), fewest = Math.min(...totals), most = Math.max(...totals);
  return fewest === most ? `${most}` : `${fewest} ${most - fewest === 1 ? 'or' : 'to'} ${most}`;
}

/** Is the newest night this evening's? In Nairobi the load is due in the morning, and that is still "last night". */
const isTonight = (night: Night, now: Date, timeZone?: string) =>
  localDay(night.due_at, timeZone) === localDay(now, timeZone) && localHour(night.due_at, timeZone) >= 17;

/** "tonight at 8 pm", "tomorrow at 5 am" */
function nextLoad({ nights, now, timeZone }: Facts): string {
  const due = nights.next_due_at, at = shortClock(due, timeZone);
  if (localDay(due, timeZone) !== localDay(now, timeZone)) return localHour(due, timeZone) >= 17 ? `tomorrow night at ${at}` : `tomorrow at ${at}`;
  return localHour(due, timeZone) >= 17 ? `tonight at ${at}` : `today at ${at}`;
}
const againWhen = (facts: Facts) => nextLoad(facts).replace(/ at .*/, '');

/* ── What the rest of the record says ── */

const locked = ({ waiting, nights }: Facts) => waiting?.github?.state === 'locked' || nights.nights[0]?.reason?.code === 'github_billing_lock';

/** The site's own state. `rest` is only said of a site that is up. */
function siteLine({ health }: Facts, rest = ''): string {
  if (!health) return '';
  if (health.website.state === 'up') return `The site is up${rest}.`;
  return health.website.state === 'down' ? 'The site didn’t open when we checked.' : 'We can’t tell right now if the site is up.';
}

/** The newest earlier night that loaded anything: its figures are the ones on the site. */
const figuresFrom = (earlier: readonly Night[]) => earlier.find(night => night.sources_loaded > 0 && (night.state === 'loaded' || night.state === 'partly'));

/** "Wednesday night’s figures", or "The figures of 20 December" when that is more than a week ago. */
function whoseFigures(earlier: readonly Night[], now: Date, timeZone?: string): string | null {
  const night = figuresFrom(earlier);
  if (!night) return null;
  if (now.getTime() - Date.parse(night.due_at) > 6.5 * 86_400_000) return `the figures of ${nightDate(night.due_at, timeZone)}`;
  return `${weekday(night.due_at, timeZone)} ${localHour(night.due_at, timeZone) >= 17 ? 'night’s' : 'morning’s'} figures`;
}

/** What readers see when this night brought nothing. "Still right" only when the last finished night passed its checks. */
function olderFigures({ nights, now, timeZone }: Facts): string {
  const earlier = nights.nights.slice(1), whose = whoseFigures(earlier, now, timeZone);
  if (!whose) return 'The figures we already had. Nothing was lost.';
  const finished = earlier.find(night => night.state === 'loaded' || night.state === 'partly' || night.state === 'failed');
  return `${capital(whose)}. ${finished?.checks?.state === 'passed' ? 'They are all still right.' : 'Nothing was lost.'}`;
}
function showing(facts: Facts): string {
  const whose = whoseFigures(facts.nights.nights.slice(1), facts.now, facts.timeZone);
  return whose ? ` and showing ${whose}` : '';
}

/** The sentences for why some did not load. A publisher is blamed only when the record does. */
function whyMissed(missed: readonly NightSource[]): string {
  const by = new Map<string, NightSource[]>();
  for (const row of missed) {
    const code = row.reason?.code ?? 'none';
    // A publisher's fault is said of that publisher, so each site has its own sentence.
    const key = code.startsWith('publisher_') || code === 'download_unfinished' ? `${code}|${SOURCES[row.source]?.site ?? row.source}` : code;
    by.set(key, [...(by.get(key) ?? []), row]);
  }
  const minutes = (rows: readonly NightSource[]) => {
    const all = new Set(rows.map(row => row.reason?.text.match(/after (\d+ minutes?)/)?.[1]));
    return all.size === 1 ? Array.from(all)[0] : undefined;
  };
  const sentence = (key: string, rows: readonly NightSource[], first: boolean): string => {
    const code = key.split('|')[0], what = names(rows), one = rows.length === 1, long = minutes(rows);
    const site = SOURCES[rows[0].source]?.site ?? `The site for ${what}`;
    switch (code) {
      case 'publisher_too_slow': return `${site} was very slow. ${long ? `We stopped waiting for ${what} after ${long}${one ? '' : ' each'}.` : `We stopped waiting for ${what}.`}`;
      case 'took_too_long': return `${capital(what)} took too long. We stopped ${one ? 'it' : 'each'}${long ? ` after ${long}` : ''}.`;
      case 'time_used_up': return first ? `There was no time left for ${what}.` : `That left no time for ${what}.`;
      case 'publisher_asked_human': return `${site} asked us to prove we are human, so we left without ${what}.`;
      case 'publisher_turned_away': return `${site} turned us away, so we left without ${what}.`;
      case 'publisher_down': return `${site} was down, so we left without ${what}.`;
      case 'download_unfinished': return `The report for ${what} didn’t finish downloading.`;
      case 'no_report_listed': return `We found no report for ${what}.`;
      case 'figures_not_matched': return `The new figures for ${what} didn’t match a checked report, so we kept the old ones.`;
      default: return `${capital(what)} didn’t load, and we don’t know why.`;
    }
  };
  // What ran out of time comes last, because the others are what used it up.
  const order = Array.from(by).sort(([a], [b]) => Number(a === 'time_used_up') - Number(b === 'time_used_up'));
  return order.map(([key, rows], i) => sentence(key, rows, i === 0)).join(' ');
}

/** The other sources' figures reach a page only when the pages were refreshed. */
const restOf = (refreshed: boolean | null) => refreshed === true ? ''
  : refreshed === false ? ' The pages weren’t refreshed, so the rest could be up to a day behind.'
    : ' We can’t tell if the pages were refreshed, so the rest could be up to a day behind.';

/* ── The slip ── */

const UNKNOWN = 'can’t tell';
const at = (moment: string | null, timeZone?: string) => moment ? clock(moment, timeZone) : UNKNOWN;
const pages = (refreshed: boolean | null) => refreshed === null ? 'Can’t tell' : refreshed ? 'Refreshed' : 'Not refreshed';
const slipTitle = (night: Night, timeZone?: string) => `Night of ${nightDate(night.due_at, timeZone)}`;
const loadedOf = (night: Night) => `${night.sources_loaded} of ${night.sources_total}`;

function checksLine({ checks }: Night): Answer['slip']['lines'][number] {
  if (!checks) return { label: 'Checks', value: UNKNOWN };
  if (checks.state === 'not_run') return { label: 'Checks', value: 'not run' };
  if (checks.state === 'failed') return { label: 'Checks', value: 'a problem', wrong: true };
  return checks.total ? { label: 'Checks passed', value: `${checks.total} of ${checks.total}` } : { label: 'Checks', value: 'passed' };
}

const box = (facts: Facts) => isTonight(facts.nights.nights[0], facts.now, facts.timeZone) ? 'Tonight’s load' : 'Last night’s load';
const fixOr = (facts: Facts, text: string) => locked(facts) ? 'Fix the billing on GitHub.' : text;
const fixFirst = (facts: Facts, ...buttons: Answer['buttons']): Answer['buttons'] => locked(facts) ? ['billing', ...buttons] : buttons;

/* ── The eight cases ── */

/** 1. Every source loaded. The checks and the pages can still have gone wrong. */
export function allLoaded(facts: Facts): Answer {
  const [night] = facts.nights.nights, { timeZone } = facts;
  const checks = night.checks?.state, tonight = isTonight(night, facts.now, timeZone);
  const fine = checks === 'passed' && night.pages_refreshed === true;
  const brought = broughtToReaders(night.sources);
  const every = night.sources.some(row => row.state === 'switched_off') ? 'Every source that is switched on' : 'Every source';
  return {
    title: checks === 'failed' ? 'Everything loaded, but a check failed' : `Everything loaded ${tonight ? 'tonight' : 'last night'}`,
    line: fine && facts.health?.website.state === 'up' ? 'The site is up to date.' : siteLine(facts),
    box: box(facts),
    slip: {
      title: slipTitle(night, timeZone),
      lines: [{ label: 'Started', value: at(night.started_at, timeZone) }, { label: 'Finished', value: at(night.run_finished_at ?? night.finished_at, timeZone) },
        { label: 'Sources loaded', value: loadedOf(night) }, checksLine(night)],
      total: { label: 'Pages', value: pages(night.pages_refreshed) },
      stamp: checks === 'failed' ? { text: 'Check failed', tone: 'bad' } : { text: 'All loaded', tone: 'good' },
    },
    says: [
      { label: 'What happened', text: checks === 'passed' ? `${every} was read and every check passed.`
        : checks === 'failed' ? `${every} was read, but a check found a problem.`
          : checks === 'not_run' ? `${every} was read, but the checks didn’t run.` : `${every} was read. We can’t tell right now if the checks passed.` },
      { label: 'What readers see', text: night.pages_refreshed === true ? `${brought ? `The ${brought} from ${tonight ? 'tonight’s' : 'last night’s'} load.` : 'The figures we already had.'} ${BUDGET_WAITS}`
        : night.pages_refreshed === false ? 'The pages weren’t refreshed, so they could be up to a day behind.' : 'We can’t tell if the pages were refreshed, so they could be up to a day behind.' },
      { label: 'What to do', text: fixOr(facts, checks === 'failed' ? 'Look at the whole night to see what the check found.' : `Nothing. The next load starts ${nextLoad(facts)}.`) },
    ],
    buttons: fixFirst(facts, 'night'),
  };
}

const missedOf = (night: Night) => night.sources.filter(row => row.state !== 'loaded' && row.state !== 'switched_off');
/** What the next night does about the ones that missed, and what the owner can do meanwhile. */
function nextFor({ reports, newReports, ...facts }: Facts, missed: readonly NightSource[]): string {
  const many = missed.length, all = many === 1 ? 'it' : many === 2 ? 'both' : `all ${inWords(many)}`;
  // One that was switched off since isn't tried again, so it isn't promised.
  const again = missed.filter(row => !reports?.switched_off?.includes(row.source));
  const next = again.length === many ? `Nothing yet. We try ${all} again ${againWhen(facts)}.`
    : again.length ? `Nothing yet. We try ${names(again)} again ${againWhen(facts)}. You switched the rest off.` : `Nothing. You switched ${all} off, so the next load leaves ${many === 1 ? 'it' : 'them'} out.`;
  const kept = keptOut({ newReports }, missed);
  return !kept.length ? next : `${next} ${kept.some(row => row.reason!.code !== 'publisher_asked_human') ? 'If the site stays slow' : 'If the site keeps asking that'}, add the report yourself.`;
}
/** The ones whose site kept our computer out, while a newer report than ours is there to get. */
const keptOut = ({ newReports }: Pick<Facts, 'newReports'>, missed: readonly NightSource[]) =>
  missed.filter(row => ['publisher_too_slow', 'publisher_asked_human'].includes(row.reason?.code ?? '') && canBeAdded(newReports, row.source));

function partly(facts: Facts, line: string, see: string): Answer {
  const [night] = facts.nights.nights, { timeZone } = facts, missed = missedOf(night), many = missed.length;
  return {
    title: night.sources_loaded ? `${many} of ${night.sources_total} sources didn’t load` : `None of the ${night.sources_total} sources loaded`,
    line, box: box(facts),
    slip: {
      title: slipTitle(night, timeZone),
      lines: [{ label: 'Started', value: at(night.started_at, timeZone) }, { label: 'Finished', value: at(night.run_finished_at ?? night.finished_at, timeZone) },
        { label: 'Sources loaded', value: loadedOf(night) }, { label: 'Failed', value: String(many), wrong: true }],
      total: { label: 'Pages', value: pages(night.pages_refreshed) },
      stamp: { text: night.sources_loaded ? `${many} failed` : 'All failed', tone: 'bad' },
    },
    says: [
      { label: 'What happened', text: whyMissed(missed) },
      { label: 'What readers see', text: see },
      { label: 'What to do', text: fixOr(facts, nextFor(facts, missed)) },
    ],
    buttons: fixFirst(facts, 'night', ...(!locked(facts) && keptOut(facts, missed).length ? ['report' as const] : [])),
  };
}

/** 2. Some did not load, but at least half did. */
export function someMissed(facts: Facts): Answer {
  const [night] = facts.nights.nights, many = missedOf(night).length, one = many === 1;
  const site = siteLine(facts), those = one ? 'That one shows' : `Those ${inWords(many)} show`;
  return partly(facts, `${site}${site && ' '}${those} the figures we already had.`,
    `The figures we already had for ${one ? 'that one' : `those ${inWords(many)}`}.${restOf(night.pages_refreshed)} Nothing was lost.`);
}

/** 3. More than half did not load, or none did. */
export function mostMissed(facts: Facts): Answer {
  const [night] = facts.nights.nights, loaded = night.sources_loaded;
  const site = siteLine(facts);
  if (!loaded) return partly(facts, siteLine(facts, showing(facts)), olderFigures(facts));
  return partly(facts, `${site}${site && ' '}Most of it shows the figures we already had.`,
    `Mostly the figures we already had. Only ${inWords(loaded)} ${loaded === 1 ? 'source is' : 'sources are'} new.${restOf(night.pages_refreshed)} Nothing was lost.`);
}

/** 4. It did not start. */
export function didNotStart(facts: Facts): Answer {
  const [night] = facts.nights.nights, { timeZone } = facts;
  const why = night.reason?.code;
  const happened = why === 'github_billing_lock' ? 'GitHub starts the nightly load. It has locked the account over a billing problem, so nothing could start.'
    : why === 'github_no_start' ? 'GitHub starts the nightly load. It didn’t start it, and we don’t know why.'
      : night.github === 'ok' ? 'GitHub says it started the load, but no source was read. We don’t know why.'
        : 'No source was read. We can’t reach GitHub’s record right now, so we don’t know why.';
  const next = `The next load starts ${nextLoad(facts)}.`;
  return {
    title: `${isTonight(night, facts.now, timeZone) ? 'Tonight’s' : 'Last night’s'} load didn’t start`,
    line: siteLine(facts, showing(facts)), box: box(facts),
    slip: {
      title: slipTitle(night, timeZone),
      lines: [{ label: 'Due to start', value: clock(night.due_at, timeZone) }, { label: 'Started', value: 'no', wrong: true },
        { label: 'Sources loaded', value: loadedOf(night) }, checksLine(night)],
      total: { label: 'Pages', value: night.pages_refreshed === null ? 'Can’t tell' : 'Not touched' },
      stamp: { text: 'Didn’t start', tone: 'bad' },
    },
    says: [
      { label: 'What happened', text: happened },
      { label: 'What readers see', text: olderFigures(facts) },
      { label: 'What to do', text: why === 'github_billing_lock' || locked(facts) ? `Fix the billing on GitHub. ${next}` : `Nothing yet. ${next}` },
    ],
    buttons: why === 'github_billing_lock' || locked(facts) ? ['billing', 'again'] : ['night', 'again'],
  };
}

/** 5. It is running. */
export function runningNow(facts: Facts): Answer {
  const [night] = facts.nights.nights, { timeZone } = facts;
  return {
    title: isTonight(night, facts.now, timeZone) ? 'Tonight’s load is running' : 'Last night’s load is still running',
    line: siteLine(facts), box: box(facts),
    slip: {
      title: slipTitle(night, timeZone),
      lines: [{ label: 'Started', value: at(night.started_at, timeZone) }, { label: 'Finished', value: 'not yet' },
        { label: 'Loaded so far', value: loadedOf(night) }, { label: 'Checks', value: 'not yet' }],
      total: { label: 'Pages', value: 'Not yet' }, stamp: { text: 'Running', tone: 'warning' },
    },
    says: [
      { label: 'What happened', text: `${night.started_at ? `It started at ${clock(night.started_at, timeZone)}. ` : 'It has started. '}${night.sources_loaded} of ${night.sources_total} sources have loaded so far.` },
      { label: 'What readers see', text: 'The figures we already had. The pages are refreshed when it ends.' },
      { label: 'What to do', text: 'Nothing. This page looks again by itself.' },
    ],
    buttons: ['night'],
  };
}

/** 6. It is due, and has not begun yet. */
export function notBegunYet(facts: Facts): Answer {
  const [night] = facts.nights.nights, { timeZone } = facts;
  return {
    title: `${isTonight(night, facts.now, timeZone) ? 'Tonight’s' : 'Last night’s'} load hasn’t started yet`,
    line: siteLine(facts, showing(facts)), box: box(facts),
    slip: {
      title: slipTitle(night, timeZone),
      lines: [{ label: 'Due to start', value: clock(night.due_at, timeZone) }, { label: 'Started', value: 'not yet' },
        { label: 'Sources loaded', value: loadedOf(night) }, { label: 'Checks', value: 'not yet' }],
      total: { label: 'Pages', value: 'Not yet' }, stamp: { text: 'Not started yet', tone: 'warning' },
    },
    says: [
      { label: 'What happened', text: `It was due at ${shortClock(night.due_at, timeZone)}. GitHub is often a few minutes late.` },
      { label: 'What readers see', text: olderFigures(facts) },
      { label: 'What to do', text: fixOr(facts, 'Nothing. This page looks again by itself.') },
    ],
    buttons: fixFirst(facts, 'again'),
  };
}

/** 7. Our own records answer, but GitHub's can't be read: its checks and the refresh stay unknown, and so does why. */
export function githubUnread(facts: Facts): Answer {
  const answer = ownRecord(facts), [night] = facts.nights.nights;
  // While it runs or waits nobody needs GitHub yet, and "didn't start" says it in its own sentence.
  if (night.state === 'running' || night.state === 'due' || night.state === 'not_started') return answer;
  return { ...answer, says: answer.says.map(part => part.label === 'What happened' ? { ...part, text: `${part.text.replace(' We can’t tell right now if the checks passed.', '')} GitHub’s record can’t be read right now, so we can’t tell if the checks passed.` } : part),
    buttons: [...answer.buttons, 'again'] };
}

function ownRecord(facts: Facts): Answer {
  const [night] = facts.nights.nights;
  switch (night.state) {
    case 'loaded': return allLoaded(facts);
    case 'not_started': return didNotStart(facts);
    case 'running': return runningNow(facts);
    case 'due': return notBegunYet(facts);
    default: return missedOf(night).length * 2 > night.sources_total ? mostMissed(facts) : someMissed(facts);
  }
}

/** 8. Our own server can't be read. There is no slip, because there is nothing to print on it. */
export const serverUnread = { title: 'We can’t tell how last night went', line: '', unknown: 'how last night went' } as const;

/** The answer for what is known now. */
export const nightAnswer = (facts: Facts): Answer => facts.nights.nights[0].github === 'unreadable' ? githubUnread(facts) : ownRecord(facts);

/* ── Posts ── */

const PLATFORMS: Record<string, string> = { facebook: 'Facebook', instagram: 'Instagram', threads: 'Threads', x: 'X', tiktok: 'TikTok' };
const both = (rows: readonly { platform: string }[]) => {
  const all = rows.map(row => PLATFORMS[row.platform] ?? capital(row.platform));
  return all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`;
};

/** "Nothing has ever been posted. Posting is off on Facebook and Instagram." */
export function postsLine(posts: NonNullable<Health['posts']>): string {
  const on = posts.platforms.filter(row => row.on), off = posts.platforms.filter(row => !row.on);
  const said = [posts.posted ? '' : 'Nothing has ever been posted.', on.length ? `Posting is on for ${both(on)}.` : '', off.length ? `Posting is off on ${both(off)}.` : ''];
  return said.filter(Boolean).join(' ');
}
