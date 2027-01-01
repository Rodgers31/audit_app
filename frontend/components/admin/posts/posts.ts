import { useQuery } from '@tanstack/react-query';
import type { FigurePicture, PicturePart, PictureStyle, PostFigure } from '@/components/admin/kit/types';
import { reportHref } from '@/components/kit/format';
import api from '@/lib/api/axios';
import { SOCIAL_PLATFORMS, type SocialAccount, type SocialDraftInput, type SocialPlatform, type SocialReference } from '@/lib/api/social';
import { count, object, text, timestamp } from '@/lib/admin/audit';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { socialKeys } from '@/lib/hooks/useSocial';
import { SITE } from './links';

/* ── What the server promises. An answer of another shape is refused, so a page never shows half a figure. ── */

/** A figure with its amount written out, such as "KES 86,899,380,000". `null` when the report prints it that way. */
export type Figure = Omit<PostFigure, 'proof'> & { proof: PostFigure['proof'] & { in_full: string | null } };
export type FigureGroup = PostFigure['group'];
export interface FigurePage { figures: Figure[]; total: number; page: number; pages: number; /** Parts of the site we couldn't read just now */ unread: string[] }
export interface Source { url: string; publisher: string }
/** What one saved post says: its words, its sources and the figure they hold, when the site shows it. */
export interface WhatItSays { words: string; link: string | null; sources: Source[]; figure: Figure | null; needs_a_figure: boolean }
export interface WaitingPost extends WhatItSays {
  id: string; title: string; version: number; revision_id: string; created_at: string;
  /** The first picture or video saved with the post */
  own_picture: string | null;
  platforms: SocialPlatform[];
}
export interface ToCheck { posting_on: boolean; posts: WaitingPost[]; total: number; page: number; pages: number; old_drafts: number; ideas: Figure[] }

const wrong = () => new Error('Invalid admin answer');
const orNull = <T,>(value: unknown, read: (value: unknown) => T): T | null => value === null || value === undefined ? null : read(value);
const words = (most: number) => (value: unknown) => text(value, most);
function yes(value: unknown): boolean { if (typeof value !== 'boolean') throw wrong(); return value; }
function list<T>(value: unknown, read: (value: unknown) => T, most = 100): T[] { if (!Array.isArray(value) || value.length > most) throw wrong(); return value.map(read); }
function one<T extends string>(all: readonly T[]) {
  return (value: unknown): T => { if (!all.includes(value as T)) throw wrong(); return value as T; };
}
const STYLES: readonly PictureStyle[] = ['big', 'note', 'receipt', 'stamp', 'bar'];
const GROUPS: readonly FigureGroup[] = ['counties', 'audits', 'debt', 'budget'];

function part(value: unknown): PicturePart {
  const given = object(value), amount = orNull(given.amount, number => { if (typeof number !== 'number' || !Number.isFinite(number)) throw wrong(); return number; });
  return { label: text(given.label, 200), value: text(given.value, 60), amount };
}
function picture(value: unknown): FigurePicture {
  const given = object(value), tone = orNull(given.tone, one(['good', 'bad'] as const)), art = orNull(given.art, one(['bills'] as const));
  return {
    style: one(STYLES)(given.style), top: text(given.top, 300), big: text(given.big, 100), bottom: text(given.bottom, 300),
    parts: list(given.parts, part, 6), ...(tone ? { tone } : {}), ...(art ? { art } : {}),
  };
}
export function readFigure(value: unknown): Figure {
  const given = object(value), source = object(given.source), proof = object(given.proof);
  return {
    key: text(given.key, 200), group: one(GROUPS)(given.group), sentence: text(given.sentence, 600), words: text(given.words, 5000),
    hashtags: list(given.hashtags, words(80), 20), page_url: text(given.page_url, 500), picture: picture(given.picture),
    source: { label: text(source.label, 300), page: orNull(source.page, count), url: text(source.url, 2000) },
    proof: {
      shown: text(proof.shown, 200), printed: text(proof.printed, 400), unit: orNull(proof.unit, words(300)), table: orNull(proof.table, words(400)),
      row: orNull(proof.row, words(300)), quote: orNull(proof.quote, words(6000)), in_full: orNull(proof.in_full, words(200)),
    },
    early: yes(given.early),
  };
}
export function readFigures(value: unknown): FigurePage {
  const given = object(value);
  return { figures: list(given.figures, readFigure), total: count(given.total), page: count(given.page), pages: count(given.pages), unread: list(given.unread, words(60), 10) };
}
export function readWhatItSays(value: unknown): WhatItSays {
  const given = object(value);
  return {
    words: text(given.words, 100_000), link: orNull(given.link, words(4000)), figure: orNull(given.figure, readFigure), needs_a_figure: yes(given.needs_a_figure),
    sources: list(given.sources, item => { const source = object(item); return { url: text(source.url, 4000), publisher: text(source.publisher, 1000) }; }),
  };
}
function waitingPost(value: unknown): WaitingPost {
  const given = object(value), created_at = text(given.created_at, 40);
  if (timestamp(created_at) === null) throw wrong();
  return {
    ...readWhatItSays(given), id: text(given.id, 36), title: text(given.title, 1000), version: count(given.version), revision_id: text(given.revision_id, 36),
    created_at, own_picture: orNull(given.own_picture, words(36)), platforms: list(given.platforms, one(SOCIAL_PLATFORMS), 5),
  };
}
export function readToCheck(value: unknown): ToCheck {
  const given = object(value);
  return {
    posting_on: yes(given.posting_on), posts: list(given.posts, waitingPost), total: count(given.total), page: count(given.page), pages: count(given.pages),
    old_drafts: count(given.old_drafts), ideas: list(given.ideas, readFigure),
  };
}

/* ── Reading ── */

function useWho() { const { isAdmin } = useAdmin(), { user } = useAuth(); return { enabled: isAdmin && !!user?.id, who: user?.id }; }
const ask = async <T,>(path: string, read: (value: unknown) => T, signal: AbortSignal, params?: object) =>
  read((await api.get(`/admin/post-figures${path}`, { signal, params })).data);

/** Everything the Posts page shows. It is asked again after any change to a post, as its key is one of the post lists. */
export function useToCheck(page: number) {
  const { enabled, who } = useWho();
  return useQuery({
    queryKey: [...socialKeys.lists(who), 'to-check', page], enabled, staleTime: 30_000, retry: 1,
    queryFn: ({ signal }) => ask('/to-check', readToCheck, signal, { page }),
  });
}
/** The figure in one saved post. Asked again when the post is saved with other words. */
export function useFigureOfPost(post: string | undefined, revision: string | undefined) {
  const { enabled, who } = useWho();
  return useQuery({
    queryKey: ['admin', 'post-figure', who, 'post', post, revision], enabled: enabled && !!post && !!revision, staleTime: 300_000, retry: false,
    queryFn: ({ signal }) => ask(`/of-post/${encodeURIComponent(post!)}`, readWhatItSays, signal),
  });
}
export function useFigure(key: string | null) {
  const { enabled, who } = useWho();
  return useQuery({
    queryKey: ['admin', 'post-figure', who, 'one', key], enabled: enabled && !!key, staleTime: 300_000, retry: 1,
    queryFn: ({ signal }) => ask('/one', readFigure, signal, { key }),
  });
}
export function useFigures(group: FigureGroup | null, q: string, page: number) {
  const { enabled, who } = useWho();
  return useQuery<FigurePage>({
    queryKey: ['admin', 'post-figure', who, 'list', group, q, page], enabled, staleTime: 300_000, retry: 1, placeholderData: before => before,
    queryFn: ({ signal }) => ask('', readFigures, signal, { page, ...(group ? { group } : {}), ...(q ? { q } : {}) }),
  });
}

/* ── Words the pages share ── */

export const PLATFORM: Record<SocialPlatform, string> = { facebook: 'Facebook', instagram: 'Instagram', threads: 'Threads', x: 'X', tiktok: 'TikTok' };

const NEARLY_A_YEAR = 330 * 86_400_000;
/** "1 November". The year is added when it was so long ago that the day alone could be either year's. */
export function dayOf(moment: string, now = Date.now()): string {
  const day = new Date(moment);
  return day.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(now - day.getTime() < NEARLY_A_YEAR ? {} : { year: 'numeric' }) });
}
/** "Controller of Budget" from "Controller of Budget, 2025/26". The small lines leave the year out. */
export const publisherOf = (figure: Figure) => figure.source.label.split(',')[0];
/** What a source line needs for a figure, or for the first report a post names. */
export function sourceOf(post: Pick<WhatItSays, 'figure' | 'sources'>) {
  if (post.figure) return { publisher: publisherOf(post.figure), page: post.figure.source.page, href: reportHref(post.figure.source.url, post.figure.source.page) };
  return post.sources.length ? { publisher: post.sources[0].publisher, page: null, href: reportHref(post.sources[0].url) } : null;
}
/** The first thing it says: everything up to the first empty line. */
export const firstWords = (words: string) => words.trim().split(/\n\s*\n/)[0];

/* ── A post from a figure ── */

const kindOf = (figure: Figure) => figure.source.label.startsWith('Auditor') ? 'audit_finding' : figure.group === 'debt' ? 'debt_update' : 'budget_update';
/**
 * Fills a post in from a figure: its words, link, hashtags, report and title. What
 * the owner already chose, where it goes and its own pictures, stays. A post that
 * goes nowhere yet gets Facebook, and Instagram only when there is a picture to send:
 * one it has, or one that can be made from the figure.
 */
export function fromFigure(figure: Figure, post: SocialDraftInput, accounts: readonly SocialAccount[], canMake = false): SocialDraftInput {
  const { master, targets } = post.document;
  const ready = accounts.filter(account => account.connection_state === 'connected' && account.publishing_enabled && (account.platform === 'facebook' || account.platform === 'instagram' && (canMake || master.media.length > 0)));
  return {
    title: figure.sentence.replace(/\.$/, '').slice(0, 180), content_type: kindOf(figure),
    references: [{ url: figure.source.url, label: figure.source.label }],
    document: {
      ...post.document, master: { ...master, text: figure.words, link: SITE + figure.page_url, hashtags: figure.hashtags.map(tag => tag.startsWith('#') ? tag : `#${tag}`) },
      targets: targets.length ? targets.map(target => ({ ...target, overrides: target.overrides.media ? { media: target.overrides.media } : {} }))
        : ready.map(account => ({ account_id: account.id, format: master.media.length ? 'image' as const : 'text' as const, overrides: {} })),
    },
  };
}
const HOMES: readonly [string, string][] = [
  ['cob.go.ke', 'Controller of Budget'], ['kra.go.ke', 'Revenue Authority'], ['treasury.go.ke', 'Treasury'], ['oagkenya.go.ke', 'Auditor-General'],
];
/** Who each report is from, before the post is saved and the server can say. */
export const sourcesOf = (references: readonly SocialReference[]): Source[] => references.flatMap(({ url, label }) => {
  try {
    const host = new URL(url).hostname;
    return [{ url, publisher: HOMES.find(([home]) => host === home || host.endsWith(`.${home}`))?.[1] ?? label ?? host.replace(/^www\./, '') }];
  } catch { return []; }
});
