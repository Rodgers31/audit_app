import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api/axios';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { count, object, text } from './audit';

/** What the server found. A part it could not read is `null` or "unknown", never "up" and never 0. */
export interface Health {
  checked_at: string | null;
  /** Something is being read right now: ask again in a moment */
  checking: boolean;
  website: { state: 'up' | 'down' | 'unknown'; addresses: { address: string; state: 'up' | 'down' | 'unknown' }[] };
  database: { state: 'up' | 'down'; findings: number | null; counties: number | null; loans: number | null };
  github: { state: 'ok' | 'locked' | 'unreadable'; asked_at: string | null; last_load: 'on_time' | 'late' | 'not_started' | null } | null;
  errors: { state: PartState; found: { new: number; more: boolean } | null };
  visitors: { state: PartState; now: 'normal' | 'jump' | null };
  version: { state: PartState; since: string | null; updates_waiting: number | null; updates_asked_at: string | null };
  posts: { scheduled: number; posted: number; platforms: { platform: string; on: boolean }[] } | null;
  readers: { sign_ups: number; confirmed: number; newsletters_sent: number } | null;
  /** Which emails really go out today. `null` when that can't be read. */
  emails: { site_down: boolean; load_not_started: boolean } | null;
}
export type PartState = 'ok' | 'unknown' | 'not_connected';

const wrong = () => new Error('Invalid admin answer');
const orNull = <T,>(value: unknown, read: (value: unknown) => T): T | null => value === null ? null : read(value);
const words = (value: unknown) => text(value, 80);
function yes(value: unknown): boolean {
  if (typeof value !== 'boolean') throw wrong();
  return value;
}
const oneOf = <T extends string>(...choices: readonly T[]) => (value: unknown): T => {
  if (!choices.includes(value as T)) throw wrong();
  return value as T;
};
function time(value: unknown): string {
  const moment = words(value);
  if (!/^\d{4}-\d{2}-\d{2}T.*Z$/.test(moment) || Number.isNaN(Date.parse(moment))) throw wrong();
  return moment;
}
function list<T>(value: unknown, read: (row: Record<string, unknown>) => T): T[] {
  if (!Array.isArray(value)) throw wrong();
  return value.map(row => read(object(row)));
}
const site = oneOf('up', 'down', 'unknown'), part = oneOf('ok', 'unknown', 'not_connected');

/** Refuses an answer that isn't the promised shape, so a page never says "up" by mistake. */
export function readHealth(value: unknown): Health {
  const all = object(value), website = object(all.website), database = object(all.database);
  const errors = object(all.errors), visitors = object(all.visitors), version = object(all.version);
  return {
    checked_at: orNull(all.checked_at, time), checking: yes(all.checking),
    website: { state: site(website.state), addresses: list(website.addresses, row => ({ address: words(row.address), state: site(row.state) })) },
    database: { state: oneOf('up', 'down')(database.state), findings: orNull(database.findings, count), counties: orNull(database.counties, count), loans: orNull(database.loans, count) },
    github: orNull(all.github, given => {
      const github = object(given);
      return { state: oneOf('ok', 'locked', 'unreadable')(github.state), asked_at: orNull(github.asked_at, time), last_load: orNull(github.last_load, oneOf('on_time', 'late', 'not_started')) };
    }),
    errors: { state: part(errors.state), found: orNull(errors.found, given => ({ new: count(object(given).new), more: yes(object(given).more) })) },
    visitors: { state: part(visitors.state), now: orNull(visitors.now, oneOf('normal', 'jump')) },
    version: { state: part(version.state), since: orNull(version.since, time), updates_waiting: orNull(version.updates_waiting, count), updates_asked_at: orNull(version.updates_asked_at, time) },
    posts: orNull(all.posts, given => {
      const posts = object(given);
      return { scheduled: count(posts.scheduled), posted: count(posts.posted), platforms: list(posts.platforms, row => ({ platform: words(row.platform), on: yes(row.on) })) };
    }),
    readers: orNull(all.readers, given => {
      const readers = object(given);
      return { sign_ups: count(readers.sign_ups), confirmed: count(readers.confirmed), newsletters_sent: count(readers.newsletters_sent) };
    }),
    emails: orNull(all.emails, given => ({ site_down: yes(object(given).site_down), load_not_started: yes(object(given).load_not_started) })),
  };
}

const MOMENT = 2_000;
export const healthKey = (user: string | undefined) => ['admin', 'health', user] as const;
/** `again` has the server look again now. The answer comes with a later question. */
export const askHealth = async (again: boolean, signal?: AbortSignal) =>
  readHealth((await api.get('/admin/health', { params: again ? { again: true } : undefined, signal })).data);

/** Is the site OK? The server looks in the background, so while it does, ask again in a moment. */
export function useHealth() {
  const { isAdmin } = useAdmin();
  const { user } = useAuth();
  return useQuery({
    queryKey: healthKey(user?.id),
    queryFn: ({ signal }) => askHealth(false, signal),
    enabled: isAdmin && !!user?.id,
    staleTime: 60_000,
    refetchInterval: query => query.state.data?.checking ? MOMENT : false,
    retry: 1,
  });
}

/* ── The words ── */

export type Tone = 'good' | 'bad' | 'unsure';
export interface Told { value: string; tone: Tone; note: string }

const UNSURE: Told = { value: 'Can’t tell', tone: 'unsure', note: 'We can’t tell right now.' };
const NOT_CONNECTED = (what: string): Told => ({ value: 'Not connected yet', tone: 'unsure', note: `It needs a key before we can read ${what}.` });
export const number = new Intl.NumberFormat('en-US');
export const many = (amount: number, one: string, more = `${one}s`) => `${number.format(amount)} ${amount === 1 ? one : more}`;
const and = (names: readonly string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** One line each. `short` is the note on Today, where there is little room. */
export function websiteLine({ website }: Health, short = false): Told {
  const down = website.addresses.filter(row => row.state === 'down').map(row => row.address);
  const all = website.addresses.map(row => row.address);
  if (website.state === 'up') return { value: 'Up', tone: 'good', note: short ? 'Both addresses open' : `${and(all)} both open.` };
  if (website.state === 'down') return { value: 'Down', tone: 'bad', note: `${down.length === all.length ? 'Neither address opens' : `${and(down)} doesn’t open`}${short ? '' : '.'}` };
  return short ? { ...UNSURE, note: 'Right now' } : UNSURE;
}
/** This answer came from the server, so it is up. */
export const serverLine = (short = false): Told => ({ value: 'Up', tone: 'good', note: short ? 'Answering' : 'It answers the website’s requests.' });
export function databaseLine({ database }: Health): Told {
  const { findings, counties, loans } = database;
  if (database.state === 'down' || findings === null || counties === null || loans === null) return { value: 'Down', tone: 'bad', note: 'It doesn’t answer.' };
  return { value: 'Up', tone: 'good', note: `${many(findings, 'finding')}, ${many(counties, 'county', 'counties')}, ${many(loans, 'loan')}.` };
}
export function githubLine({ github }: Health, short = false): Told {
  if (github?.state === 'locked') return { value: 'Locked', tone: 'bad', note: short ? 'Account locked over billing' : 'The account is locked over billing. The nightly load and new versions can’t run.' };
  if (!github || github.state === 'unreadable') return short ? { ...UNSURE, note: 'Right now' } : UNSURE;
  if (github.last_load === 'not_started') return { value: 'Didn’t start', tone: 'bad', note: short ? 'The last load' : 'It didn’t start the last load.' };
  const said = { on_time: ['Started on time', 'It started the last load on time.'], late: ['Started late', 'It started the last load late.'] } as const;
  const [brief, full] = github.last_load ? said[github.last_load] : ['Answering', 'It answers.'];
  return { value: 'Working', tone: 'good', note: short ? brief : full };
}
export function errorsLine({ errors }: Health, short = false): Told {
  if (errors.state === 'not_connected') return short ? { ...NOT_CONNECTED(''), value: 'Not yet', note: 'Not connected yet' } : NOT_CONNECTED('the error log');
  if (errors.state === 'unknown' || !errors.found) return short ? { ...UNSURE, note: 'Right now' } : UNSURE;
  const { new: fresh, more } = errors.found;
  const value = `${fresh}${more ? ' or more' : ''} new`;
  if (!fresh) return { value, tone: 'good', note: short ? 'Since yesterday' : 'Nothing new since yesterday.' };
  return { value, tone: 'bad', note: short ? 'Since yesterday' : `${more ? 'At least ' : ''}${many(fresh, 'new problem')} since yesterday.` };
}
export function visitorsLine({ visitors }: Health): Told {
  if (visitors.state === 'not_connected') return NOT_CONNECTED('the visitors');
  if (visitors.state === 'unknown' || !visitors.now) return UNSURE;
  return visitors.now === 'normal' ? { value: 'Normal', tone: 'good', note: 'No sudden jump from robots.' } : { value: 'A jump', tone: 'bad', note: 'Many more robots than usual are on the site.' };
}

/** What a reader needs is the website, the server and the database. */
export function everythingLine(health: Health): string {
  const website = websiteLine(health), database = databaseLine(health);
  if (website.tone === 'bad') return 'The website doesn’t open for everybody.';
  if (database.tone === 'bad') return 'The database doesn’t answer, so pages have no new figures.';
  return website.tone === 'good' ? 'Everything a reader needs is working.' : 'We can’t tell right now if the website opens.';
}

/** What an email does when something breaks. Only what really goes out. */
export function emailsLine({ emails }: Health): string {
  if (!emails) return 'We can’t tell right now if you get an email.';
  if (emails.site_down && emails.load_not_started) return 'You get an email when the site goes down or the load doesn’t start.';
  if (emails.site_down) return 'You get an email when the site goes down. You don’t get one when the load doesn’t start.';
  if (emails.load_not_started) return 'You get an email when the load doesn’t start. You don’t get one when the site goes down.';
  return 'You don’t get an email yet when the site goes down or the load doesn’t start.';
}
