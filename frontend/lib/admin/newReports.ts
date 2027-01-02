import { useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { Reason } from '@/components/admin/kit';
import { kesAmount } from '@/components/kit';
import api from '@/lib/api/axios';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { count, object, text } from './audit';
import { clock, nightDate } from './nights';

/* ── New reports of the Controller of Budget: /api/v1/admin/new-reports ── */

const KINDS = ['county', 'national'] as const;
const PARTS = ['first-3-months', 'first-6-months', 'first-9-months'] as const;
const STATES = ['out', 'ready', 'unreadable', 'up', 'replaced'] as const;
const RUN_STATES = ['asked', 'started', 'finished', 'failed', 'not_started'] as const;
const CAME = ['looked', 'asked_human', 'turned_away', 'no_answer', 'not_read'] as const;
const UNITS = ['KES', 'of_100', 'projects'] as const;
export const COUNTY_FIGURES = ['given', 'spent', 'own_income', 'unpaid_bills', 'stopped_projects', 'money_score'] as const;

export type Kind = (typeof KINDS)[number];
export type Part = (typeof PARTS)[number] | null;
export type Came = (typeof CAME)[number];
export type CountyFigure = (typeof COUNTY_FIGURES)[number];

/** The newest run that was asked to read a file. */
export interface Reading { run: string; state: (typeof RUN_STATES)[number]; asked_at: string; why: Reason | null }
export interface Check { ok: boolean; code: string; page: number | null; link: string | null; detail: Record<string, unknown> }
export interface Head {
  id: string; kind: Kind; name: string; publisher: string;
  /** "2025/26" */
  year: string; part: Part;
  /** A day, only a month, or not known */
  published_on: string | null;
  url: string; state: (typeof STATES)[number];
  read_at: string | null; added_by_owner: boolean; theirs_is_the_same: boolean; put_back_at: string | null;
}
export interface Differs { id: string; figures: number }
export interface WaitingReport extends Head {
  look_first: number | null; left_to_confirm: number | null; problem: Check | null; differs: Differs | null; reading: Reading | null;
}
export interface OutReport extends Head { came: Came | null }
/** One the owner added and nobody has read yet */
export interface AddedReport { file: string; kind: Kind; name: string; year: string; part: Part; added_at: string; reading: Reading | null }
export interface OnSite { id: string | null; year: string; part: Part; name: string; published_on: string | null; url: string; added_by_owner: boolean; theirs_is_the_same: boolean }
export interface NextReport { kind: Kind; year: string; part: Part }
export interface Look { at: string | null; came: Came }
export interface NewReports {
  why_not: Reason | null;
  /** `null` when it can't be read, which isn't none */
  count: number | null;
  waiting: WaitingReport[]; out: OutReport[]; added: AddedReport[];
  looked: Record<Kind, Look | null>; next: NextReport[]; on_site: Record<Kind, OnSite[]>;
}

/** A figure that isn't there is `null`, and `old_absent` or `new_absent` says why. */
export interface OldAndNew { old: number | null; new: number | null; old_absent: string | null; new_absent: string | null }
export interface Total extends OldAndNew { what: string; unit: (typeof UNITS)[number] }
export interface Note { words: string; page: number; link: string }
export interface Jump {
  county: string | null; office: string | null; what: string; why: string;
  old: number; new: number; page: number | null; link: string | null; note: Note | null;
}
export interface ToConfirm {
  what: string; amounts: { name: string; amount: number }[]; as_of: string | null; quotes: string[];
  page: number | null; link: string | null; answer: 'right' | 'left_out' | null;
}
export interface Promises { stay: number; of: number; which: { group: string; name: string; stays: boolean }[] }
export interface OneReport extends Head {
  /** A fingerprint of everything on this page. A press sends the one it was decided on. */
  seen: string;
  sha256: string | null; totals: Total[]; compared_with: string | null; checks: Check[]; look_first: Jump[];
  to_confirm: ToConfirm[]; left_to_confirm: number; promises: Promises | null; differs: Differs | null; held: OnSite[];
  put_up_at: string | null; put_up_by_you: boolean | null; pages: 'refreshed' | 'late' | null; pages_refreshed_at: string | null;
  reading: Reading | null; can_put_up: boolean; can_put_back: boolean;
}
export interface CountyLine { county: string; name: string; figures: Record<CountyFigure, OldAndNew & { page: number | null; link: string | null }> }
export interface EveryCounty { id: string; name: string; compared_with: string | null; counties: CountyLine[] }

/* ── Reading the answers. One that isn't the promised shape is refused, so no page shows half of it. ── */

const bad = () => new Error('Invalid admin answer');
const orNull = <T,>(value: unknown, read: (value: unknown) => T): T | null => value === null ? null : read(value);
const words = (value: unknown) => text(value, 4000);
const list = <T,>(value: unknown, read: (value: unknown) => T): T[] => { if (!Array.isArray(value)) throw bad(); return value.map(one => read(one)); };
const yes = (value: unknown): boolean => { if (typeof value !== 'boolean') throw bad(); return value; };
const oneOf = <T extends string>(choices: readonly T[]) => (value: unknown): T => { if (!choices.includes(value as T)) throw bad(); return value as T; };
const figure = (value: unknown): number => { if (typeof value !== 'number' || !Number.isFinite(value)) throw bad(); return value; };
const time = (value: unknown): string => { const given = text(value, 40); if (!/^\d{4}-\d\d-\d\dT.*Z$/.test(given) || Number.isNaN(Date.parse(given))) throw bad(); return given; };
const https = (value: unknown): string => { const given = words(value); if (!given.startsWith('https://')) throw bad(); return given; };
const year = (value: unknown): string => { const given = words(value); if (!/^\d{4}-\d\d$/.test(given)) throw bad(); return given.replace('-', '/'); };
const published = (value: unknown): string => { const given = words(value); if (!/^\d{4}-\d\d(-\d\d)?$/.test(given)) throw bad(); return given; };
const part = (value: unknown): Part => orNull(value, oneOf(PARTS));
const reason = (value: unknown): Reason => { const given = object(value); return { code: words(given.code), text: words(given.text) }; };

const reading = (value: unknown): Reading => {
  const run = object(value);
  return { run: words(run.run), state: oneOf(RUN_STATES)(run.state), asked_at: time(run.asked_at), why: orNull(run.why, reason) };
};
const check = (value: unknown): Check => {
  const row = object(value);
  return { ok: yes(row.ok), code: words(row.code), page: orNull(row.page, count), link: orNull(row.link, https), detail: object(row.detail) };
};
const differs = (value: unknown): Differs => { const row = object(value); return { id: words(row.id), figures: count(row.figures) }; };
function head(row: Record<string, unknown>): Head {
  return {
    id: words(row.id), kind: oneOf(KINDS)(row.kind), name: words(row.name), publisher: words(row.publisher), year: year(row.year), part: part(row.part),
    published_on: orNull(row.published_on, published), url: https(row.url), state: oneOf(STATES)(row.state), read_at: orNull(row.read_at, time),
    added_by_owner: yes(row.added_by_owner), theirs_is_the_same: yes(row.theirs_is_the_same), put_back_at: orNull(row.put_back_at, time),
  };
}
const onSite = (value: unknown): OnSite => {
  const row = object(value);
  return { id: orNull(row.id, words), year: year(row.year), part: part(row.part), name: words(row.name), published_on: orNull(row.published_on, published), url: https(row.url), added_by_owner: yes(row.added_by_owner), theirs_is_the_same: yes(row.theirs_is_the_same) };
};
const byKind = <T,>(value: unknown, read: (value: unknown) => T): Record<Kind, T> => { const both = object(value); return { county: read(both.county), national: read(both.national) }; };

export function readNewReports(value: unknown): NewReports {
  const row = object(value), why_not = orNull(row.why_not, reason), many = orNull(row.count, count);
  // A count that isn't known is never left without its reason.
  if ((why_not === null) !== (many !== null)) throw bad();
  return {
    why_not, count: many,
    waiting: list(row.waiting, given => {
      const one = object(given), report = { ...head(one), look_first: orNull(one.look_first, count), left_to_confirm: orNull(one.left_to_confirm, count), problem: orNull(one.problem, check), differs: orNull(one.differs, differs), reading: orNull(one.reading, reading) };
      if (report.state !== 'ready' && report.state !== 'unreadable') throw bad();
      return report;
    }),
    out: list(row.out, given => { const one = object(given); return { ...head(one), came: orNull(one.came, oneOf(CAME)) }; }),
    added: list(row.added, given => {
      const one = object(given);
      return { file: words(one.file), kind: oneOf(KINDS)(one.kind), name: words(one.name), year: year(one.year), part: part(one.part), added_at: time(one.added_at), reading: orNull(one.reading, reading) };
    }),
    looked: byKind(row.looked, given => orNull(given, one => { const look = object(one); return { at: orNull(look.at, time), came: oneOf(CAME)(look.came) }; })),
    next: list(row.next, given => { const one = object(given); return { kind: oneOf(KINDS)(one.kind), year: year(one.year), part: part(one.part) }; }),
    on_site: byKind(row.on_site, given => list(given, onSite)),
  };
}

/** A figure and its reason: exactly one of them is there. */
function oldAndNew(row: Record<string, unknown>): OldAndNew {
  const pair = { old: orNull(row.old, figure), new: orNull(row.new, figure), old_absent: orNull(row.old_absent, words), new_absent: orNull(row.new_absent, words) };
  if ((pair.old === null) !== (pair.old_absent !== null) || (pair.new === null) !== (pair.new_absent !== null)) throw bad();
  return pair;
}

export function readOneReport(value: unknown): OneReport {
  const row = object(value), seen = words(row.seen);
  if (!/^[0-9a-f]{64}$/.test(seen)) throw bad();
  return {
    ...head(row), seen, sha256: orNull(row.sha256, words), compared_with: orNull(row.compared_with, words),
    totals: list(row.totals, given => { const one = object(given); return { what: words(one.what), unit: oneOf(UNITS)(one.unit), ...oldAndNew(one) }; }),
    checks: list(row.checks, check),
    look_first: list(row.look_first, given => {
      const one = object(given), jump = {
        county: orNull(one.county, words), office: orNull(one.office, words), what: words(one.what), why: words(one.why), old: figure(one.old), new: figure(one.new),
        page: orNull(one.page, count), link: orNull(one.link, https), note: orNull(one.note, it => { const note = object(it); return { words: words(note.words), page: count(note.page), link: https(note.link) }; }),
      };
      if ((jump.county === null) === (jump.office === null)) throw bad();
      return jump;
    }),
    to_confirm: list(row.to_confirm, given => {
      const one = object(given);
      return {
        what: words(one.what), amounts: list(one.amounts, it => { const amount = object(it); return { name: words(amount.name), amount: figure(amount.amount) }; }), as_of: orNull(one.as_of, words),
        quotes: list(one.quotes, words), page: orNull(one.page, count), link: orNull(one.link, https), answer: orNull(one.answer, oneOf(['right', 'left_out'] as const)),
      };
    }),
    left_to_confirm: count(row.left_to_confirm),
    promises: orNull(row.promises, given => {
      const all = object(given);
      return { stay: count(all.stay), of: count(all.of), which: list(all.which, it => { const one = object(it); return { group: words(one.group), name: words(one.name), stays: yes(one.stays) }; }) };
    }),
    differs: orNull(row.differs, differs), held: list(row.held, onSite), put_up_at: orNull(row.put_up_at, time), put_up_by_you: orNull(row.put_up_by_you, yes),
    pages: orNull(row.pages, oneOf(['refreshed', 'late'] as const)), pages_refreshed_at: orNull(row.pages_refreshed_at, time), reading: orNull(row.reading, reading),
    can_put_up: yes(row.can_put_up), can_put_back: yes(row.can_put_back),
  };
}

export function readEveryCounty(value: unknown): EveryCounty {
  const row = object(value);
  return {
    id: words(row.id), name: words(row.name), compared_with: orNull(row.compared_with, words),
    counties: list(row.counties, given => {
      const one = object(given), figures = object(one.figures);
      return {
        county: words(one.county), name: words(one.name),
        figures: Object.fromEntries(COUNTY_FIGURES.map(what => { const cell = object(figures[what]); return [what, { ...oldAndNew(cell), page: orNull(cell.page, count), link: orNull(cell.link, https) }]; })) as CountyLine['figures'],
      };
    }),
  };
}

/* ── Asking ── */

const AT = '/admin/new-reports';
const at = (id: string, what = '') => `${AT}/${encodeURIComponent(id)}${what}`;
const SOON = 5_000;
export const statusOf = (error: unknown) => (error as { response?: { status?: number } } | null)?.response?.status;
const codeOf = (error: unknown) => (error as { response?: { data?: { code?: unknown } } } | null)?.response?.data?.code;
export const somethingChanged = (error: unknown) => statusOf(error) === 409 && codeOf(error) === 'changed';
/** Nobody said yes or no: the answer got lost, or the server broke off. What came of it has to be asked. */
export const answerLost = (error: unknown) => { const status = statusOf(error); return status === undefined || status >= 500; };

/** Everything that counts or lists them. A report's own page is left alone: it only changes when the owner asks. */
const countAgain = (queries: QueryClient) => Promise.all(['new-reports', 'waiting', 'history', 'reports'].map(what => queries.invalidateQueries({ queryKey: ['admin', what] })));
/** This browser may hold an older copy of every public page too. */
const pagesAgain = (queries: QueryClient) => Promise.all([countAgain(queries), queries.invalidateQueries({ predicate: query => query.queryKey[0] !== 'admin' })]);

/** `enabled` is for a page that only sometimes needs it. */
export function useNewReports(enabled = true) {
  const { isAdmin } = useAdmin();
  const { user } = useAuth();
  return useQuery({
    queryKey: ['admin', 'new-reports', user?.id], enabled: enabled && isAdmin && !!user?.id, staleTime: SOON, retry: false,
    queryFn: async ({ signal }) => readNewReports((await api.get(AT, { signal })).data),
  });
}

const oneKey = (user: string | undefined, id: string) => ['admin', 'new-report', user, id];
/**
 * One report. It is never asked again behind the owner's back: what they look at
 * is what a press sends, so it only changes when they ask for the newest.
 */
export function useNewReport(id: string) {
  const { isAdmin } = useAdmin();
  const { user } = useAuth();
  return useQuery({
    queryKey: oneKey(user?.id, id), enabled: isAdmin && !!user?.id,
    queryFn: async ({ signal }) => readOneReport((await api.get(at(id), { signal })).data),
    staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
    retry: (times, error) => times < 1 && statusOf(error) !== 404 && statusOf(error) !== 422,
  });
}

export function useEveryCounty(id: string, enabled: boolean) {
  const { isAdmin } = useAdmin();
  const { user } = useAuth();
  return useQuery({
    queryKey: ['admin', 'new-report-counties', user?.id, id], enabled: enabled && isAdmin && !!user?.id, gcTime: 0,
    queryFn: async ({ signal }) => readEveryCounty((await api.get(at(id, '/counties'), { signal })).data),
    retry: (times, error) => times < 1 && statusOf(error) !== 404,
  });
}

/* ── What the owner does with one ── */

/** The server asks the website to make its pages again before it answers, so this takes longer than a read. */
const PATIENCE = { timeout: 60_000 };
export type Press = 'put-up' | 'put-back';
export const pressReport = async (id: string, what: Press, seen: string) => readOneReport((await api.post(at(id, `/${what}`), { seen }, PATIENCE)).data);

export type Ask =
  | { do: 'note'; county: string | null; office: string | null; what: string; words: string; page: number | null }
  | { do: 'confirm'; what: string; answer: ToConfirm['answer'] };

/** What stands on the page apart from the thing that was just changed. */
function besides(report: OneReport, ask: Ask): string {
  const { seen: _, left_to_confirm: __, can_put_up: ___, look_first, to_confirm, ...rest } = report;
  return JSON.stringify([rest,
    look_first.map(one => ask.do === 'note' && one.county === ask.county && one.office === ask.office && one.what === ask.what ? { ...one, note: null } : one),
    to_confirm.map(one => ask.do === 'confirm' && one.what === ask.what ? { ...one, answer: null } : one)]);
}

/** Somebody else changed something on this page in between. The owner has to look at that first. */
export class ChangedMeanwhile extends Error {}

/** A note or an answer. The server sends the whole report back. It is only shown when nothing else in it moved. */
export function useChangeReport(report: OneReport) {
  const { user } = useAuth();
  const queries = useQueryClient();
  return useMutation({
    mutationFn: async (ask: Ask) => {
      const { do: what, ...body } = ask;
      const answer = readOneReport((await api.put(at(report.id, what === 'note' ? '/notes' : '/confirm'), body)).data);
      if (besides(answer, ask) !== besides(report, ask)) throw new ChangedMeanwhile();
      return answer;
    },
    onSuccess: answer => queries.setQueryData(oneKey(user?.id, report.id), answer),
    onSettled: () => countAgain(queries),
  });
}

/** Puts an answer on the report's page, and has every count and public page asked again. */
export function useShowReport(id: string) {
  const { user } = useAuth();
  const queries = useQueryClient();
  return (answer: OneReport) => { queries.setQueryData(oneKey(user?.id, id), answer); void pagesAgain(queries); };
}
export const askReport = async (id: string) => readOneReport((await api.get(at(id))).data);

/** "Refresh them now". Asking twice does no harm. */
export function useRefreshPages(id: string) {
  const show = useShowReport(id);
  return useMutation({ mutationFn: async () => readOneReport((await api.post(at(id, '/refresh-pages'), undefined, PATIENCE)).data), onSuccess: show });
}

/** GitHub reads a file the owner added, or tries again one we couldn't read. The answer is "asked for", and not yet "started". */
export function useAskToRead() {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: async (what: { file: string } | { report: string }) => {
      const { data } = 'file' in what ? await api.post(`${AT}/read`, { file: what.file }) : await api.post(at(what.report, '/try-again'));
      return words(object(data).id);
    },
    onSettled: () => countAgain(queries),
  });
}

export const isGoing = (one: Pick<Reading, 'state'> | null) => one?.state === 'asked' || one?.state === 'started';
/** Follows a reading until it ends, and then says so once. */
export function useReading(run: string | null, onOver: () => void) {
  const { isAdmin } = useAdmin();
  const { user } = useAuth();
  const over = useRef(onOver);
  useEffect(() => { over.current = onOver; });
  const { data, error } = useQuery({
    queryKey: ['admin', 'reading', user?.id, run], enabled: isAdmin && !!user?.id && run !== null, retry: 1,
    queryFn: async ({ signal }) => ({ state: oneOf(RUN_STATES)(object((await api.get(`/admin/runs/run/${encodeURIComponent(run!)}`, { signal })).data).state) }),
    refetchInterval: query => !query.state.data || isGoing(query.state.data) ? SOON : false,
  });
  const ended = !!data && !isGoing(data);
  useEffect(() => { if (ended) over.current(); }, [ended, run]);
  return { lost: !!error };
}
export function useCountAgain() {
  const queries = useQueryClient();
  return () => void countAgain(queries);
}

/* ── In plain words ── */

const SOURCE_KINDS: Record<string, Kind> = { counties_budget: 'county', pending_bills: 'county', stalled_projects: 'county', national_budget: 'national' };
/** A newer report is out, and their site keeps it from us. Only then does adding it yourself bring anything new. */
export const canBeAdded = (reports: Pick<NewReports, 'out'> | undefined, source: string) => !!reports?.out.some(one => one.kind === SOURCE_KINDS[source]);

const PART_WORDS = { 'first-3-months': 'first 3 months', 'first-6-months': 'first 6 months', 'first-9-months': 'first 9 months' } as const;
const COVER_WORDS = { 'first-3-months': 'first three months', 'first-6-months': 'first six months', 'first-9-months': 'first nine months' } as const;
const MONTHS = { 'first-3-months': 3, 'first-6-months': 6, 'first-9-months': 9 } as const;
/** "2025/26", "first 9 months of 2025/26" */
export const period = ({ year: of, part: some }: { year: string; part: Part }) => some ? `${PART_WORDS[some]} of ${of}` : of;
const covers = ({ year: of, part: some }: { year: string; part: Part }) => Number(of.slice(0, 4)) * 12 + (some ? MONTHS[some] : 12);

const NUMBERS = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const inWords = (number: number) => NUMBERS[number] ?? String(number);
const capital = (given: string) => given.charAt(0).toUpperCase() + given.slice(1);
export const many = (number: number, one: string, more = `${one}s`) => `${number.toLocaleString('en-GB')} ${number === 1 ? one : more}`;

/** "25 September 2026", or "May 2026" when only the month is known. It is a day, and not a moment in somebody's own time. */
export const publishedOn = (given: string) => new Intl.DateTimeFormat('en-GB', { ...(given.length > 7 && { day: 'numeric' }), month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(given));

const SMALL_SLUGS: Record<string, string> = { muranga: 'Murang’a' };
export const countyName = (slug: string) => SMALL_SLUGS[slug] ?? slug.split('-').map(capital).join(' ');
export const officeName = (name: string) => name.replace(/^State Department for (the )?/, '');

const trimmed = (size: number, digits: number) => size.toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** "KES 2,931.7B": totals stay in billions, so the two sides can be read against each other. */
const inBillions = (kes: number, digits = 1) => `KES ${trimmed(kes / 1e9, digits)}B`;
/** Two figures that aren't the same are never printed the same. */
function apart(one: number, other: number, ways: ((value: number) => string)[]): [string, string] {
  const all = [...ways, (value: number) => `KES ${value.toLocaleString('en-GB')}`];
  const way = one === other ? all[0] : all.find(say => say(one) !== say(other)) ?? all.at(-1)!;
  return [way(one), way(other)];
}
const ABSENT: Record<string, string> = { left_out: 'Left out by the report', not_in_report: 'Not in that report', not_on_site: 'Not on the site', needs_a_full_year: 'Needs a full year', not_found: 'We couldn’t find it in the report' };
/** Why a figure isn't there. Never 0. */
export const absent = (why: string | null) => ABSENT[why ?? ''] ?? 'We can’t tell right now';

function sides(pair: OldAndNew, ways: ((value: number) => string)[]): [string, string] {
  if (pair.old !== null && pair.new !== null) return apart(pair.old, pair.new, ways);
  return [pair.old === null ? absent(pair.old_absent) : ways[0](pair.old), pair.new === null ? absent(pair.new_absent) : ways[0](pair.new)];
}
const short = (kes: number) => kesAmount(kes)!;
const plain = (value: number) => value.toLocaleString('en-GB');
/** Old and new of a total, as they are printed. */
export const totalSaid = (total: Total) => sides(total, total.unit !== 'KES' ? [total.unit === 'of_100' ? value => trimmed(value, 1) : plain]
  : Math.max(total.old ?? 0, total.new ?? 0) < 1e9 ? [short] : [inBillions, value => inBillions(value, 2), value => inBillions(value, 3)]);
export const jumpSaid = (jump: Jump) => apart(jump.old, jump.new, [short]);
export const cellSaid = (what: CountyFigure, cell: OldAndNew) => sides(cell, what === 'money_score' ? [value => trimmed(value, 1), plain] : what === 'stopped_projects' ? [plain] : [short]);

export const TOTALS: Record<Kind, Record<string, string>> = {
  county: { given: 'Money given to counties', spent: 'Money spent', spent_of_100: 'Spent, of every 100 shillings', own_income: 'Money counties raised themselves', unpaid_bills: 'Unpaid bills', stopped_projects: 'Stopped projects' },
  national: { given: 'Money for ministries', spent: 'Money spent', spent_of_100: 'Spent, of every 100 shillings', unpaid_bills: 'Unpaid bills' },
};
const JUMPED: Record<string, string> = { given: 'money given', spent: 'money spent', own_income: 'money it raised', unpaid_bills: 'unpaid bills', stopped_projects: 'stopped projects' };
/** "Mombasa, money it raised" */
export const jumpName = ({ county, office, what }: Jump) => `${county ? countyName(county) : officeName(office!)}, ${JUMPED[what] ?? what}`;
/** Where readers see the note. An office has room for one, under its name. */
export const noteSeen = ({ county, office, what }: Jump) => county ? `beside ${countyName(county)}’s ${what === 'own_income' ? 'own income' : JUMPED[what] ?? 'figures'}` : `under ${officeName(office!)}`;

/** How many figures to look at first, and why. */
export function lookFirstLine({ kind, part: some, look_first: rows }: OneReport): string {
  const number = rows.length, one = number === 1, end = ' That can be true, or a misprint in the report.';
  // The same months are on the site already, so nothing in it should have moved at all.
  if (rows.some(row => row.why === 'differs')) return one ? '1 figure isn’t the same as the one on the site now.' : `${number} figures aren’t the same as the ones on the site now.`;
  if (some) return `${many(number, 'figure')} doubled, halved or went down since the last report.${end}`;
  return kind === 'county' ? `${many(number, 'figure')} at least doubled or halved since the last report.${end}` : `${many(number, 'office')} got or spent at least twice as much as the year before, or half.${end}`;
}

/* ── The checks ── */

const say = (value: unknown) => typeof value === 'string' ? value : null;
const amount = (value: unknown) => typeof value === 'number' ? value : 0;
/** "KES 2,549.5 billion" */
const billions = (kes: number) => `KES ${trimmed(kes / 1e9, 1)} billion`;
/** "KES 4.69 trillion", "KES 475.5 billion" */
export function longAmount(kes: number, unit = true): string {
  const [size, name, digits] = Math.abs(kes) >= 1e12 ? [1e12, 'trillion', 2] as const : Math.abs(kes) >= 1e9 ? [1e9, 'billion', 1] as const : [1e6, 'million', 1] as const;
  return `${unit ? 'KES ' : ''}${trimmed(kes / size, digits)} ${name}`;
}
export interface Said { title: string; note: string }
type Blank = { county: string; what: string; page: number };
/** What each county left out. */
export function blanksOf(one: Check): { county: string; left: Blank[] }[] {
  const found = new Map<string, Blank[]>();
  for (const given of Array.isArray(one.detail.left_out) ? one.detail.left_out : []) {
    const row = object(given), blank = { county: words(row.county), what: words(row.what), page: count(row.page) };
    found.set(blank.county, [...(found.get(blank.county) ?? []), blank]);
  }
  return Array.from(found, ([county, left]) => ({ county, left }));
}
const TABLES: Record<string, string> = {
  own_income: 'Money it raised', owed_to_county: 'Money owed to the county', spending: 'What it spent on', budget: 'Budget', stalled: 'Stopped projects', unpaid_bills: 'Unpaid bills',
  bill_ages_executive: 'How old the county government’s bills are', bill_ages_assembly: 'How old the county assembly’s bills are', money_in: 'Money that came in',
};
export const blankSaid = ({ what, page }: Blank) => `${TABLES[what] ?? 'A figure'}, page ${page}`;

function passed(one: Check, whole: boolean): Said | null {
  const { code, detail } = one;
  switch (code) {
    case 'its_report': {
      const some = say(detail.part) as Part, of = (say(detail.year) ?? '').replace('-', '/');
      return { title: 'It is their report', note: some && some in COVER_WORDS ? `The cover names them and the ${COVER_WORDS[some]} of ${of}` : `The cover names them and the year, ${of}` };
    }
    case 'all_counties': return { title: 'All 47 counties are there', note: `In each of the ${amount(detail.tables)} tables we use` };
    case 'groups_add_up': return { title: `The ${inWords(amount(detail.groups))} ministry groups add up`, note: `To the report’s own total${whole ? '' : `, ${billions(amount(detail.total))}`}` };
    case 'offices_have_totals': return { title: `All ${amount(detail.offices)} offices have a total`, note: 'In each office’s own table' };
    case 'tables_add_up': {
      const misses = new Set((Array.isArray(detail.misses) ? detail.misses : []).map(miss => say(object(miss).table))).size;
      return { title: 'The tables add up', note: !misses ? 'Each one matches its own printed total' : misses === 1 ? '1 misses its own printed total by a little. We keep a note of the gap' : `${misses} miss their own printed total by a little. We keep a note of each gap` };
    }
    case 'blanks_stay_blank': {
      const left = blanksOf(one).length;
      return { title: 'Blanks stay blank', note: left ? `${many(left, 'county', 'counties')} left something out. It never shows as zero` : 'No county left anything out' };
    }
    case 'every_figure_has_its_page': return { title: 'Every figure has its page', note: 'So readers can open the report and see it' };
    default: return null;
  }
}
const MOST_SAID = 80;
const sentence = (...parts: (string | null)[]) => parts.filter(Boolean).join(', ');
function failed({ detail, page }: Check): Said {
  const table = say(detail.table), on = page === null ? null : `page ${page}`, part_of = sentence(table, on);
  switch (detail.problem) {
    case 'no_total_row': return { title: 'One office’s table couldn’t be read', note: `${sentence(table, say(detail.office), on)}. We found no total row in it` };
    case 'table_not_found': return { title: 'One table couldn’t be read', note: `We couldn’t find ${table ?? 'it'} in it` };
    case 'county_missing': return { title: 'One county is missing', note: `${countyName(say(detail.county) ?? 'One county')} is missing from ${table ?? 'a table'}` };
    case 'groups_do_not_add_up': return { title: 'The groups don’t add up', note: 'The groups don’t add up to the report’s total' };
    case 'gap_too_big': return { title: 'One table doesn’t add up', note: `${table ?? 'It'} misses its own printed total by ${detail.unit === 'KES' ? longAmount(Math.abs(amount(detail.by))) : plain(Math.abs(amount(detail.by)))}, more than any report we hold` };
    // What the cover says comes out of a PDF, so it is shown as words and cut short.
    case 'wrong_cover': return { title: 'It isn’t the report we expected', note: say(detail.said) ? `The cover says “${say(detail.said)!.slice(0, MOST_SAID)}”, so this isn’t the report we expected` : 'The cover doesn’t name the report we expected' };
    case 'not_a_report': return { title: 'The file couldn’t be opened', note: 'We couldn’t open this file as a report' };
    default: return { title: 'We couldn’t read all of it', note: part_of };
  }
}
/** `whole`: every check passed, so the totals stand in their own box. */
export const checkSaid = (one: Check, whole = true): Said => (one.ok ? passed(one, whole) : null) ?? (one.ok ? { title: 'We checked one more thing', note: '' } : failed(one));
/** The same, in the few words a row of the list has room for. */
export const problemSaid = (problem: Check | null) => !problem ? 'We couldn’t read all of it' : problem.detail.problem === 'no_total_row' ? 'One table couldn’t be read' : failed(problem).title;

/** Plain text that somebody can work from. It holds only what we worked out ourselves. */
export function detailsOf(report: OneReport): string {
  const wrong = report.checks.find(one => !one.ok), told = wrong && checkSaid(wrong);
  const line = (name: string, value: unknown) => value === null || value === undefined || value === '' ? null : `${name}: ${value}`;
  return [
    line('Report', `${report.name}, ${report.publisher}`), line('Address', report.url), line('Fingerprint (SHA-256)', report.sha256),
    line('Table', say(wrong?.detail.table)), line('Office', say(wrong?.detail.office)), line('County', say(wrong?.detail.county)), line('Page', wrong?.page),
    line('What failed', told ? [told.title, told.note].filter(Boolean).join('. ') : 'We couldn’t read all of it'), line('Check', wrong && [wrong.code, say(wrong.detail.problem)].filter(Boolean).join(', ')),
  ].filter(Boolean).join('\n');
}

/* ── The rows of the list ── */

export interface ReportRow { key: string; title: string; mark: 'done' | 'late' | 'failed' | 'not_started' | 'going'; note: string; button: { label: string; href: string; main: boolean } | null }
const LIST = '/admin/data/new-reports';
export const reportPage = (id: string) => `${LIST}/${id}`;
/** Where "Add it" goes. The box fills in the address of this one. */
export const addPage = (id?: string) => `${LIST}${id ? `?add=${id}` : ''}#add`;
const from = ({ publisher, published_on }: Head) => `${publisher}${published_on ? `, ${publishedOn(published_on)}` : ''}.`;
export const BEING_READ = 'It is being read now, which takes a few minutes. You can close this page';

const KEPT: Record<Came, string> = {
  asked_human: 'Their site asked us to prove we’re human, so we left.', turned_away: 'Their site turned us away.', no_answer: 'Their site didn’t answer.',
  looked: 'Their site didn’t give us the file.', not_read: 'Their site didn’t give us the file.',
};
export const outRow = (one: OutReport): ReportRow => ({
  key: one.id, title: one.name, mark: 'late', note: `A new ${one.kind === 'county' ? 'counties’' : 'national'} report is out. ${KEPT[one.came ?? 'looked']} You can save it in your browser and add it`,
  button: { label: 'Add it', href: addPage(one.id), main: true },
});
export function waitingRow(one: WaitingReport): ReportRow {
  const row = { key: one.id, title: one.name }, go = (label: string, main: boolean) => ({ label, href: reportPage(one.id), main });
  if (one.state === 'unreadable') return isGoing(one.reading) ? { ...row, mark: 'going', note: BEING_READ, button: go('See why', false) }
    : { ...row, mark: 'failed', note: `${from(one)} ${problemSaid(one.problem)}`, button: go('See why', false) };
  if (one.put_back_at) return { ...row, mark: 'done', note: 'The old figures are back. Every page shows what it showed before. The new report is still here', button: go('Look at it again', false) };
  if (one.differs) return { ...row, mark: 'late', note: `The ${one.publisher}’s own file isn’t the same as the one you added. ${one.differs.figures === 1 ? '1 figure differs' : `${one.differs.figures} figures differ`}`, button: go('Look at it', true) };
  const first = one.look_first ? `${many(one.look_first, 'figure')} to look at first` : one.left_to_confirm ? `${many(one.left_to_confirm, 'thing')} to check` : '';
  return { ...row, mark: 'done', note: [from(one), first].filter(Boolean).join(' '), button: go('Look at it', true) };
}
/** The newest first: the later months, and of the same months the one that came out last. */
export const newestFirst = <T extends { year: string; part: Part; published_on?: string | null }>(rows: readonly T[]): T[] =>
  [...rows].sort((a, b) => covers(b) - covers(a) || (b.published_on ?? '').localeCompare(a.published_on ?? ''));

/** Today's line: the newest one that is ready, or else the newest row's own line and button. */
export function todaysReport(reports: NewReports): { note: string; button: NonNullable<ReportRow['button']> } | null {
  const waits = reports.waiting.filter(one => one.put_back_at === null);
  const ready = newestFirst(waits.filter(one => one.state === 'ready'))[0];
  if (ready) return { note: `${ready.name}. Readers don’t see it yet`, button: { label: 'Look at it', href: reportPage(ready.id), main: true } };
  const [newest] = newestFirst<WaitingReport | OutReport>([...waits, ...reports.out]);
  if (!newest) return null;
  const row = 'came' in newest ? outRow(newest) : waitingRow(newest);
  return { note: 'came' in newest ? row.note : problemSaid(newest.problem), button: row.button! };
}

/** What comes next, and what we can say about it. The two reports share a line when it is the same one. */
export function nextRows({ next, looked }: NewReports): Said[] {
  const note = (kind: Kind) => {
    const look = looked[kind];
    if (!look) return 'Controller of Budget. We haven’t looked yet';
    return look.came === 'looked' ? 'Controller of Budget. Not out yet. We look every night'
      : look.came === 'not_read' ? 'Controller of Budget. We couldn’t read their list last time, so we can’t tell if it is out' : 'Controller of Budget. Their site didn’t let us in last time, so we can’t tell if it is out';
  };
  const [one, other] = next;
  if (next.length === 2 && one.kind !== other.kind && period(one) === period(other) && note(one.kind) === note(other.kind)) return [{ title: `The counties’ and national reports, ${period(one)}`, note: note(one.kind) }];
  return next.map(row => ({ title: `${row.kind === 'county' ? 'The counties’ report' : 'The national report'}, ${period(row)}`, note: note(row.kind) }));
}

/* ── Times ── */

const day = (moment: string | number, timeZone?: string) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(moment));
/** "at 9:41 am", and with its date when that wasn't today */
export const atTime = (moment: string, now: number, timeZone?: string) => day(moment, timeZone) === day(now, timeZone) ? `at ${clock(moment, timeZone)}` : `on ${nightDate(moment, timeZone)}, ${clock(moment, timeZone)}`;
/** "last night" only for one the night's own load read, in the last day. */
export function whenRead({ read_at, added_by_owner }: Pick<Head, 'read_at' | 'added_by_owner'>, now: number, timeZone?: string): string | null {
  if (!read_at) return null;
  const hour = new Date(read_at).getUTCHours(), today = day(read_at, timeZone) === day(now, timeZone);
  const local = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone }).format(new Date(read_at)));
  if (!added_by_owner && hour >= 2 && hour < 8 && now - Date.parse(read_at) < 86_400_000) return today && local >= 17 ? 'tonight' : 'last night';
  return today ? 'today' : `on ${nightDate(read_at, timeZone)}`;
}

/* ── Every county ── */

export const FIGURE_NAMES: Record<CountyFigure, string> = { given: 'Money given', spent: 'Spent', own_income: 'Raised themselves', unpaid_bills: 'Unpaid bills', stopped_projects: 'Stopped projects', money_score: 'Money score' };

/** The biggest change first. A figure the new report leaves out is no change at all: it is told apart, before them. */
export function byChange(lines: readonly CountyLine[], what: CountyFigure): CountyLine[] {
  const rank = ({ old, new: now }: OldAndNew) => old !== null && now === null ? 0 : old !== null && now !== null ? (old === now ? 3 : 1) : now !== null ? 2 : 4;
  const size = ({ old, new: now }: OldAndNew) => {
    if (old === null || now === null) return old ?? now ?? 0;
    if (what === 'money_score' || what === 'stopped_projects') return Math.abs(now - old);
    const [low, high] = [old, now].sort((a, b) => a - b);
    return low > 0 ? high / low : Infinity;
  };
  return [...lines].sort((a, b) => {
    const [one, other] = [a.figures[what], b.figures[what]], [first, second] = [size(one), size(other)];
    return rank(one) - rank(other) || (first === second ? 0 : second > first ? 1 : -1) || a.name.localeCompare(b.name);
  });
}
