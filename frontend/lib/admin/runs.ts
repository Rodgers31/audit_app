import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Night, Reason } from '@/components/admin/kit';
import api from '@/lib/api/axios';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { count, object, text } from './audit';
import { readSources } from './nights';

/* ── One source, or the whole load, read when the owner asks: /api/v1/admin/runs ── */

/** The night's own load, started now. It has no try, and is told source by source. */
export const WHOLE_LOAD = 'all';

const KINDS = ['try', 'load', 'put_back'] as const;
const STATES = ['asked', 'started', 'finished', 'failed', 'not_started'] as const;
const CHANGES = ['changed', 'added', 'gone'] as const;

export type RunKind = (typeof KINDS)[number];
export type RunState = (typeof STATES)[number];
export interface ChangedPart { label: string; unit: string | null; old: string | null; new: string | null }
export interface Change { kind: (typeof CHANGES)[number]; place: string; what: string; period: string | null; parts: ChangedPart[] }
export interface RunResult {
  /** The newest year or month in it. `null` for the sources that don't have one. */
  report: string | null;
  read: number | null;
  same: number | null;
  /** `null` when it can't be told, and then `cant_tell` says why */
  would_change: number | null;
  refused: number;
  changes: Change[];
  /** `changes` holds the first two hundred of them */
  changes_total: number | null;
  cant_tell: string | null;
  /** Only when it read a report the owner handed in: what its cover says, and how many of its tables we could add up */
  handed_in?: { year: string; part: string; tables: { checked: number; match: number } | null };
}
export interface Run extends Partial<Pick<Night, 'sources' | 'sources_total' | 'sources_loaded'>> {
  id: string; source: string; kind: RunKind; of: string | null; state: RunState;
  /** The fingerprint of the handed-in report it read. `null` when it read the publisher's site. */
  file: string | null;
  asked_at: string; started_at: string | null; finished_at: string | null;
  /** GitHub is done with it, so another may start */
  over: boolean;
  reason: Reason | null; record_url: string | null; pages_refreshed: boolean | null;
  /** Until when this try may be loaded. `null` when it can't be. */
  load_until: string | null;
  result: RunResult | null;
}
export interface Nightly { on: boolean; changed_at: string | null; can_switch: boolean }
/** The newest load from here, while its old figures can still be put back. `why_not` says when they no longer can. */
export interface WayBack { run: string; loaded_at: string; figures: number; why_not: Reason | null }
export interface RunPlace {
  source: string;
  /** False when the server has no key for GitHub. Then there is no button at all. */
  can_run: boolean;
  /** False for the one that only loads with all the others */
  can_load: boolean;
  /** How many the whole load would read. Only on its own page, and `null` when it can't be told */
  sources: { on: number; of: number } | null;
  /** Why it can't start just now */
  why_not: Reason | null;
  usual_minutes: { from: number; to: number } | null;
  next_night_at: string;
  nightly: Nightly | null;
  open: Run | null;
  last: Run | null;
  back: WayBack | null;
}

const bad = () => new Error('Invalid admin answer');
const orNull = <T,>(value: unknown, read: (value: unknown) => T): T | null => value === null ? null : read(value);
const words = (value: unknown) => text(value, 4000);
const list = <T,>(value: unknown, read: (value: unknown) => T): T[] => { if (!Array.isArray(value)) throw bad(); return value.map(read); };
const yes = (value: unknown): boolean => { if (typeof value !== 'boolean') throw bad(); return value; };
const time = (value: unknown): string => { const given = text(value, 40); if (!/^\d{4}-\d\d-\d\dT.*Z$/.test(given) || Number.isNaN(Date.parse(given))) throw bad(); return given; };
const oneOf = <T extends string>(choices: readonly T[]) => (value: unknown): T => { if (!choices.includes(value as T)) throw bad(); return value as T; };
const readReason = (value: unknown): Reason => { const given = object(value); return { code: words(given.code), text: words(given.text) }; };

const readHandedIn = (value: unknown) => {
  const given = object(value);
  return { year: words(given.year), part: words(given.part), tables: orNull(given.tables, told => { const tables = object(told); return { checked: count(tables.checked), match: count(tables.match) }; }) };
};

function readResult(value: unknown): RunResult {
  const row = object(value);
  const answer = {
    report: orNull(row.report, words), read: orNull(row.read, count), same: orNull(row.same, count), would_change: orNull(row.would_change, count),
    refused: count(row.refused), changes_total: orNull(row.changes_total, count), cant_tell: orNull(row.cant_tell, words),
    changes: list(row.changes, one => {
      const change = object(one);
      return {
        kind: oneOf(CHANGES)(change.kind), place: words(change.place), what: words(change.what), period: orNull(change.period, words),
        parts: list(change.parts, part => { const given = object(part); return { label: words(given.label), unit: orNull(given.unit, words), old: orNull(given.old, words), new: orNull(given.new, words) }; }),
      };
    }),
    ...(row.handed_in !== undefined && { handed_in: readHandedIn(row.handed_in) }),
  };
  // A number that isn't known is never left without its reason.
  if ((answer.would_change === null) !== (answer.cant_tell !== null) || (answer.changes_total === null ? answer.changes.length > 0 : answer.changes.length > answer.changes_total)) throw bad();
  return answer;
}

export function readRun(value: unknown): Run {
  const row = object(value), record = orNull(row.record_url, words), state = oneOf(STATES)(row.state);
  if (record !== null && !record.startsWith('https://github.com/')) throw bad();
  const run = {
    id: words(row.id), source: words(row.source), kind: oneOf(KINDS)(row.kind), of: orNull(row.of, words), file: orNull(row.file ?? null, words), state,
    asked_at: time(row.asked_at), started_at: orNull(row.started_at, time), finished_at: orNull(row.finished_at, time),
    over: yes(row.over), reason: orNull(row.reason, readReason), record_url: record, pages_refreshed: orNull(row.pages_refreshed, yes),
    load_until: orNull(row.load_until, time), result: orNull(row.result, readResult),
    ...(row.source === WHOLE_LOAD && readSources(row)),
  };
  if ((state === 'finished' && run.source !== WHOLE_LOAD) !== (run.result !== null)) throw bad();
  return run;
}

const readNightly = (value: unknown): Nightly => { const row = object(value); return { on: yes(row.on), changed_at: orNull(row.changed_at, time), can_switch: yes(row.can_switch) }; };
export function readRunPlace(value: unknown): RunPlace {
  const row = object(value);
  return {
    source: words(row.source), can_run: yes(row.can_run), can_load: yes(row.can_load), sources: orNull(row.sources, given => { const many = object(given); return { on: count(many.on), of: count(many.of) }; }), why_not: orNull(row.why_not, readReason), next_night_at: time(row.next_night_at),
    usual_minutes: orNull(row.usual_minutes, given => { const minutes = object(given); return { from: count(minutes.from), to: count(minutes.to) }; }),
    nightly: orNull(row.nightly, readNightly), open: orNull(row.open, readRun), last: orNull(row.last, readRun),
    back: orNull(row.back, given => { const load = object(given); return { run: words(load.run), loaded_at: time(load.loaded_at), figures: count(load.figures), why_not: orNull(load.why_not, readReason) }; }),
  };
}

/** A run with more still to come: its result, or for one that changes figures the word that the pages were refreshed. */
export const goesOn = (run: Run) => !run.over && (run.kind !== 'try' || run.state === 'asked' || run.state === 'started');

const at = (source: string) => `/admin/runs/${encodeURIComponent(source)}`;
const SOON = 5_000, NOW_AND_THEN = 30_000;

/** What the page needs before it draws a button, and a run that is still going. */
export function useRunPlace(source: string) {
  const { isAdmin } = useAdmin();
  const { user } = useAuth();
  return useQuery({
    queryKey: ['admin', 'run-place', user?.id, source],
    queryFn: async ({ signal }) => readRunPlace((await api.get(at(source), { signal })).data),
    enabled: isAdmin && !!user?.id,
    staleTime: SOON,
    // What is in the way passes by itself.
    refetchInterval: query => query.state.data?.why_not ? NOW_AND_THEN : false,
    // A source that can't be run from here is an answer. Asking again won't change it.
    retry: (times, error) => times < 1 && (error as { response?: { status?: number } }).response?.status !== 404,
  });
}

/** One run, asked about again until nothing more can come of it. */
export function useRun(id: string | null) {
  const { isAdmin } = useAdmin();
  const { user } = useAuth();
  const queries = useQueryClient();
  const run = useQuery({
    queryKey: ['admin', 'run', user?.id, id],
    queryFn: async ({ signal }) => readRun((await api.get(`/admin/runs/run/${encodeURIComponent(id!)}`, { signal })).data),
    enabled: isAdmin && !!user?.id && id !== null,
    refetchInterval: query => !query.state.data || goesOn(query.state.data) ? SOON : false,
    retry: 1,
  });
  const over = run.data?.over, kind = run.data?.kind;
  useEffect(() => {
    if (!over) return;
    void queries.invalidateQueries({ queryKey: ['admin', 'run-place'] });
    if (kind !== 'try') for (const what of ['source', 'sources', 'history', 'nights', 'night']) void queries.invalidateQueries({ queryKey: ['admin', what] });
  }, [over, kind, queries]);
  return run;
}

/** Ask for it. The answer is "asked for", and not yet "started". */
export function useStartRun(source: string) {
  const { user } = useAuth();
  const queries = useQueryClient();
  return useMutation({
    mutationFn: async (ask: { kind: 'try'; file?: string } | { kind: 'load' | 'put_back'; of?: string; file?: string }) => readRun((await api.post(at(source), ask)).data),
    onSuccess: run => queries.setQueryData(['admin', 'run', user?.id, run.id], run),
    onSettled: () => queries.invalidateQueries({ queryKey: ['admin', 'run-place'] }),
  });
}

/** Read it every night, or stop. */
export function useNightSwitch(source: string) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: async (on: boolean) => readNightly((await api.put(`${at(source)}/nightly`, { on })).data),
    onSettled: () => Promise.all(['run-place', 'nights', 'night'].map(what => queries.invalidateQueries({ queryKey: ['admin', what] }))),
  });
}

/** The server's own sentence on why not. Nothing when it gave none. */
export function whyRefused(error: unknown): string | null {
  const given = (error as { response?: { status?: number; data?: { text?: unknown } } } | null)?.response;
  return given && (given.status === 409 || given.status === 503) && typeof given.data?.text === 'string' ? given.data.text : null;
}

/** "KES 1,200,000", "KES 3.5 billion", "4.5%". The stored number, with nothing rounded away. */
export function amount(value: string | null, unit: string | null): string {
  if (value === null) return 'nothing';
  if (unit === null || !/^-?\d+(\.\d+)?$/.test(value)) return value;
  const [whole, parts = ''] = value.split('.'), rest = parts.replace(/0+$/, '');
  const number = whole.replace(/\B(?=(\d{3})+$)/g, ',') + (rest && `.${rest}`);
  if (unit === 'percent') return `${number}%`;
  const [, money, size = ''] = /^(KES|USD)( .+)?$/.exec(unit) ?? [];
  // The money and its number stay on one line.
  return money ? `${money}\u00a0${number}${size}` : `${number} ${unit}`;
}
