'use client';

import { Button, Choices, LinkButton, TextLink } from '@/components/kit';
import LawSource from '@/components/learn/LawSource';
import { CHAPTER_NAMES } from '@/data/constitution/plainTitles';
import type { ConstitutionArticle } from '@/data/constitution/types';
import { useLang } from '@/lib/i18n/LangProvider';
import { learnHome, type LearnHomeWord } from '@/lib/i18n/messages/learnHome';
import { useEffect, useRef, useState, type Ref } from 'react';
import ArticleShare from './ArticleShare';
import { clauseLines, findClauseLine } from './clauses';
import { highlightSearch, renderProse, type ReferenceTarget } from './prose';
import { uraiaArticleUrl } from './uraiaArticleUrl';
import styles from './book.module.css';

export type ReadingMode = 'official' | 'plain';
export interface ArticleName { number: number; title: string }

/** Where an article shows up on the rest of the site. */
const SEEN_AT: Record<number, { href: string; label: LearnHomeWord }> = {
  201: { href: '/budget', label: 'linkBudget' },
  202: { href: '/counties', label: 'linkCounty' },
  203: { href: '/counties', label: 'linkCounty' },
  206: { href: '/budget', label: 'linkMoney' },
  209: { href: '/budget', label: 'linkTaxes' },
  211: { href: '/debt', label: 'linkDebt' },
  212: { href: '/debt', label: 'linkDebt' },
  213: { href: '/debt', label: 'linkDebt' },
  214: { href: '/debt', label: 'linkDebt' },
  218: { href: '/counties', label: 'linkCounty' },
  220: { href: '/budget', label: 'linkBudget' },
  221: { href: '/budget', label: 'linkBudget' },
  226: { href: '/audits', label: 'seeAudits' },
  227: { href: '/accountability/unaccounted-funds', label: 'linkUnaccounted' },
  228: { href: '/budget', label: 'linkSpent' },
  229: { href: '/audits', label: 'seeAudits' },
};

/** One article: the official text first, plain words one tap away. */
export default function ArticlePage({
  article, chapter, titleRef, mode, onMode, size, onSize, saved, onSave, before, after, onOpen, onMention, clauses, words,
}: {
  article: ConstitutionArticle;
  chapter: number;
  titleRef: Ref<HTMLHeadingElement>;
  mode: ReadingMode;
  onMode: (mode: ReadingMode) => void;
  /** 0, 1 or 2 */
  size: number;
  onSize: () => void;
  saved: boolean;
  /** False when the browser refused */
  onSave: () => boolean;
  before: ArticleName | null;
  after: ArticleName | null;
  onOpen: (article: number) => void;
  onMention: (target: ReferenceTarget) => void;
  /** The clause a mention named, marked in the text */
  clauses: readonly string[];
  /** The words the reader searched for, marked in the text */
  words: string;
}) {
  const { lang } = useLang();
  const marked = useRef<HTMLSpanElement>(null);
  const [refused, setRefused] = useState(false);
  const { number, title } = article;
  const seen = new Set<string>();
  const prose = (text: string) => renderProse(text, { query: words, queryTerms: words.split(/\s+/), onRefClick: onMention, glossarySeen: seen });
  const named = findClauseLine(article.paragraphs, clauses);
  const kiswahili = uraiaArticleUrl(number);
  const seenAt = SEEN_AT[number];

  useEffect(() => {
    const box = marked.current?.getBoundingClientRect();
    if (box && (box.top < 90 || box.bottom > window.innerHeight - 40)) marked.current!.scrollIntoView({ block: 'center' });
  }, [number, clauses]);

  return (
    <article className={styles.article} data-size={size}>
      <div className={styles.articleHead}>
        <div>
          <p>{learnHome(lang, 'chapterName', { chapter, title: CHAPTER_NAMES[chapter]![lang] })}</p>
          <h2 ref={titleRef} tabIndex={-1} lang='en'>{number}. {highlightSearch(title, words, words.split(/\s+/))}</h2>
        </div>
        <div className={styles.tools}>
          <Button aria-pressed={saved} onClick={() => setRefused(!onSave())}>{learnHome(lang, saved ? 'saved' : 'save')}</Button>
          <ArticleShare key={number} articleNumber={number} articleTitle={title} />
          <Button onClick={onSize}>
            {learnHome(lang, 'textSize')}<span className='sr-only' role='status'> {learnHome(lang, 'textSizeNow', { step: size + 1 })}</span>
          </Button>
        </div>
        {refused && <p role='alert'>{learnHome(lang, 'saveFailed')}</p>}
      </div>

      <div className={styles.versions}>
        <Choices label={learnHome(lang, 'textVersion')} value={mode} onChange={onMode} options={[
          { value: 'official', label: learnHome(lang, 'official') },
          { value: 'plain', label: learnHome(lang, 'plainWords') },
        ]} />
      </div>

      <div className={article.explanation ? styles.withNote : undefined}>
        <div className={styles.law} lang='en'>
          {mode === 'plain' && article.summary
            ? <p>{prose(article.summary)}</p>
            : article.paragraphs.map((paragraph, at) => (
              <p key={at}>
                {clauseLines(paragraph).map((line, index) => {
                  const here = named?.paragraph === at && named.line === index;
                  return (
                    <span key={index} data-depth={line.depth} data-named={here ? '' : undefined} ref={here ? marked : undefined}>
                      {index > 0 && ' '}{prose(line.text)}
                    </span>
                  );
                })}
              </p>
            ))}
        </div>
        {article.explanation && (
          <aside className={styles.note} aria-label={learnHome(lang, 'whyItMatters')}>
            <h3>{learnHome(lang, 'whyItMatters')}</h3>
            <p lang='en'>{prose(article.explanation)}</p>
          </aside>
        )}
      </div>

      <div className={styles.sources}>
        {article.summarySourcePage && <LawSource page={article.summarySourcePage} article={number} here />}
        {kiswahili && <TextLink href={kiswahili}>{learnHome(lang, 'kiswahili')}</TextLink>}
        {seenAt && <TextLink href={seenAt.href}>{learnHome(lang, seenAt.label)}</TextLink>}
      </div>

      <div className={styles.turn}>
        {before && <LinkButton onClick={() => onOpen(before.number)}>{learnHome(lang, 'backArticle', { ...before })}</LinkButton>}
        {after && <LinkButton onClick={() => onOpen(after.number)}>{learnHome(lang, 'nextArticle', { ...after })}</LinkButton>}
      </div>
    </article>
  );
}
