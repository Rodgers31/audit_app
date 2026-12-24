'use client';

import { useLang } from '@/lib/i18n/LangProvider';
import { kitWord, type KitWord } from './words';

export function useKitWords() {
  const { lang } = useLang();
  return (word: KitWord, values?: Record<string, string | number>) => kitWord(lang, word, values);
}
