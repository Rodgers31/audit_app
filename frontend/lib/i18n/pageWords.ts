'use client';

import { useCallback } from 'react';
import { useLang } from './LangProvider';
import { fillWord, type PageWords, type WordValues } from './words';

export function usePageWords<W extends PageWords>(words: W) {
  const { lang } = useLang();
  return useCallback((key: keyof W, values?: WordValues) => fillWord(words[key], lang, values), [words, lang]);
}
