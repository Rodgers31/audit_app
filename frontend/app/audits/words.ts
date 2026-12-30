'use client';

import { useLang } from '@/lib/i18n/LangProvider';
import type { Translation } from '@/lib/i18n/messages';
import { AUDITS_FACTS_SW } from '@/lib/i18n/messages/audits';

export type Values = Record<string, string | number>;

const fill = (text: string, values: Values = {}) => text.replace(/\{(\w+)\}/g, (token, name: string) => String(values[name] ?? token));

/** The words of one page, in the reader's language. */
export function useWords<T extends Record<string, Translation>>(words: T) {
  const { lang } = useLang();
  return (key: keyof T, values?: Values) => fill(words[key][lang], values);
}

/** The auditor's year, `2024/25`, ends on 30 June 2025. */
export const yearEnds = (year: string) => Number(year.slice(0, 4)) + 1;

/** A fact picked by hand, in Kiswahili when we have it. The rest stay in English. */
export function useSay() {
  const { lang } = useLang();
  return (english: string) => (lang === 'sw' ? AUDITS_FACTS_SW[english] ?? english : english);
}
