import type { Lang } from './messages';

/** A page's own words. Each page imports its own list, so no other page carries them. */
export type PageWords = Record<string, Record<Lang, string>>;
export type WordValues = Record<string, string | number>;

/** `plain` is the English. The Kiswahili is a draft until a fluent reader has checked it. */
export const same = (en: string, sw: string): Record<Lang, string> => ({ en, sw, plain: en });

export function fillWord(words: Record<Lang, string>, lang: Lang, values: WordValues = {}) {
  return words[lang].replace(/\{(\w+)\}/g, (token, name: string) => String(values[name] ?? token));
}
