import type { PostFigure } from '@/components/admin/kit/types';
import { readFigure } from '@/lib/admin/postFigures';
import api from './axios';

/** What goes out and when, and what went out, as backend/social/studio/plan.py sends them. */
export type PlanState = 'waiting' | 'in_line' | 'out' | 'not_out';
export interface PlannedPost { post_id: string; version: number; title: string; at: string | null; state: PlanState; platforms: string[]; asset_id: string | null; figure: PostFigure | null }
export interface PostMonth { month: string; on: boolean; waiting: number; posts: PlannedPost[]; more: boolean; right_away: PlannedPost[] }
export interface Report { key: string; title: string; publisher: string; every: string }

export type PlaceState = 'out' | 'not_out' | 'unsure' | 'on_its_way' | 'stopped';
/** A number that is `null` is one we can't tell yet. It is never 0. */
export interface Place {
  target_id: string; platform: string; name: string; state: PlaceState; url: string | null;
  saw: number | null; liked: number | null; shared: number | null; came_over: number | null; counted_at: string | null;
  why: string | null; can_retry: boolean; why_not: string | null;
}
export interface PostedPost { post_id: string; title: string; at: string; asset_id: string | null; figure: PostFigure | null; places: Place[] }
export interface Posted { posts: PostedPost[]; on: boolean; page: number; has_more: boolean }

const wrong = (): never => { throw new Error('The posts came back in a shape we don’t know.'); };
const object = (v: unknown) => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : wrong();
const text = (v: unknown) => typeof v === 'string' ? v : wrong();
const yes = (v: unknown) => typeof v === 'boolean' ? v : wrong();
const count = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : wrong();
const maybe = <T,>(v: unknown, read: (item: unknown) => T) => v === null ? null : read(v);
const date = (v: unknown) => Number.isFinite(Date.parse(text(v))) ? text(v) : wrong();
const list = <T,>(v: unknown, read: (item: unknown) => T): T[] => Array.isArray(v) ? v.map(read) : wrong();
const choice = <T extends string>(v: unknown, all: readonly T[]) => all.find(one => one === v) ?? wrong();
const link = (v: unknown) => { const url = text(v); return url.startsWith('https://') ? url : null; };

const planned = (v: unknown): PlannedPost => {
  const o = object(v);
  return { post_id: text(o.post_id), version: count(o.version), title: text(o.title), at: maybe(o.at, date), state: choice(o.state, ['waiting', 'in_line', 'out', 'not_out'] as const),
    platforms: list(o.platforms, text), asset_id: maybe(o.asset_id, text), figure: maybe(o.figure, readFigure) };
};
export function decodeMonth(v: unknown): PostMonth {
  const o = object(v);
  return { month: text(o.month), on: yes(o.on), waiting: count(o.waiting), posts: list(o.posts, planned).map(post => post.at ? post : wrong()), more: yes(o.more), right_away: list(o.right_away, planned) };
}
export const decodeReports = (v: unknown): Report[] => list(object(v).reports, item => {
  const o = object(item);
  return { key: text(o.key), title: text(o.title), publisher: text(o.publisher), every: text(o.every) };
});
export function decodePosted(v: unknown): Posted {
  const o = object(v);
  return {
    on: yes(o.on), page: count(o.page), has_more: yes(o.has_more),
    posts: list(o.posts, item => {
      const p = object(item);
      return { post_id: text(p.post_id), title: text(p.title), at: date(p.at), asset_id: maybe(p.asset_id, text), figure: maybe(p.figure, readFigure), places: list(p.places, one => {
        const r = object(one);
        return { target_id: text(r.target_id), platform: text(r.platform), name: text(r.name), state: choice(r.state, ['out', 'not_out', 'unsure', 'on_its_way', 'stopped'] as const), url: maybe(r.url, link),
          saw: maybe(r.saw, count), liked: maybe(r.liked, count), shared: maybe(r.shared, count), came_over: maybe(r.came_over, count), counted_at: maybe(r.counted_at, date),
          why: maybe(r.why, text), can_retry: yes(r.can_retry), why_not: maybe(r.why_not, text) };
      }) };
    }),
  };
}

const get = async <T,>(path: string, read: (v: unknown) => T, signal?: AbortSignal) =>
  read((await api.get(`/admin/social/studio${path}`, { signal, headers: { 'Cache-Control': 'no-store' } })).data);
export const postPlan = {
  month: (month: string, signal?: AbortSignal) => get(`/month?month=${encodeURIComponent(month)}`, decodeMonth, signal),
  reports: (signal?: AbortSignal) => get('/reports-to-watch', decodeReports, signal),
  posted: (page: number, signal?: AbortSignal) => get(`/posted?page=${page}`, decodePosted, signal),
};

/** The answer to "move": when it goes out now. */
export const decodeMoved = (v: unknown) => ({ at: date(object(v).at) });
/** The answer to "take it back": how many places already had it. */
export const decodeTakenBack = (v: unknown) => ({ already: list(object(object(v).cancellation).in_flight_target_ids, text).length });
