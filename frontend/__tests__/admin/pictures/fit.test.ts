import { FIGURES } from '@/app/admin-kit-preview/samples';
import type { FigurePicture, PostFigure } from '@/components/admin/kit/types';
import { keepAmounts, pictureSizes, sourceSize } from '@/lib/admin/pictureFit';
import { pictureInStyle, stylesFor } from '@/lib/admin/pictureStyles';
import { REGION_COUNTIES } from '@/lib/counties/regions';

const { ROUNDS, TITLES } = jest.requireActual('../../../browser-fixtures/admin-redesign/long-figures.cjs') as { ROUNDS: PostFigure[][]; TITLES: string[] };
const COUNTIES = Object.values(REGION_COUNTIES).flat();
const AMOUNTS = ['KES 1 thousand', 'KES 999.99 million', 'KES 888.88 billion', 'KES 12.84 trillion'];

test('the five drawn figures keep the sizes they were drawn with', () => {
  const sizes = Object.fromEntries(Object.entries(FIGURES).map(([style, figure]) => [style, pictureSizes(figure.picture)]));
  for (const style of Object.keys(FIGURES)) expect(sizes[style]).toMatchObject({ scale: 1, small: 1, fits: true });
  expect(sizes.big.big).toBeCloseTo(316 / (0.36 * 16), 5);
  expect(sizes.note.note).toEqual([62, 42]);
  expect(sizes.stamp.stamp).toBe(36);
  expect(sourceSize('Controller of Budget, 2025/26, p. 52, early figure')).toBe(11.5);
});

test('every county fits its bills picture, from thousands to trillions', () => {
  for (const county of COUNTIES) for (const big of AMOUNTS) {
    expect(pictureSizes({ style: 'big', top: `${county} County owes`, big, bottom: 'in unpaid bills', parts: [], art: 'bills' })).toMatchObject({ fits: true, scale: 1, small: 1 });
  }
});

test('the longest names fit every style, by getting smaller', () => {
  const sizes = ROUNDS.flat().map(figure => ({ key: figure.key, ...pictureSizes(figure.picture) }));
  expect(sizes.filter(one => !one.fits).map(one => one.key)).toEqual([]);
  expect(sizes.some(one => one.scale < 1)).toBe(true);
  expect(sizes.every(one => one.scale >= 0.5 && one.small >= 0.6)).toBe(true);
});

test('an amount never breaks between its parts', () => {
  expect(keepAmounts('spent KES 1.25 trillion of KES 5.486 trillion')).toBe('spent KES\u00a01.25\u00a0trillion of KES\u00a05.486\u00a0trillion');
});

test('a style its words don’t fit is not offered, and a figure’s own style always is', () => {
  const words = Array.from({ length: 9 }, () => TITLES[0]).join(' ');
  const figure: PostFigure = { ...FIGURES.note, sentence: `72 of every 100 shillings went to debt. ${words}` };
  expect(pictureInStyle(FIGURES.note, 'receipt')).not.toBeNull();
  expect(pictureInStyle(figure, 'receipt')).toBeNull();
  expect(stylesFor(figure)).toEqual(['note']);
  const thin: FigurePicture = { ...FIGURES.note.picture, parts: [{ label: 'Spent', value: 'KES 950 thousand', amount: 1 }, { label: 'Not spent', value: 'KES 5.486 trillion', amount: 99 }] };
  expect(pictureSizes(thin).fits).toBe(false);
});
