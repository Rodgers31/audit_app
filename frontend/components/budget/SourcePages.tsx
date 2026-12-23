'use client';

import { Fragment } from 'react';
import { useKitWords } from '@/components/kit/useKitWords';
import { groupSources, type ReportSource, type SourceGroup } from '@/lib/fiscal/sources';
import { fullDate } from '@/lib/fiscal/say';
import { useLang } from '@/lib/i18n/LangProvider';
import { usePageWords } from '@/lib/i18n/pageWords';
import { same } from '@/lib/i18n/words';
import styles from './money.module.css';

const WORDS = {
  and: same(' and ', ' na '),
  lastRead: same('Last checked on {date}.', 'Ilikaguliwa mara ya mwisho {date}.'),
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
 * that page. When a publisher turned us away, it says when we last checked.
 */
export function SourcePages({ sources, detail }: { sources: readonly (ReportSource | null | undefined)[]; detail?: string }) {
  const { lang } = useLang();
  const word = usePageWords(WORDS);
  const kept = sources.find(source => source?.kept_because && source.last_read_on);
  return (
    <div className={styles.sources}>
      {groupSources(sources, lang, detail).map(group => <Line key={group.href} {...group} />)}
      {kept?.last_read_on && <span className={styles.small}>{word('lastRead', { date: fullDate(kept.last_read_on, lang) })}</span>}
    </div>
  );
}

/** Many editions of one publisher's report, on one line that names the publisher once: "Central Bank of Kenya: December 2014, p. 62; June 2026, p. 56". */
export function SourceEditions({ sources }: { sources: readonly (ReportSource | null | undefined)[] }) {
  const { lang } = useLang();
  const kit = useKitWords();
  const when = (name: string) => Date.parse(`1 ${name.split(', ')[1]}`);
  const groups = groupSources(sources, lang).sort((a, b) => when(a.name) - when(b.name));
  const publisher = groups[0]?.name.split(', ')[0];
  // Anything but editions of one publisher keeps a line for each report.
  if (groups.length < 2 || groups.some(({ name, pages }) => name.split(', ')[0] !== publisher || pages.length !== 1 || Number.isNaN(when(name)))) return <SourcePages sources={sources} />;
  return (
    <div className={styles.sources}>
      <span className={styles.source}><span>
        {publisher}:{' '}
        {groups.map(({ name, pages: [{ page, href }] }, i) => {
          const text = `${name.split(', ')[1]}, ${kit('pageShort', { page })}`;
          return <Fragment key={href}>{i > 0 && '; '}<a style={{ whiteSpace: 'nowrap' }} href={href} target='_blank' rel='noopener noreferrer' aria-label={`${publisher}, ${text}, ${kit('newTab')}`}>{text}</a></Fragment>;
        })}
      </span></span>
    </div>
  );
}
