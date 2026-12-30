'use client';

import { useCallback } from 'react';
import { useLang } from '@/lib/i18n/LangProvider';
import type { Lang } from '@/lib/i18n/messages';

export type PageWords = Record<string, Record<Lang, string>>;
export type Values = Record<string, string | number>;
export type Say<W extends PageWords = PageWords> = (word: keyof W, values?: Values) => string;

export function fill(text: string, values: Values = {}) {
  return text.replace(/\{(\w+)\}/g, (token, name: string) => String(values[name] ?? token));
}

/** The county pages' words, in the reader's language. */
export function useSay<W extends PageWords>(words: W): Say<W> {
  const { lang } = useLang();
  return useCallback((word, values) => fill(words[word][lang], values), [words, lang]);
}
