'use client';

import { Fragment } from 'react';
import { useKitWords } from '@/components/kit/useKitWords';
import { groupSources, type ReportSource, type SourceGroup } from '@/lib/fiscal/sources';
import { fullDate } from '@/lib/fiscal/say';
import { useLang } from '@/lib/i18n/LangProvider';
import { serverName } from '@/lib/i18n/messages/budgetPage';
import { usePageWords } from '@/lib/i18n/pageWords';
import { same } from '@/lib/i18n/words';
import styles from './money.module.css';

const WORDS = {
  and: same(' and ', ' na '),
  lastRead: same('We last read it on {date}.', 'Tulilisoma mara ya mwisho {date}.'),
  page: same('page {page}', 'ukurasa wa {page}'),
};

function Line({ name, pages, detail, href }: SourceGroup) {
  const kit = useKitWords();
  const word = usePageWords(WORDS);
  const newTab = <span className='sr-only'>, {kit('newTab')}</span>;
  const link = (to: string, text: string, label?: string) => (
    <a href={to} target='_blank' rel='noopener noreferrer' aria-label={label && `${label}, ${kit('newTab')}`}>{text}{!label && newTab}</a>
  );
  // The report's name goes with the first page, and the date or year with the last, so every word is part of a link.
  const [first, ...rest] = pages;
  return (
    <span className={styles.source}><span>
      {first
        ? link(first.href, [name, kit('pageShort', { page: first.page }), !rest.length && detail].filter(Boolean).join(', '))
        : link(href, [name, detail].filter(Boolean).join(', '))}
      {rest.map((page, i) => (
        <Fragment key={page.page}>
          {i === rest.length - 1 ? word('and') : ', '}
          {link(page.href, String(page.page), `${name}, ${word('page', { page: page.page })}`)}
        </Fragment>
      ))}
      {rest.length > 0 && detail && `, ${detail}`}
    </span></span>
  );
}

/**
 * Where figures come from. One line for each report, and each page number opens
 * that page. When a publisher turned us away, it says so and when we last read it.
 */
export function SourcePages({ sources, detail }: { sources: readonly (ReportSource | null | undefined)[]; detail?: string }) {
  const { lang } = useLang();
  const word = usePageWords(WORDS);
  const kept = sources.find(source => source?.kept_because);
  return (
    <div className={styles.sources}>
      {groupSources(sources, lang, detail).map(group => <Line key={group.href} {...group} />)}
      {kept?.kept_because && <span className={styles.small}>{serverName(kept.kept_because, lang)}{kept.last_read_on && ` ${word('lastRead', { date: fullDate(kept.last_read_on, lang) })}`}</span>}
    </div>
  );
}
