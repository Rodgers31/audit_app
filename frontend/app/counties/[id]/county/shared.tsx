'use client';

import type { UseQueryResult } from '@tanstack/react-query';
import { DidNotLoad, Loading, SourceLine, type GradeLetter } from '@/components/kit';
import type { ComponentProps, ReactNode } from 'react';
import type { AuditVerdict, CountyVerdicts } from '@/lib/api/auditRecords';
import type { BudgetSource, CountyBudget } from '@/lib/api/budgetRecords';
import { longDate } from '@/lib/counties/figures';
import { useSay, type Say } from '@/lib/counties/words';
import { COUNTY_PAGE_WORDS } from '@/lib/i18n/messages/countyPage';
import { useLang } from '@/lib/i18n/LangProvider';
import styles from './County.module.css';

export type CountyWord = keyof typeof COUNTY_PAGE_WORDS;
export const useCountySay = () => useSay(COUNTY_PAGE_WORDS);
export type CountySay = Say<typeof COUNTY_PAGE_WORDS>;

export interface TabProps { id: string; name: string }
export const LETTER_WORDS = { A: 'strong', B: 'good', C: 'fair', D: 'needsWork', F: 'poor' } as const satisfies
  Record<ComponentProps<typeof GradeLetter>['letter'], CountyWord>;

/** What stands in a box while its figures are on the way, or when they did not come. Null once they are here. */
export function waiting(answers: readonly UseQueryResult<unknown>[], title: string, loading: string) {
  if (answers.every(answer => answer.data !== undefined)) return null;
  const failed = answers.filter(answer => answer.isError && answer.data === undefined);
  return failed.length
    ? <DidNotLoad title={title} retrying={failed.some(answer => answer.isFetching)} onRetry={() => failed.forEach(answer => void answer.refetch())} />
    : <Loading title={title} label={loading} height={180} width={1200} />;
}

/** What a box's foot line ends with, on the right where there is room. */
export const End = ({ children }: { children: ReactNode }) => <span className={styles.end}>{children}</span>;

/** The Controller of Budget's page a figure is printed on. Give the pages when a box uses more than one. */
export function CobLine({ source, pages, dated = false, table = false }: { source: BudgetSource; pages?: string; dated?: boolean; table?: boolean }) {
  const say = useCountySay();
  const { lang } = useLang();
  const number = /[\d.]+$/.exec(source.table ?? '')?.[0];
  return <SourceLine publisher={say('cob')} page={pages ?? source.page} href={source.link}
    detail={[dated && longDate(source.as_of, lang), table && number && say('table', { table: number })].filter(Boolean).join(', ') || undefined} />;
}

export interface Judged { year: string; is: AuditVerdict; same: number; clean: string[]; report: CountyVerdicts['places'][number]['verdicts'][number]['report']; pages: [number, number] | null }

/** This county's newest verdict, how many got the same one, and who got a clean one. */
export function judged(verdicts: CountyVerdicts | undefined, id: string, auditYear: string): Judged | null {
  const newest = verdicts?.places.flatMap(place => place.verdicts.filter(item => item.year === auditYear).map(item => ({ ...item, key: place.key, name: place.name }))) ?? [];
  const own = newest.find(item => item.key === id);
  if (!own?.verdict) return null;
  const pages = newest.flatMap(item => item.report.page ?? []);
  return {
    year: auditYear, is: own.verdict, report: own.report, same: newest.filter(item => item.verdict === own.verdict).length,
    clean: newest.filter(item => item.verdict === 'clean').map(item => item.name),
    pages: pages.length ? [Math.min(...pages), Math.max(...pages)] : null,
  };
}

/** What a reader should know about a figure, in the words kept with the report. */
export const FigureNotes = ({ money, about }: { money: CountyBudget; about: readonly string[] }) => (
  <>{money.notes.filter(note => about.includes(note.about)).map(note => <p key={note.text} className={styles.small}>{note.text}</p>)}</>
);

/** Every county's money comes from the same three blocks, so a box asks for its part of the answer. */
export type Money = CountyBudget;
