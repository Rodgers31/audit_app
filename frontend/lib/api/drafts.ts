import type { PostFigure } from '@/components/admin/kit/types';
import { readFigure } from '@/lib/admin/postFigures';
import api from './axios';

/** What the newest nightly load did about drafts, and what one source would write today. Both only read. */
export type Nightly = Record<'reports' | 'figures', 'on' | 'off' | 'unknown'>;
export interface Tried { source: string; found: boolean; why: string | null; words: string | null; figure: PostFigure | null; proof: { label: string; page: number | null; url: string } | null }

const wrong = (): never => { throw new Error('The drafts came back in a shape we don’t know.'); };
const object = (v: unknown) => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : wrong();
const text = (v: unknown) => typeof v === 'string' ? v : wrong();
const state = (v: unknown) => v === 'on' || v === 'off' || v === 'unknown' ? v : wrong();

export function decodeNightly(v: unknown): Nightly { const o = object(v); return { reports: state(o.reports), figures: state(o.figures) }; }
export function decodeTried(v: unknown): Tried {
  const o = object(v), source = text(o.source);
  if (o.found !== true) return o.found === false ? { source, found: false, why: text(o.why), words: null, figure: null, proof: null } : wrong();
  const proof = object(o.proof), url = text(proof.url), page = proof.page;
  if (!url.startsWith('https://') || page !== null && !(typeof page === 'number' && Number.isSafeInteger(page) && page > 0)) wrong();
  return { source, found: true, why: null, words: text(o.words), figure: o.figure === null ? null : readFigure(o.figure), proof: { label: text(proof.label), page: page as number | null, url } };
}
const get = async <T,>(path: string, read: (v: unknown) => T, signal?: AbortSignal) => read((await api.get(`/admin/social/generation${path}`, { signal, headers: { 'Cache-Control': 'no-store' } })).data);
export const draftsApi = {
  nightly: (signal?: AbortSignal) => get('/nightly', decodeNightly, signal),
  tryIt: (source: string) => get(`/try?source=${encodeURIComponent(source)}`, decodeTried),
};
