'use client';

import { useLang } from '@/lib/i18n/LangProvider';
import { learnHome } from '@/lib/i18n/messages/learnHome';
import Link from 'next/link';
import styles from './learn.module.css';

const OFFICIAL_PDF = 'https://parliament.go.ke/sites/default/files/2025-04/The_Constitution_of_Kenya_2010.pdf';

export const constitutionPage = (page: number) => `${OFFICIAL_PDF}#page=${page}`;
export const articleHref = (article: number) => `/learn?article=${article}#constitution-book`;

/** "Constitution, p. 135, Article 229": the first opens Parliament's PDF at the page, the second opens the article in our reader. */
export default function LawSource({ page, to, article, clause = '', schedule, here = false }: {
  page: number;
  /** The last page, when the words run over two */
  to?: number;
  article?: number;
  /** "(2)", shown after the article's number */
  clause?: string;
  /** "Fourth Schedule, Part 2, 2(a)". Parts that are only in the PDF. */
  schedule?: string;
  /** The reader is already on this article */
  here?: boolean;
}) {
  const { lang } = useLang();
  const and = lang === 'sw' ? 'na' : 'and';
  const name = article && learnHome(lang, 'article', { number: article }) + clause;
  return (
    <span className={styles.source}>
      <span>
        <a href={constitutionPage(page)} target='_blank' rel='noopener noreferrer'>
          <b>{learnHome(lang, 'constitution')}</b><span className='sr-only'>, {lang === 'sw' ? 'inafunguka kwenye kichupo kipya' : 'opens in a new tab'}</span>
        </a>
        , {lang === 'sw' ? 'uk.' : 'p.'} {to ? `${page} ${and} ${to}` : page}
        {name && <>, {here ? name : <Link href={articleHref(article)} prefetch={false}>{name}</Link>}</>}
        {schedule && `, ${schedule}`}
      </span>
    </span>
  );
}
