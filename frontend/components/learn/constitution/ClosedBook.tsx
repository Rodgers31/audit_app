'use client';

import { Button, SearchField, TextLink } from '@/components/kit';
import LawSource, { articleHref } from '@/components/learn/LawSource';
import { CONSTITUTION_META, TOTAL_ARTICLES } from '@/data/constitution';
import { CHAPTER_NAMES } from '@/data/constitution/plainTitles';
import { useLang } from '@/lib/i18n/LangProvider';
import { learnHome } from '@/lib/i18n/messages/learnHome';
import { useState } from 'react';
import ArticleRows from './ArticleRows';
import { followHere } from './followHere';
import styles from './book.module.css';

const ON_A_PHONE = 6;

export const Chevron = () => (
  <svg width='14' height='14' viewBox='0 0 14 14' fill='none' stroke='currentColor' strokeWidth='2' aria-hidden='true'><path d='M2 4.5l5 5 5-5' /></svg>
);

/** The two pages a reader sees first: the chapters, and the article this site exists for. */
export default function ClosedBook({ wide, words, onSearch, onSearchFocus, onChapter, onArticle, dropped, onDrop }: {
  wide: boolean;
  words: string;
  onSearch: (words: string) => void;
  onSearchFocus: () => void;
  onChapter: (chapter: number) => void;
  onArticle: (article: number) => void;
  /** The chapters showing their articles, on a phone */
  dropped: readonly number[];
  onDrop: (chapter: number) => void;
}) {
  const { lang } = useLang();
  const [all, setAll] = useState(dropped.some(chapter => chapter > ON_A_PHONE));
  const search = learnHome(lang, 'searchAll', { count: TOTAL_ARTICLES });
  return (
    <div className={`${styles.pages} ${styles.closed}`}>
      <div className={styles.cover}>
        <h2>{learnHome(lang, 'book')}</h2>
        <p>{learnHome(lang, 'bookLine')}</p>
        <SearchField label={search} value={words} onChange={onSearch} onFocus={onSearchFocus} autoComplete='off' />
      </div>

      <div className={styles.feature}>
        <div>
          <p className={styles.small}>{learnHome(lang, 'chapterName', { chapter: 12, title: CHAPTER_NAMES[12]![lang] })}</p>
          <h3 lang='en'>229. Auditor-General</h3>
        </div>
        <blockquote lang='en'>{learnHome(lang, 'auditorQuote')}</blockquote>
        <p>{learnHome(lang, 'auditorWords')}</p>
        <div className={styles.note}>
          <h4>{learnHome(lang, 'whyUs')}</h4>
          <p>{learnHome(lang, 'whyUsWords')}</p>
        </div>
        <LawSource page={135} to={136} article={229} />
        <div className={styles.featureLinks}>
          <Button kind='main' onClick={() => onArticle(229)}>{learnHome(lang, 'readArticle', { number: 229 })}</Button>
          <TextLink href='/audits'>{learnHome(lang, 'seeAudits')}</TextLink>
        </div>
      </div>

      <div className={styles.chapters}>
        <h3>{learnHome(lang, wide ? 'clickChapter' : 'tapChapter')}</h3>
        <ol data-all={all ? '' : undefined}>
          {CONSTITUTION_META.map(({ number, articleRange: [first, last] }) => {
            const title = CHAPTER_NAMES[number]![lang];
            const open = !wide && dropped.includes(number);
            // The spoken name is the words on screen, with "Chapter" before them and the articles after.
            const [before, after] = learnHome(lang, 'chapterButton', { chapter: number, title, first, last }).split(`${number} ${title}`);
            const inside = <>
              <span className='sr-only'>{before}</span><b>{number}</b><span>{title}</span><span className='sr-only'>{after}</span><Chevron />
            </>;
            return (
              <li key={number}>
                {wide
                  ? <a href={articleHref(first)} data-chapter={number} onClick={followHere(() => onChapter(number))}>{inside}</a>
                  : <button type='button' aria-expanded={open} data-chapter={number} onClick={() => onDrop(number)}>{inside}</button>}
                {open && <ArticleRows chapter={number} onPick={onArticle} />}
              </li>
            );
          })}
        </ol>
        {!all && <div className={styles.rest}><Button onClick={() => setAll(true)}>{learnHome(lang, 'showChapters')}</Button></div>}
      </div>
    </div>
  );
}
