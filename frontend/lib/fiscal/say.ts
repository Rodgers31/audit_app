/** Amounts, months and "how many times" written the way the Budget and Debt pages say them. */
import type { Lang } from '@/lib/i18n/messages';

const isSwahili = (lang: Lang) => lang === 'sw';
export const locale = (lang: Lang) => (isSwahili(lang) ? 'sw-KE' : 'en-KE');

/** "KES 4.79 trillion", "KES 172 billion", "KES 2.2 billion". Null stays null. */
export function amountInWords(kes: number | null | undefined, lang: Lang, digits?: number): string | null {
  if (typeof kes !== 'number' || !Number.isFinite(kes)) return null;
  const size = Math.abs(kes);
  const [unit, en, sw, normal] = size >= 999.5e9 ? [1e12, 'trillion', 'trilioni', 2] as const
    : size >= 999.5e6 ? [1e9, 'billion', 'bilioni', 0] as const : [1e6, 'million', 'milioni', 0] as const;
  const number = (size / unit).toFixed(digits ?? normal);
  return isSwahili(lang) ? `KES ${sw} ${number}` : `KES ${number} ${en}`;
}

/** "2.86T", "644B". `digits` is for billions; trillions always have two. */
export function roundAmount(kes: number | null | undefined, digits = 0): string | null {
  if (typeof kes !== 'number' || !Number.isFinite(kes)) return null;
  if (Math.abs(kes) >= 999.95e9) return `${(kes / 1e12).toFixed(2)}T`;
  return `${(kes / 1e9).toFixed(digits)}B`;
}

/** "KES 83,000": one person's share, to the nearest thousand. */
export const shareAmount = (kes: number) => `KES ${(Math.round(kes / 1000) * 1000).toLocaleString('en-KE')}`;

const NUMBERS = {
  en: ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'],
  sw: ['sifuri', 'moja', 'mbili', 'tatu', 'nne', 'tano', 'sita', 'saba', 'nane', 'tisa', 'kumi', 'kumi na moja', 'kumi na mbili'],
} as const;
export const inWords = (n: number, lang: Lang) => NUMBERS[isSwahili(lang) ? 'sw' : 'en'][n] ?? String(n);

/** 6.9 is almost 7. 5.6 is more than 5. 5.0 is 5. */
export function nearly(value: number): { side: 'almost' | 'more' | 'exact'; whole: number } {
  const tenths = Math.round(value * 10) / 10;
  const whole = Math.floor(tenths);
  const rest = Math.round((tenths - whole) * 10);
  if (rest === 0) return { side: 'exact', whole };
  return rest >= 7 ? { side: 'almost', whole: whole + 1 } : { side: 'more', whole };
}

/** "almost seven times", "more than five times". */
export function timesInWords(value: number, lang: Lang) {
  const { side, whole } = nearly(value);
  const number = inWords(whole, lang);
  if (isSwahili(lang)) return `${{ almost: 'karibu ', more: 'zaidi ya ', exact: '' }[side]}mara ${number}`;
  return `${{ almost: 'almost ', more: 'more than ', exact: '' }[side]}${number} times`;
}

const MONTHS = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  sw: ['Januari', 'Februari', 'Machi', 'Aprili', 'Mei', 'Juni', 'Julai', 'Agosti', 'Septemba', 'Oktoba', 'Novemba', 'Desemba'],
} as const;

/** "2026-11" or "2026-11-30" is "November 2026". `short` keeps names of four letters or fewer whole: "Nov 2026", "June 2026". */
export function monthYear(date: string, lang: Lang, short = false) {
  return `${monthName(date, lang, short)} ${date.slice(0, 4)}`.trim();
}
export function monthName(date: string, lang: Lang, short = false) {
  const name = MONTHS[isSwahili(lang) ? 'sw' : 'en'][Number(date.split('-')[1]) - 1] ?? '';
  return short && name.length > 4 ? name.slice(0, 3) : name;
}

/** "2026-09-30" is "30 September 2026". A month alone has no day. */
export function fullDate(date: string, lang: Lang, short = false) {
  const day = Number(date.split('-')[2]);
  return `${day ? `${day} ` : ''}${monthYear(date, lang, short)}`;
}
