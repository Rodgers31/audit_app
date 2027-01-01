import type { FigurePicture } from '@/components/admin/kit/types';

/**
 * How big the words on a post's picture can be. Sizes are in the picture's own
 * units, 360 across. The drawn sizes are kept whenever the words fit, and only
 * shrink when a long name or a long amount would run off or into something else.
 */
const WIDE = 316, START = 27, FOOT = 306;
/** Letter widths of Barlow Condensed Bold next to its height, from the font itself. */
const LETTERS: [number, string][] = [
  [0.22, "'|’‘ ,l.`ij;I"], [0.3, '!1:tf()r'], [0.35, '-[]{}"“”*'], [0.42, 'z–/7Z\\sF^_y'], [0.45, '9Lc$+23568<=>?ESegovxé0Jabdhknpqu'],
  [0.49, 'CQBGOPRTXY4ADHUKV~'], [0.55, 'NM'], [0.62, '—&w#'], [0.69, 'mW'], [0.77, '@%'],
];
const WIDTH = new Map(LETTERS.flatMap(([width, all]) => Array.from(all, letter => [letter, width] as const)));
const wide = (words: string) => Array.from(words).reduce((total, letter) => total + (WIDTH.get(letter) ?? 0.5), 0);

/** How many lines words take at a size, breaking only between words. */
function lines(words: string, size: number, width = WIDE, each = wide): number {
  if (!words.trim()) return 0;
  let count = 1, used = 0;
  for (const word of words.trim().split(/\s+/)) {
    const next = each(word) * size, space = each(' ') * size;
    if (used && used + space + next > width) { count += 1; used = next; } else used += (used ? space : 0) + next;
  }
  return count;
}
const mono = (words: string) => words.length * 0.6;

export interface PictureSizes { scale: number; big: number; stamp: number }

const old = (words: string, most: number, width: number, each: number) => Math.min(most, width / (each * Math.max(1, words.length)));

/** Where the words end, from the top of the picture, at one scale. */
function ends(picture: FigurePicture, scale: number, stamp: number, big: number): number {
  const { style, top, bottom, parts } = picture;
  const block = (words: string, size: number, line = 1.02, gap = 0) => { const count = lines(words, size * scale); return count ? count * size * scale * line + gap : 0; };
  if (style === 'note') return START + block(top, 31) + 16 + 116 + block(bottom, 21, 1.02, 12);
  if (style === 'receipt') {
    const rows = parts.reduce((total, part) => total + 6 + lines(part.label, 14 * scale, WIDE - 36 - mono(part.value) * 14 * scale, mono) * 14 * scale * 1.4, 0);
    return START + block(top, 27) + 16 + 24 + rows + block(bottom, 20, 1.1, 12);
  }
  if (style === 'stamp') {
    const across = wide(picture.big.toUpperCase()) * 1.07 * stamp + 44, tall = stamp * 1.02 + 28;
    // Turned 7 degrees, its lower corner hangs under its own box.
    const hangs = (tall * 0.993 + across * 0.122 - tall) / 2;
    return START + block(top, 36) + 20 + tall + Math.max(hangs, block(bottom, 20, 1.1, 12));
  }
  if (style === 'bar') return START + block(top, 25, 1.02, 4) + block(picture.big, 42) + block(bottom, 24, 1.1, 10);
  return START + block(top, 25) + 14 + big * 0.95 + block(bottom, 25);
}

/** Where the words have to stop. */
function room(picture: FigurePicture): number {
  if (picture.style === 'big') return picture.art === 'bills' ? 200 : FOOT;
  if (picture.style === 'bar') return 236;
  if (picture.style !== 'stamp') return FOOT;
  const each = picture.parts.map(part => part.amount);
  const all = each.every((amount): amount is number => typeof amount === 'number') ? each.reduce((a, b) => a + b, 0) : 0;
  const rows = each.length > 1 && all > 1 && all <= 64 ? Math.ceil(all / 16) : 0;
  return rows ? 360 - 56 - rows * 19 - 1 : FOOT;
}

export function pictureSizes(picture: FigurePicture): PictureSizes {
  const big = Math.min(old(picture.big, 56, WIDE, 0.36), WIDE / Math.max(0.1, wide(picture.big)));
  const stamp = Math.min(old(picture.big, 36, 240, 0.48), 252 / Math.max(0.1, wide(picture.big.toUpperCase()) * 1.07));
  const stop = room(picture);
  let scale = 1;
  while (scale > 0.5 && ends(picture, scale, stamp * Math.max(0.7, scale), big) > stop) scale = Math.round((scale - 0.05) * 100) / 100;
  return { scale, big, stamp: stamp * Math.max(0.7, scale) };
}
