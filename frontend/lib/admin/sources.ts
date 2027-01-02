import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { markOf, type Mark, type Night, type NightSource, type Reason } from '@/components/admin/kit';
import api from '@/lib/api/axios';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { count, object, text } from './audit';
import { parseIngestionJob, type IngestionJob } from './ingestion';
import { clock } from './nights';
import { sourceLabel } from './sourceLabels';

/* ── Who publishes each source, and where readers see it ── */

/**
 * What a load of this source does to the public pages.
 * - `site`: its figures come from the database, so the pages change with it.
 * - `quiz`: only the quiz's question on debt reads it.
 * - `report`: readers get these from a report the owner puts on the site.
 * - `held`: no page reads it. We keep the figures.
 */
export type Reach = 'site' | 'quiz' | 'report' | 'held';
interface Place {
  /** The one office behind it, as it stands under the name */
  publisher: string;
  /** "From …" on the source's own page, when that isn't "the" and the publisher */
  from?: string;
  /** `held` when left out */
  reach?: Reach;
  /** What readers see of it, in a sentence. Left out where there is nothing to say. */
  seen?: string;
  /** The public page that changes with its load */
  page?: string;
  /** What is new on that page after a load */
  brings?: string;
}

const COUNTY_REPORT = { reach: 'report', seen: 'Readers get these from the counties’ report you put on the site.' } as const;

/** In the order the page lists them. The first fifteen are read every night. */
const PLACES: Record<string, Place> = {
  counties_budget: { publisher: 'Controller of Budget', ...COUNTY_REPORT },
  pending_bills: { publisher: 'Controller of Budget', ...COUNTY_REPORT },
  national_budget: { publisher: 'Controller of Budget', reach: 'report', seen: 'Readers get these from the national report you put on the site.' },
  stalled_projects: { publisher: 'Controller of Budget', ...COUNTY_REPORT },
  audits: { publisher: 'Auditor-General', reach: 'site', seen: 'Readers see its findings on the Audits page.', page: '/audits', brings: 'findings' },
  fiscal_summary: { publisher: 'National Treasury', reach: 'quiz', seen: 'Readers see its debt figure in the quiz. The Budget page keeps the figures from our last release.' },
  national_debt: { publisher: 'National Treasury', reach: 'site', seen: 'Readers see its list of loans on the Debt page.', page: '/debt', brings: 'loans' },
  debt_timeline: { publisher: 'Central Bank', seen: 'The Debt page keeps the figures from our last release.' },
  revenue_by_source: { publisher: 'Revenue Authority' },
  economic_indicators: { publisher: 'Central Bank, World Bank', from: 'the Central Bank and the World Bank' },
  national_gdp: { publisher: 'World Bank' },
  imf_weo: { publisher: 'IMF' },
  population: { publisher: 'KNBS, World Bank', from: 'KNBS and the World Bank' },
  county_officials: { publisher: 'Council of Governors', reach: 'site', seen: 'Readers see each governor on all 47 county pages.', page: '/counties', brings: 'governors' },
  learning_hub: { publisher: 'Ours' },
  county_borrowing: { publisher: 'Controller of Budget', reach: 'site', seen: 'Readers see a county’s loans on its page.', page: '/counties' },
  cra: { publisher: 'Commission on Revenue Allocation' },
  opendata: { publisher: 'KNBS', from: 'KNBS' },
};
export const ALL_SOURCES = Object.keys(PLACES);

export const isSource = (source: string) => Object.hasOwn(PLACES, source);
export const isOurs = (source: string) => PLACES[source]?.publisher === 'Ours';
export const publisherOf = (source: string): string | null => isSource(source) ? PLACES[source].publisher : null;
export const publicPage = (source: string) => isSource(source) ? PLACES[source].page : undefined;
export const reachOf = (source: string): Reach => isSource(source) ? PLACES[source].reach ?? 'held' : 'held';

/** "From the Auditor-General. Readers see its findings on the Audits page." */
export function sourceLine(source: string): string {
  const { publisher, from, seen } = PLACES[source];
  const start = isOurs(source) ? 'Ours.' : `From ${from ?? `the ${publisher}`}.`;
  return seen ? `${start} ${seen}` : start;
}

/** "findings, governors and loans": what a load of these brought to the pages. Nothing when none of them reaches one. */
export function broughtToReaders(rows: readonly { source: string; state: string | null }[]): string | null {
  const names = ['audits', 'county_officials', 'national_debt'].filter(source => rows.some(row => row.source === source && row.state === 'loaded')).map(source => PLACES[source].brings!);
  return names.length < 2 ? names[0] ?? null : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
export const BUDGET_WAITS = 'Budget figures change only when you put a report on the site.';

const ORDER = Object.keys(PLACES);
export const isNightly = (source: string) => ORDER.indexOf(source) < 15;
const place = (source: string) => isSource(source) ? ORDER.indexOf(source) : ORDER.length;
/** In the page's own order. A source we don't know yet goes last, and still shows. */
export const inOrder = <T extends { source: string }>(rows: readonly T[]): T[] => [...rows].sort((a, b) => place(a.source) - place(b.source));

/* ── What the nights say ── */

/** Tried, and didn't load. One the night never got to was not tried. */
export const missed = (row: NightSource) => row.state === 'no_answer' || row.state === 'failed' || row.state === 'cut_off';
/** Everything that should have loaded that night and didn't. One you switched off should not have. */
export const notLoaded = (night: Night) => inOrder(night.sources.filter(row => row.state !== null && row.state !== 'loaded' && row.state !== 'switched_off'));
export const switchedOff = (night: Night) => inOrder(night.sources.filter(row => row.state === 'switched_off'));
export const ended = (night: Night) => night.state === 'loaded' || night.state === 'partly' || night.state === 'failed';

/** The one site behind at least half of five or more misses, or nothing. */
export function oneSite(nights: readonly Night[]): { publisher: string; from: number; of: number; slowAndHuman: boolean } | null {
  const misses = nights.flatMap(night => night.sources.filter(missed));
  const sites = new Map<string, NightSource[]>();
  for (const row of misses) {
    const publisher = publisherOf(row.source);
    // Two offices behind one source are not one site, and our own pages are nobody's.
    if (publisher && !publisher.includes(',') && !isOurs(row.source)) sites.set(publisher, [...(sites.get(publisher) ?? []), row]);
  }
  const [publisher, rows] = Array.from(sites).sort(([, a], [, b]) => b.length - a.length)[0] ?? [];
  if (!publisher || !rows || misses.length < 5 || rows.length * 2 < misses.length) return null;
  const codes = new Set(rows.map(row => row.reason?.code));
  return { publisher, from: rows.length, of: misses.length, slowAndHuman: codes.has('publisher_too_slow') && codes.has('publisher_asked_human') };
}

/** "8 pm": the time most of these nights were due, where the reader is. */
export function usualTime(nights: readonly Night[], timeZone?: string): string {
  const times = nights.map(night => clock(night.due_at, timeZone).replace(':00', ''));
  return times.sort((a, b) => times.filter(t => t === b).length - times.filter(t => t === a).length)[0];
}

const NUMBERS = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
export const inWords = (number: number) => NUMBERS[number] ?? String(number);
export const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** Stopped at the limit for one source, and not for anything the site answered. */
export const stoppedAtLimit = (row: NightSource) =>
  row.state === 'failed' && (row.reason?.code === 'took_too_long' || row.reason?.code === 'publisher_too_slow') && /We stopped after/.test(row.reason.text);

export const MARK_SAID: Record<Mark, string> = { done: 'loaded', late: 'site didn’t answer', failed: 'failed', not_started: 'didn’t start', off: 'switched off' };
export const saidOf = (row: NightSource | undefined) => row?.state ? MARK_SAID[markOf(row.state)] : 'not read yet';

/** "All three loaded the next night, 30 December. Nothing was left to fix." */
export function whatHappenedNext(rows: readonly NightSource[], next: Night, date: string): string | null {
  // One you switched off since then was not meant to load.
  rows = rows.filter(row => next.sources.find(other => other.source === row.source)?.state !== 'switched_off');
  if (!rows.length) return null;
  if (next.state === 'not_started') return `The next night, ${date}, didn’t start.`;
  if (!ended(next)) return null;
  const still = rows.filter(row => next.sources.find(other => other.source === row.source)?.state !== 'loaded');
  const many = rows.length, done = next.state === 'loaded' ? ' Nothing was left to fix.' : '';
  if (!still.length) return `${many === 1 ? 'It' : many === 2 ? 'Both' : `All ${inWords(many)}`} loaded the next night, ${date}.${done}`;
  if (still.length === many) return many === 1 ? `It didn’t load the next night, ${date}, either.` : `None of them loaded the next night, ${date}.`;
  const names = still.map(row => sourceLabel(row.source));
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  return `${capital(inWords(many - still.length))} of the ${inWords(many)} loaded the next night, ${date}. ${list} didn’t.`;
}

/* ── What the server says ── */

export interface Report { words: string; url: string | null; published: string | null; counties: number | null }
export interface Held {
  /** `null` when it can't be told */
  held: boolean | null;
  report: Report | null;
}
export interface SourceAnswer extends Held {
  source: string; nightly: boolean; limit_minutes: number; comes_out: string | null;
  last_read: { at: string; figures: number | null } | null;
  last_record: IngestionJob | null;
}
export interface HeldBack { id: number; place: string; year: string; reason: Reason; words: string; url: string | null }
export interface Part<T> { total: number; page: number; page_size: number; has_more: boolean; items: T[] }
export interface FileGroup { publisher: string; count: number; first_added: string | null; last_added: string | null }
export interface UnreadFile { id: number; title: string; publisher: string; added: string | null; url: string | null }
export interface NeedsLook {
  on_the_site: number | null;
  held_back: Part<HeldBack> | null;
  /** How many findings an admin deleted. Each can be brought back. */
  deleted: number | null;
  /** `ids` are the files counted here: clearing the list clears these and no others. */
  files: { total: number; used_by_findings: number; ids: number[]; groups: FileGroup[] } | null;
}
export interface DeletedFinding { id: number; place: string; year: string; words: string; deleted_at: string }

const bad = () => new Error('Invalid admin answer');
const orNull = <T,>(value: unknown, read: (value: unknown) => T): T | null => value === null ? null : read(value);
const words = (value: unknown) => text(value, 4000);
const list = <T,>(value: unknown, read: (value: unknown) => T): T[] => { if (!Array.isArray(value)) throw bad(); return value.map(read); };
const yes = (value: unknown): boolean => { if (typeof value !== 'boolean') throw bad(); return value; };
const moment = (value: unknown): string => { const given = text(value, 40); if (Number.isNaN(Date.parse(given))) throw bad(); return given; };
/** Only an address a browser opens as a page. Anything else is no link. */
const address = (value: unknown): string | null => { const given = orNull(value, words); return given && /^https?:\/\//.test(given) ? given : null; };

function readHeld(value: Record<string, unknown>): Held {
  const held = orNull(value.held, yes);
  const report = orNull(value.report, given => {
    const row = object(given);
    return { words: words(row.words), url: address(row.url), published: orNull(row.published, moment), counties: orNull(row.counties, count) };
  });
  if ((held === true) !== (report !== null)) throw bad();
  return { held, report };
}
export function readSources(value: unknown): Record<string, Held> {
  return Object.fromEntries(list(object(value).sources, given => { const row = object(given); return [words(row.source), readHeld(row)] as const; }));
}
export function readSource(value: unknown): SourceAnswer {
  const row = object(value);
  if (typeof row.limit_minutes !== 'number' || !(row.limit_minutes > 0)) throw bad();
  return {
    ...readHeld(row), source: words(row.source), nightly: yes(row.nightly), limit_minutes: row.limit_minutes, comes_out: orNull(row.comes_out, words),
    last_read: orNull(row.last_read, given => { const read = object(given); return { at: moment(read.at), figures: orNull(read.figures, count) }; }),
    last_record: orNull(row.last_record, parseIngestionJob),
  };
}
function readPart<T>(value: unknown, item: (value: Record<string, unknown>) => T): Part<T> {
  const part = object(value), items = list(part.items, given => item(object(given)));
  const answer = { total: count(part.total), page: count(part.page), page_size: count(part.page_size), has_more: yes(part.has_more), items };
  if (items.length > answer.total) throw bad();
  return answer;
}
export function readNeedsLook(value: unknown): NeedsLook {
  const answer = object(value);
  return {
    on_the_site: orNull(answer.on_the_site, count),
    held_back: orNull(answer.held_back, part => readPart(part, row => {
      const reason = object(row.reason);
      return { id: count(row.id), place: words(row.place), year: words(row.year), reason: { code: words(reason.code), text: words(reason.text) }, words: words(row.words), url: address(row.url) };
    })),
    deleted: orNull(answer.deleted, count),
    files: orNull(answer.files, given => {
      const files = object(given), total = count(files.total);
      const groups = list(files.groups, one => {
        const row = object(one);
        return { publisher: words(row.publisher), count: count(row.count), first_added: orNull(row.first_added, moment), last_added: orNull(row.last_added, moment) };
      });
      const ids = list(files.ids, count);
      if (groups.reduce((sum, group) => sum + group.count, 0) !== total || ids.length !== total) throw bad();
      return { total, used_by_findings: count(files.used_by_findings), ids, groups };
    }),
  };
}
export const readFiles = (value: unknown) => readPart<UnreadFile>(value, row => ({
  id: count(row.id), title: words(row.title), publisher: words(row.publisher), added: orNull(row.added, moment), url: address(row.url),
}));
export const readDeleted = (value: unknown) => readPart<DeletedFinding>(value, row => ({
  id: count(row.id), place: words(row.place), year: words(row.year), words: words(row.words), deleted_at: moment(row.deleted_at),
}));
export const readRecords = (value: unknown): IngestionJob[] => list(object(value).records, parseIngestionJob);
export function readRecordPlace(value: unknown): { source: string | null; night: string | null } {
  const row = object(value), night = orNull(row.night, words);
  if (night !== null && !/^\d{4}-\d{2}-\d{2}$/.test(night)) throw bad();
  return { source: orNull(row.source, words), night };
}

/** One admin answer, kept under the reader's own id so nobody else's is ever shown. */
function useAdminAnswer<T>(what: readonly (string | number)[], path: string, read: (value: unknown) => T, options: { params?: object; enabled?: boolean } = {}) {
  const { isAdmin } = useAdmin();
  const { user } = useAuth();
  return useQuery({
    queryKey: ['admin', what[0], user?.id, ...what.slice(1)],
    queryFn: async ({ signal }) => read((await api.get(path, { params: options.params, signal })).data),
    enabled: isAdmin && !!user?.id && options.enabled !== false,
    staleTime: 60_000,
    // A thing that isn't there is an answer. Asking again won't change it.
    retry: (times, error) => times < 1 && statusOf(error) !== 404 && statusOf(error) !== 422,
  });
}
export const statusOf = (error: unknown) => (error as { response?: { status?: number } } | null)?.response?.status;

const LOOK = '/admin/sources/needs-a-look';
export const useSources = () => useAdminAnswer(['sources'], '/admin/sources', readSources);
export const useSource = (source: string) => useAdminAnswer(['source', source], `/admin/sources/${encodeURIComponent(source)}`, readSource);
export const useNeedsLook = (page: number) => useAdminAnswer(['needs-a-look', page], LOOK, readNeedsLook, { params: { page } });
export const useUnreadFiles = (page: number) => useAdminAnswer(['unread-files', page], `${LOOK}/files`, readFiles, { params: { page } });
export const useDeletedFindings = (page: number) => useAdminAnswer(['deleted-findings', page], `${LOOK}/deleted`, readDeleted, { params: { page } });
export const useRecords = (night: string) => useAdminAnswer(['records', night], `/admin/sources/nights/${encodeURIComponent(night)}`, readRecords);
/** Where an old link to one record leads now. */
export const useRecordPlace = (id: string) => useAdminAnswer(['record-place', id], `/admin/sources/records/${encodeURIComponent(id)}`, readRecordPlace, { enabled: /^[1-9]\d{0,9}$/.test(id) });

/* ── The buttons on Needs a look ── */

export type Decision =
  | { what: 'page'; id: number; page: number }
  | { what: 'delete' | 'bring-back'; id: number }
  | { what: 'clear'; ids: number[] };

/** Does one thing, then asks again for everything that shows or counts it. */
export function useDecision() {
  const again = useQueryClient();
  return useMutation({
    mutationFn: async (next: Decision) => {
      const { data } = next.what === 'clear' ? await api.post(`${LOOK}/files/clear`, { ids: next.ids })
        : await api.post(`${LOOK}/findings/${next.id}/${next.what}`, next.what === 'page' ? { page: next.page } : undefined);
      if (object(data).ok !== true) throw bad();
    },
    // Also after a failure: the other admin may have been first, or the answer got lost on its way.
    onSettled: (_, __, next) => next.what === 'page'
      // It is on the public pages now too, and this browser may hold an older copy of them.
      ? again.invalidateQueries()
      : Promise.all(['needs-a-look', 'deleted-findings', 'unread-files', 'waiting', 'history'].map(one => again.invalidateQueries({ queryKey: ['admin', one] }))),
  });
}

/** The server's own sentence when it refused. Anything else may have half happened. */
export function whyRefused(error: unknown): string {
  const answer = (error as { response?: { status?: number; data?: { detail?: unknown } } } | null)?.response;
  const said = answer?.data?.detail;
  return (answer?.status === 404 || answer?.status === 409 || answer?.status === 422) && typeof said === 'string' && said !== 'Invalid operations parameters'
    ? said : 'That didn’t work, and we can’t tell how far it got. Look at the list again.';
}
