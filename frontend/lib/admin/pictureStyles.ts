import { pictureSizes } from './pictureFit';
import type { FigurePicture, PictureStyle, PostFigure } from '@/components/admin/kit/types';

export const PICTURE_STYLES: { style: PictureStyle; name: string; note: string }[] = [
  { style: 'big', name: 'Big number', note: 'One figure, as large as it goes' },
  { style: 'note', name: 'Torn note', note: 'Shares out of 100 shillings' },
  { style: 'receipt', name: 'Receipt', note: 'A short list of amounts' },
  { style: 'stamp', name: 'Stamp', note: 'A verdict' },
  { style: 'bar', name: 'Bar', note: 'One part of a whole' },
];

const withoutStop = (words: string) => words.trim().replace(/\.$/, '');

/**
 * The same figure drawn another way, or null when the figure doesn't hold what
 * that style needs. Nothing is worked out here: a part without a size can't be
 * a share, and a stamp is a verdict, so only a figure that came with one has it.
 */
function drawnAs(figure: Pick<PostFigure, 'picture' | 'sentence' | 'proof'>, style: PictureStyle): FigurePicture | null {
  const { picture, sentence, proof } = figure;
  if (picture.style === style) return picture;
  const { parts, tone } = picture;
  const sized = parts.length === 2 && parts.every(part => typeof part.amount === 'number' && Number.isFinite(part.amount) && part.amount >= 0)
    && parts.some(part => part.amount! > 0);
  const base = { parts, ...(tone ? { tone } : {}) };
  if (style === 'note') return sized ? { ...base, style, top: withoutStop(sentence), big: '', bottom: '' } : null;
  if (style === 'receipt') return parts.length > 1 && parts.length <= 4 ? { ...base, style, top: withoutStop(sentence), big: '', bottom: '' } : null;
  if (style === 'stamp' || (style === 'bar' && !sized)) return null;
  // The number as the sentence says it, with the words either side of it.
  const at = proof.shown ? sentence.indexOf(proof.shown) : -1;
  if (at < 0) return null;
  const top = sentence.slice(0, at).trim(), bottom = withoutStop(sentence.slice(at + proof.shown.length));
  if (!top && !bottom) return null;
  return { ...base, style, top, big: proof.shown, bottom, parts: style === 'bar' ? parts : [] };
}

/** The same, and null too when the words are too long for that style. A figure's own style is always there. */
export function pictureInStyle(figure: Pick<PostFigure, 'picture' | 'sentence' | 'proof'>, style: PictureStyle): FigurePicture | null {
  const picture = drawnAs(figure, style);
  return picture && (style === figure.picture.style || pictureSizes(picture).fits) ? picture : null;
}

/** The styles a figure can be drawn in, its own first. */
export const stylesFor = (figure: Pick<PostFigure, 'picture' | 'sentence' | 'proof'>): PictureStyle[] => {
  const all = PICTURE_STYLES.map(({ style }) => style).filter(style => pictureInStyle(figure, style));
  return [figure.picture.style, ...all.filter(style => style !== figure.picture.style)];
};

/** The figure as it looks in a chosen style. Its own style when it can't be drawn in that one. */
export const inStyle = (figure: PostFigure, style?: PictureStyle | null): PostFigure => {
  const picture = style ? pictureInStyle(figure, style) : null;
  return picture ? { ...figure, picture } : figure;
};
