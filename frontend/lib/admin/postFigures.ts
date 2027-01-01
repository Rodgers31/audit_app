import type { FigurePicture, PicturePart, PictureStyle, PostFigure } from '@/components/admin/kit/types';

/** One page of `GET /api/v1/admin/post-figures`, checked before anything is drawn from it. */
export interface PostFigures { figures: PostFigure[]; hasMore: boolean }

const bad = () => new Error('The figure could not be read');
type Row = Record<string, unknown>;
function row(value: unknown): Row { if (!value || typeof value !== 'object' || Array.isArray(value)) throw bad(); return value as Row; }
function words(value: unknown, most = 600): string { if (typeof value !== 'string' || value.length > most) throw bad(); return value; }
const maybe = (value: unknown, most = 2000) => value === null || value === undefined ? null : words(value, most);
function one<T extends string>(value: unknown, all: readonly T[]): T { if (!all.includes(value as T)) throw bad(); return value as T; }
function list(value: unknown, most: number): unknown[] { if (!Array.isArray(value) || value.length > most) throw bad(); return value; }
function amount(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw bad();
  return value;
}
export const STYLES: readonly PictureStyle[] = ['big', 'note', 'receipt', 'stamp', 'bar'];

function part(value: unknown): PicturePart {
  const item = row(value);
  return { label: words(item.label, 120), value: words(item.value, 60), amount: amount(item.amount) };
}
function picture(value: unknown): FigurePicture {
  const item = row(value);
  return {
    style: one(item.style, STYLES), top: words(item.top, 200), big: words(item.big, 80), bottom: words(item.bottom, 200),
    parts: list(item.parts, 4).map(part),
    ...(item.tone === null || item.tone === undefined ? {} : { tone: one(item.tone, ['good', 'bad'] as const) }),
    ...(item.art === null || item.art === undefined ? {} : { art: one(item.art, ['bills'] as const) }),
  };
}
export function readFigure(value: unknown): PostFigure {
  const item = row(value), source = row(item.source), proof = row(item.proof);
  if (typeof item.early !== 'boolean' || !words(item.key, 200)) throw bad();
  const page = source.page === null || source.page === undefined ? null : source.page;
  if (page !== null && (typeof page !== 'number' || !Number.isSafeInteger(page) || page < 1)) throw bad();
  return {
    key: words(item.key, 200), group: one(item.group, ['counties', 'audits', 'debt', 'budget'] as const),
    sentence: words(item.sentence), words: words(item.words, 5000), hashtags: list(item.hashtags, 20).map(tag => words(tag, 80)),
    page_url: words(item.page_url, 2000), picture: picture(item.picture),
    source: { label: words(source.label, 300), page, url: words(source.url, 4000) },
    proof: { shown: words(proof.shown, 200), printed: words(proof.printed, 400), unit: maybe(proof.unit), table: maybe(proof.table), row: maybe(proof.row), quote: maybe(proof.quote, 5000) },
    early: item.early,
  };
}
export function readFigures(value: unknown): PostFigures {
  const page = row(value);
  if (typeof page.page !== 'number' || typeof page.pages !== 'number') throw bad();
  return { figures: list(page.figures, 100).map(readFigure), hasMore: page.page < page.pages };
}
