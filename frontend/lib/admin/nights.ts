import { useQuery } from '@tanstack/react-query';
import type { Night, NightSource, NightState, Nights, Reason, SourceState } from '@/components/admin/kit/types';
import api from '@/lib/api/axios';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { count, object, text } from './audit';

const NIGHT_STATES: readonly NightState[] = ['loaded', 'partly', 'failed', 'not_started', 'running', 'due'];
const SOURCE_STATES: readonly SourceState[] = ['loaded', 'no_answer', 'failed', 'cut_off', 'not_started', 'switched_off'];

const orNull = <T,>(value: unknown, read: (value: unknown) => T): T | null => value === null ? null : read(value);
const words = (value: unknown) => text(value, 300);
function time(value: unknown): string {
  const moment = text(value, 40);
  if (!/^\d{4}-\d{2}-\d{2}T.*Z$/.test(moment) || Number.isNaN(Date.parse(moment))) throw new Error('Invalid admin answer');
  return moment;
}
function oneOf<T extends string>(choices: readonly T[]) {
  return (value: unknown): T => {
    if (!choices.includes(value as T)) throw new Error('Invalid admin answer');
    return value as T;
  };
}
function yes(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('Invalid admin answer');
  return value;
}
function reason(value: unknown): Reason {
  const given = object(value);
  return { code: words(given.code), text: words(given.text) };
}
function readSource(value: unknown): NightSource {
  const row = object(value);
  if (row.minutes !== null && (typeof row.minutes !== 'number' || !(row.minutes >= 0))) throw new Error('Invalid admin answer');
  return {
    source: words(row.source), state: orNull(row.state, oneOf(SOURCE_STATES)),
    started_at: orNull(row.started_at, time), finished_at: orNull(row.finished_at, time),
    minutes: row.minutes, reason: orNull(row.reason, reason), job_id: orNull(row.job_id, count),
  };
}

/** What came of each source, with its counts. One that is switched off is in the list, and not in the total. */
export function readSources(value: Record<string, unknown>): Pick<Night, 'sources' | 'sources_total' | 'sources_loaded'> {
  if (!Array.isArray(value.sources)) throw new Error('Invalid admin answer');
  const sources = value.sources.map(readSource);
  const loaded = count(value.sources_loaded), total = count(value.sources_total);
  if (total !== sources.filter(row => row.state !== 'switched_off').length || loaded !== sources.filter(row => row.state === 'loaded').length) throw new Error('Invalid admin answer');
  return { sources, sources_total: total, sources_loaded: loaded };
}

/** Refuses an answer that isn't the promised shape, so a page never shows a wrong night. */
export function readNight(value: unknown): Night {
  const night = object(value);
  return {
    night: text(night.night, 10), due_at: time(night.due_at), state: oneOf(NIGHT_STATES)(night.state),
    started_at: orNull(night.started_at, time), finished_at: orNull(night.finished_at, time),
    run_finished_at: orNull(night.run_finished_at, time), ...readSources(night),
    checks: orNull(night.checks, part => {
      const checks = object(part);
      return { state: oneOf(['passed', 'failed', 'not_run'] as const)(checks.state), total: orNull(checks.total, count) };
    }),
    pages_refreshed: orNull(night.pages_refreshed, yes), reason: orNull(night.reason, reason),
    record_url: orNull(night.record_url, words), github: oneOf(['ok', 'unreadable'] as const)(night.github),
    github_asked_at: orNull(night.github_asked_at, time),
  };
}

export function readNights(value: unknown): Nights {
  const answer = object(value);
  if (!Array.isArray(answer.nights)) throw new Error('Invalid admin answer');
  return {
    nights: answer.nights.map(readNight), next_due_at: time(answer.next_due_at),
    github: oneOf(['ok', 'unreadable'] as const)(answer.github), github_asked_at: orNull(answer.github_asked_at, time),
  };
}

// The server asks GitHub in the background. While it has no answer yet, or a
// load is going, ask again soon; otherwise a night doesn't change.
const SOON = 20_000;
const again = (nights: readonly Night[] | undefined) =>
  nights?.some((night, i) => i === 0 && (night.state === 'running' || night.state === 'due' || night.github_asked_at === null)) ? SOON : false;

/** The newest nights, newest first. */
export function useNights(howMany = 14) {
  const { isAdmin } = useAdmin();
  const { user } = useAuth();
  return useQuery({
    queryKey: ['admin', 'nights', user?.id, howMany],
    queryFn: async ({ signal }) => readNights((await api.get('/admin/nights', { params: { count: howMany }, signal })).data),
    enabled: isAdmin && !!user?.id,
    staleTime: 60_000,
    refetchInterval: query => again(query.state.data?.nights),
    retry: 1,
  });
}

/** One night, by its UTC date. */
export function useNight(night: string) {
  const { isAdmin } = useAdmin();
  const { user } = useAuth();
  return useQuery({
    queryKey: ['admin', 'night', user?.id, night],
    queryFn: async ({ signal }) => readNight((await api.get(`/admin/nights/${encodeURIComponent(night)}`, { signal })).data),
    enabled: isAdmin && !!user?.id,
    staleTime: 60_000,
    refetchInterval: query => again(query.state.data && [query.state.data]),
    retry: 1,
  });
}

/* ── A night in the reader's own time ── */

/** "29 December": the evening the load was due, where the reader is. */
export const nightDate = (due: string, timeZone?: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone }).format(new Date(due));

export const nightDay = (due: string, timeZone?: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', timeZone }).format(new Date(due));

/** "8:10 pm" */
export const clock = (moment: string, timeZone?: string) =>
  new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone }).format(new Date(moment)).replace(/\s?([AP])M$/, (_, half) => ` ${half.toLowerCase()}m`);

/** "Central time" */
export function zoneName(timeZone?: string): string {
  const name = new Intl.DateTimeFormat('en-US', { timeZoneName: 'longGeneric', timeZone }).formatToParts(new Date())
    .find(part => part.type === 'timeZoneName')?.value ?? 'Your time';
  return name.replace(/ Time$/, ' time');
}
