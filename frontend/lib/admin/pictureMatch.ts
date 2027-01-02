import type { PictureStyle, PostFigure } from '@/components/admin/kit/types';
import type { MediaAsset } from '@/lib/api/socialMedia';
import { inStyle } from './pictureStyles';

/*
 * Does a saved picture still say what the post says? A number drawn into a
 * picture can't be taken back once it is posted, so the server asks the same
 * question before anything goes out: `_out_of_date` in backend/social/validation.py.
 */
const SCALE: Record<string, string> = { trillion: 't', tn: 't', t: 't', billion: 'b', bn: 'b', b: 'b', million: 'm', mn: 'm', m: 'm', thousand: 'k', k: 'k' };
const AMOUNT = new RegExp(`(\\d(?:[\\d,.]*\\d)?)(?:\\s?(${Object.keys(SCALE).join('|')})\\b)?`, 'gi');
/** They say nothing about which place or office it is. */
const NOT_A_NAME = new Set(['KES', 'Kenya', 'County', 'City', 'Only', 'Largest', 'The']);

const amounts = (words: string) => new Set(Array.from(words.matchAll(AMOUNT), ([, number, scale]) => number.replaceAll(',', '') + (SCALE[scale?.toLowerCase() ?? ''] ?? '')));

/** Do the words still say every amount in a figure's sentence, and the place or office it is about? */
export function stillShows(words: string, sentence: string): boolean {
  const said = amounts(words), names = (sentence.match(/\b[A-Z]\w+/g) ?? []).filter(name => !NOT_A_NAME.has(name));
  return Array.from(amounts(sentence)).every(amount => said.has(amount)) && (!names.length || names.some(name => new RegExp(`\\b${name}\\b`, 'i').test(words)));
}

/** A short mark of everything drawn into a picture, so two that differ in one number never share a name. */
function mark(text: string) {
  let sum = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) sum = Math.imul(sum ^ text.charCodeAt(i), 0x01000193);
  return (sum >>> 0).toString(16).padStart(8, '0');
}
/** The file name of a figure's picture. It is another one as soon as anything printed on it is. */
export function pictureName(figure: PostFigure, style: PictureStyle | null = null): string {
  const { picture, sentence, source, early, key } = inStyle(figure, style);
  const drawn = [sentence, source.label, source.page, early, picture.style, picture.top, picture.big, picture.bottom, picture.tone ?? null, picture.art ?? null, picture.parts.map(part => [part.label, part.value, part.amount ?? null])];
  const name = key.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 90);
  return `auditgava-${name || 'figure'}-${mark(JSON.stringify(drawn))}-${picture.style}.jpg`;
}

/** What a saved picture shows, when it was made from a figure. Nothing when it is the owner's own. */
export function shownBy(asset: Pick<MediaAsset, 'filename' | 'default_alt_text'> | undefined): { style: PictureStyle; sentence: string } | null {
  const style = asset?.filename.match(/^auditgava-.+-(big|note|receipt|stamp|bar)\.jpg$/)?.[1];
  const sentence = asset?.default_alt_text?.match(/^([\s\S]*)\. (?!\d)[^.]+(?:, p\. \d+)?(?:, early figure)?\.$/)?.[1];
  return style && sentence ? { style: style as PictureStyle, sentence } : null;
}
