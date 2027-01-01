import type { FigurePicture } from '@/components/admin/kit/types';

/**
 * How big the words on a post's picture are, for the page and for the saved
 * file alike. Sizes are in the picture's own units, 360 across. The drawn size
 * is kept whenever the words fit. They only shrink when a long name or a long
 * amount would run off the edge or into something else, and never under the
 * smallest sizes below. Nothing is measured in the browser, so the page and the
 * file always agree and nothing jumps as it loads.
 */
const WIDE = 316, START = 27, FOOT = 306;
/** The smallest sizes: words next to their drawn size, the least px on a small picture, and amounts. */
const LEAST = { scale: 0.5, small: 0.6, big: 22, stamp: 16, note: 15, source: 8 };

type Letters = readonly (readonly [number, string])[];
/** How wide each letter is next to its height, from the fonts' own files (app/fonts/picture), rounded up. */
const widths = (letters: Letters) => {
  const each = new Map(letters.flatMap(([width, all]) => Array.from(all, letter => [letter, width] as const)));
  const other = Math.max(...Array.from(each.values()));
  return (words: string) => Array.from(words).reduce((total, letter) => total + (each.get(letter) ?? other), 0);
};
const display = widths([
  [0.2, " '|’‘\u00a0"], [0.22, ',`ijl'], [0.24, '.;I·'], [0.28, '!:'], [0.3, '1ft'], [0.32, '()'], [0.34, '-r'], [0.36, '"[]{}“”'], [0.38, '*z–'], [0.42, '/7Z\\s'],
  [0.44, '+235689<=>?EFL^_cevxyé'], [0.46, '$0JSabdghknopqu'], [0.48, 'BCDGHOPQRTUXY'], [0.5, '4AKV~'], [0.52, 'N'], [0.56, 'M'], [0.6, '—'], [0.62, '#&w'], [0.68, 'm'], [0.7, 'W'], [0.72, '…'], [0.78, '@%'],
]);
const sans = widths([
  [0.24, '`.:;’‘·'], [0.26, " !',i\u00a0"], [0.3, 'j|I'], [0.32, '()[]l'], [0.38, '{}/\\-'], [0.42, '*Jfrt1“”'], [0.5, '"^z'], [0.54, '_sv?y'], [0.56, '+<=>ac–'], [0.6, 'Lehknox~é2FTbdpqu'],
  [0.64, '#07Y3469EPZg'], [0.68, '$58BRSV'], [0.72, 'CDKX&AU'], [0.76, 'GONQ'], [0.78, 'Hw…'], [0.84, '@'], [0.92, 'mM%'], [1.12, 'W—'],
]);
const mono = (words: string) => Array.from(words).length * 0.6;

/** An amount and its "billion" stay on one line. */
export const keepAmounts = (words: string) => words.replace(/KES [\d.,]+(?: (?:thousand|million|billion|trillion))?/g, amount => amount.replaceAll(' ', '\u00a0'));

/** How many lines words take at a size, breaking only between words. A word wider than its space can't be set at all. */
function lines(words: string, size: number, width = WIDE, each = display): number {
  let count = 0, used = Infinity;
  for (const word of keepAmounts(words).split(/[ \n\t]+/).filter(Boolean)) {
    const next = each(word) * size;
    if (next > width) return Infinity;
    if (used + each(' ') * size + next > width) { count += 1; used = next; } else used += each(' ') * size + next;
  }
  return count;
}
/** The largest size, up to the drawn one, at which words stay on one line. */
const oneLine = (words: string, drawn: number, width: number, each = display) => Math.min(drawn, width / Math.max(0.1, each(words)));
/** The size the drawings were made with: a letter is a fixed part of its height. */
const drawn = (words: string, most: number, width: number, each: number) => Math.min(most, width / (each * Math.max(1, words.length)));

/** Every part's size, or nothing when one of them has none: a share can't be drawn from half the parts. */
export function amounts(picture: FigurePicture): number[] | null {
  const all = picture.parts.map(part => part.amount);
  return all.length > 1 && all.every((amount): amount is number => typeof amount === 'number' && Number.isFinite(amount) && amount >= 0) ? all : null;
}
export const sum = (all: number[]) => all.reduce((a, b) => a + b, 0);
/** The first part's share of them all, from 0 to 1. */
export function firstShare(picture: FigurePicture): number | null {
  const all = amounts(picture);
  return all && sum(all) > 0 ? all[0] / sum(all) : null;
}
/** One square for each on a stamp, when they can be counted at a glance. */
export function squares(picture: FigurePicture): { all: number; first: number } | null {
  const each = amounts(picture), all = each?.every(Number.isInteger) ? sum(each) : 0;
  return each && all > 1 && all <= 64 ? { all, first: each[0] } : null;
}

export const NOTE = { wide: WIDE, tall: 110, gap: 12 };
/** Where the note is torn. A very thin piece still has room for its number. */
export const tornAt = (share: number) => Math.min(WIDE - NOTE.gap - 52, Math.max(52, (WIDE - NOTE.gap) * share));

export interface PictureSizes {
  /** All the words but the amount, next to their drawn size */
  scale: number;
  /** The least px for words on a small picture, next to the drawn 9 px */
  small: number;
  big: number; stamp: number; note: readonly [number, number];
  /** False when the words are still too long at the smallest sizes */
  fits: boolean;
}
type Words = Pick<PictureSizes, 'scale' | 'small' | 'big' | 'stamp'>;

/** Where the words end, from the top, on a picture this many px wide. */
function ends(picture: FigurePicture, { scale, small, big, stamp }: Words, px: number): number {
  const { style, top, bottom, parts } = picture, unit = px / 360, narrow = px < 200;
  // The picture's own edge is 1 px at any size, so it takes more of a small one.
  const across = WIDE - 2 / unit;
  const block = (words: string, size: number, line = 1.02, gap = 0) => {
    const real = Math.max(9 * small / unit, size * scale), count = lines(words, real, across);
    return count ? count * real * line + gap : 0;
  };
  if (style === 'note') return START + block(top, 31) + 16 + 116 + block(bottom, 21, 1.02, 12);
  if (style === 'receipt') {
    const size = narrow ? 23 * small : 14 * scale, each = narrow ? display : mono;
    const rows = parts.reduce((total, part) => total + 6 + lines(part.label, size, across - 28 - 2 / unit - 8 - each(part.value) * size, each) * size * (narrow ? 1.15 : 1.4), 0);
    return START + block(top, 27) + 16 + 24 + 2 / unit + rows + block(bottom, 20, 1.1, 12);
  }
  if (style === 'stamp') {
    const broad = display(picture.big.toUpperCase()) * stamp * 1.07 + 44, tall = stamp * 1.02 + 28;
    // Turned 7 degrees, its lower corner hangs under its own box.
    const hangs = (tall * 0.993 + broad * 0.122 - tall) / 2;
    return START + block(top, 36) + 20 + tall + Math.max(hangs, block(bottom, 20, 1.1, 12));
  }
  if (style === 'bar') return START + block(top, 25, 1.02, 4) + lines(picture.big, 42 * scale, across) * 42 * scale * 1.02 + block(bottom, 24, 1.1, 10);
  return START + block(top, 25) + 14 + big * 0.95 + block(bottom, 25);
}

/** Where the words have to stop on a picture this many px wide. */
function room(picture: FigurePicture, px: number): number {
  // Our name and the edges have a least px of their own, so on a small picture they take more of it.
  const foot = px < 200 ? FOOT - 12 : FOOT - 2, clear = px < 200 ? 8 : 2;
  if (picture.style === 'big') return picture.art === 'bills' ? 206 - clear - (px < 200 ? 5 * 360 / px : 0) : foot;
  if (picture.style === 'bar') return firstShare(picture) === null ? foot : 244 - clear - 3;
  const shown = picture.style === 'stamp' ? squares(picture) : null;
  return shown ? 360 - 56 - (Math.ceil(shown.all / 16) * 19 - 5) - clear : foot;
}

const steps = (from: number, to: number) => Array.from({ length: Math.round((from - to) * 20) + 1 }, (_, i) => Math.round((from - i * 0.05) * 100) / 100);

export function pictureSizes(picture: FigurePicture): PictureSizes {
  const { style, parts } = picture;
  const big = Math.min(drawn(picture.big, 56, WIDE, 0.36), oneLine(picture.big, 56, WIDE));
  const stamp = Math.min(drawn(picture.big, 36, 240, 0.48), 252 / Math.max(0.1, display(picture.big.toUpperCase()) * 1.07));
  const share = firstShare(picture), cut = tornAt(share ?? 0.5), rest = WIDE - NOTE.gap - cut;
  const number = (words: string, most: number, width: number) => Math.min(drawn(words, 62, width - 22, 0.44), oneLine(words, most, width - 16));
  const note = [number(parts[0]?.value ?? '', 62, cut), number(parts[1]?.value ?? '', 42, rest)] as const;
  const amountFits = style === 'big' ? big >= LEAST.big : style === 'stamp' ? stamp >= LEAST.stamp : style === 'note' ? share !== null && Math.min(...note) >= LEAST.note : true;

  const at = (scale: number, small: number): Words => ({ scale, small, big, stamp: Math.max(Math.min(stamp, LEAST.stamp), stamp * Math.max(0.7, scale)) });
  const fitsAt = (words: Words, px: number) => ends(picture, words, px) <= room(picture, px);
  for (const scale of steps(1, LEAST.scale)) {
    if (!fitsAt(at(scale, 1), 1080)) continue;
    const small = steps(1, LEAST.small).find(least => fitsAt(at(scale, least), 200) && fitsAt(at(scale, least), 130));
    if (small !== undefined) return { ...at(scale, small), note, fits: amountFits };
  }
  return { ...at(LEAST.scale, LEAST.small), note, fits: false };
}

/** The line that says where the figure came from: two lines at most, beside our name. */
export function sourceSize(words: string): number {
  let size = 11.5;
  while (size > LEAST.source && lines(words, size, 218, sans) > 2) size -= 0.5;
  return size;
}
