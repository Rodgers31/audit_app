'use client';

import { useLang } from '@/lib/i18n/LangProvider';
import { homeWord, type HomeWord } from '@/lib/i18n/messages/home';

export function useHomeWords() {
  const { lang } = useLang();
  return { lang, say: (word: HomeWord, values?: Record<string, string | number>) => homeWord(lang, word, values) };
}
