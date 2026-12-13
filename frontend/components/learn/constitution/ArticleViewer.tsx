'use client';

import InfoSheet from '@/components/ui/InfoSheet';
import type { ConstitutionArticle } from '@/data/constitution/types';
import { useLang } from '@/lib/i18n/LangProvider';
import { learnCopy } from '@/lib/i18n/messages/learn';
import { ArrowLeft, ArrowRight, ChevronRight, Star } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type Ref } from 'react';

import ArticleShare from './ArticleShare';
import { uraiaArticleUrl } from './uraiaArticleUrl';
import { highlightSearch, renderProse, type ReferenceTarget } from './prose';

export type ReadingMode = 'plain' | 'official';
const TEXT_SIZES = {
  articleSizeDefault: 'text-[15px]',
  articleSizeLarge: 'text-lg',
  articleSizeLarger: 'text-xl',
} as const;
type TextSize = keyof typeof TEXT_SIZES;

interface ArticleViewerProps {
  article: ConstitutionArticle;
  saved: boolean;
  onToggleSave: () => boolean;
  titleRef: Ref<HTMLHeadingElement>;
  query?: string;
  queryTerms?: string[];
  mode: ReadingMode;
  onModeChange: (mode: ReadingMode) => void;
  prevArticle?: number;
  nextArticle?: number;
  onPrev: () => void;
  onNext: () => void;
  nextChapterNumber?: number;
  nextChapterTitle?: string;
  onGoNextChapter: () => void;
  onReferenceClick: (target: ReferenceTarget) => void;
  backTarget: { articleNumber: number } | null;
  onBack: () => void;
  highlightClause: string | null;
}

const ARTICLE_LINKS = {
  budget: { label: 'budget', href: '/budget' },
  countyMoney: { label: 'countyMoney', href: '/transparency' },
  debt: { label: 'debt', href: '/debt' },
  audits: { label: 'audits', href: '/audits' },
  countyAudits: { label: 'countyAudits', href: '/counties' },
} as const;

const LINKS_BY_ARTICLE: Record<number, readonly (keyof typeof ARTICLE_LINKS)[]> = {
  201: ['budget'],
  203: ['countyMoney'],
  214: ['debt'],
  217: ['countyMoney'],
  218: ['countyMoney'],
  219: ['countyMoney'],
  229: ['audits', 'countyAudits'],
};

const CONSTITUTION_SOURCE = 'https://new.kenyalaw.org/akn/ke/act/2010/constitution/eng%402010-09-03/source.pdf';
const KENYA_LAW_EDITION = 'https://www.ombudsman.go.ke/sites/default/files/2023-09/Constitution-of-Kenya-2010.pdf';

export default function ArticleViewer({
  article,
  saved,
  onToggleSave,
  titleRef,
  query = '',
  queryTerms,
  mode,
  onModeChange,
  prevArticle,
  nextArticle,
  onPrev,
  onNext,
  nextChapterNumber,
  nextChapterTitle,
  onGoNextChapter,
  onReferenceClick,
  backTarget,
  onBack,
  highlightClause,
}: ArticleViewerProps) {
  const { lang } = useLang();
  const modeId = useId();
  const sizeId = useId();
  const clauseRef = useRef<HTMLParagraphElement>(null);
  const [saveFailedArticle, setSaveFailedArticle] = useState<number | null>(null);
  const [textSize, setTextSize] = useState<TextSize>('articleSizeDefault');
  const proseClass = `${TEXT_SIZES[textSize]} leading-relaxed text-neutral-text`;
  const currentMode = article.summary ? mode : 'official';
  const proseOptions = { query, queryTerms, onRefClick: onReferenceClick, glossarySeen: new Set<string>() };
  const links = LINKS_BY_ARTICLE[article.number];
  const translationUrl = uraiaArticleUrl(article.number);

  useEffect(() => {
    if (highlightClause) clauseRef.current?.scrollIntoView({ block: 'nearest' });
  }, [article.number, highlightClause]);

  return (
    <article className='space-y-3 px-4 py-4 sm:px-6'>
      {backTarget && (
        <button
          type='button'
          onClick={onBack}
          className='inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-gov-sage hover:underline'>
          <ArrowLeft aria-hidden='true' size={16} />
          {learnCopy(lang, 'backTo', { number: backTarget.articleNumber })}
        </button>
      )}
      <header className='flex items-baseline gap-2'>
        <span className='shrink-0 font-mono text-[13px] font-semibold text-signal-alarm'>
          {learnCopy(lang, 'article', { number: article.number })}
        </span>
        <h4 ref={titleRef} tabIndex={-1} lang='en' className='min-w-0 scroll-mt-24 break-words font-display text-[22px] font-semibold leading-tight text-neutral-text sm:text-2xl'>
          {highlightSearch(article.title, query, queryTerms)}
        </h4>
      </header>

      <fieldset className='grid min-w-0 grid-cols-2 overflow-hidden rounded border border-neutral-border'>
        <legend className='sr-only'>{learnCopy(lang, 'textVersion')}</legend>
        {(['plain', 'official'] as const).map((option) => (
          <label key={option} className='min-w-0 first-of-type:border-r first-of-type:border-neutral-border'>
            <input
              type='radio'
              name={modeId}
              className='peer sr-only'
              checked={currentMode === option}
              disabled={option === 'plain' && !article.summary}
              onChange={() => onModeChange(option)}
            />
            <span className='grid min-h-11 cursor-pointer place-items-center px-2 py-1 text-center text-[13px] font-semibold text-neutral-text peer-checked:bg-gov-sage peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-inset peer-focus-visible:ring-gov-gold peer-disabled:cursor-default peer-disabled:text-neutral-muted'>
              {learnCopy(lang, option === 'plain' ? 'plainEnglish' : 'officialText')}
            </span>
          </label>
        ))}
      </fieldset>

      {translationUrl && (
        <a href={translationUrl} hrefLang='sw' target='_blank' rel='noopener noreferrer'
          className='inline-flex min-h-11 items-center text-sm font-semibold text-gov-sage underline underline-offset-2'>
          {learnCopy(lang, 'uraiaTranslation', { number: article.number })}
        </a>
      )}

      {currentMode === 'plain' && article.summary ? (
        <>
          <p lang='en' className={proseClass}>{renderProse(article.summary, proseOptions)}</p>
          {article.summarySourcePage && (
            <a href={`https://parliament.go.ke/sites/default/files/2025-04/The_Constitution_of_Kenya_2010.pdf#page=${article.summarySourcePage}`}
              target='_blank' rel='noopener noreferrer'
              className='inline-flex min-h-11 items-center text-sm font-semibold text-gov-sage underline underline-offset-2'>
              {learnCopy(lang, 'summarySource', { number: article.number, page: article.summarySourcePage })}
            </a>
          )}
          {article.summaryKenyaLawSourcePage && (
            <div>
              <a href={`${KENYA_LAW_EDITION}#page=${article.summaryKenyaLawSourcePage}`}
                target='_blank' rel='noopener noreferrer'
                className='inline-flex min-h-11 items-center text-sm font-semibold text-gov-sage underline underline-offset-2'>
                {learnCopy(lang, 'summaryKenyaLawSource', { number: article.number, page: article.summaryKenyaLawSourcePage })}
              </a>
            </div>
          )}
        </>
      ) : (
        <div className={`space-y-3 ${proseClass}`}>
          {!article.summary && <p className='text-sm text-neutral-text'>{learnCopy(lang, 'plainUnavailable')}</p>}
          <p className='text-xs text-neutral-muted'>
            {learnCopy(lang, 'transcript')}{' '}
            <a
              href={CONSTITUTION_SOURCE}
              target='_blank'
              rel='noopener noreferrer'
              className='flex min-h-11 items-center font-semibold text-gov-sage underline underline-offset-2'>
              {learnCopy(lang, 'source')}
            </a>
          </p>
          {article.paragraphs.map((paragraph, index) => {
            const leading = /^\s*\((\w+)\)/.exec(paragraph)?.[1];
            const isTarget = !!highlightClause && leading === highlightClause;
            return (
              <p
                key={index}
                lang='en'
                ref={isTarget ? clauseRef : undefined}
                className={isTarget ? 'rounded border-l-4 border-gov-gold bg-surface-sunken px-3 py-2' : undefined}>
                {renderProse(paragraph, proseOptions)}
              </p>
            );
          })}
        </div>
      )}

      {links && (
        <div className='space-y-1.5'>
          <h5 className='text-sm font-semibold text-neutral-text'>{learnCopy(lang, 'where')}</h5>
          <ul className='space-y-1.5'>
            {links.map((key) => {
              const { href, label } = ARTICLE_LINKS[key];
              return (
                <li key={key}>
                  <Link href={href} className='flex min-h-11 items-center gap-1 rounded border border-neutral-border bg-surface-elevated px-3 text-[13px] font-semibold text-gov-sage hover:underline'>
                    {learnCopy(lang, label)}
                    <ChevronRight aria-hidden='true' size={16} />
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {article.explanation && (
        <details>
          <summary className='min-h-11 cursor-pointer py-3 text-sm font-semibold text-gov-sage'>
            {learnCopy(lang, 'why')}
          </summary>
          <p lang='en' className={proseClass}>
            {renderProse(article.explanation, proseOptions)}
          </p>
        </details>
      )}

      <div className='flex flex-wrap items-start gap-2'>
        <ArticleShare key={article.number} articleNumber={article.number} articleTitle={article.title} />
        <button
          type='button'
          className='audit-control min-w-[90px] grow justify-center gap-2'
          aria-pressed={saved}
          onClick={() => setSaveFailedArticle(onToggleSave() ? null : article.number)}>
          <Star aria-hidden='true' size={16} fill={saved ? 'currentColor' : 'none'} />
          {learnCopy(lang, 'saveArticle')}
        </button>
        <InfoSheet title={learnCopy(lang, 'articleTextSize')} trigger={props => (
          <button {...props} type='button' className='audit-control min-w-11 justify-center'
            aria-label={learnCopy(lang, 'articleTextSize')}>
            Aa
          </button>
        )}>
          <fieldset className='space-y-1'>
            <legend className='sr-only'>{learnCopy(lang, 'articleTextSize')}</legend>
            {(Object.keys(TEXT_SIZES) as TextSize[]).map(size => (
              <label key={size} className='flex min-h-11 cursor-pointer items-center gap-3 text-neutral-text'>
                <input type='radio' name={sizeId} checked={textSize === size} onChange={() => setTextSize(size)} />
                <span className={TEXT_SIZES[size]}>{learnCopy(lang, size)}</span>
              </label>
            ))}
          </fieldset>
        </InfoSheet>
      </div>
      <p role='status' className='text-sm text-neutral-text empty:m-0'>
        {saveFailedArticle === article.number && learnCopy(lang, 'saveArticleFailed')}
      </p>

      <footer className='flex items-center justify-between gap-3 border-t border-neutral-border pt-1 text-sm font-semibold text-gov-sage'>
        {prevArticle != null && (
          <button type='button' onClick={onPrev} className='inline-flex min-h-11 items-center gap-2 hover:underline'>
            <ArrowLeft aria-hidden='true' size={16} />
            {learnCopy(lang, 'article', { number: prevArticle })}
          </button>
        )}
        {nextArticle != null ? (
          <button type='button' onClick={onNext} className='ml-auto inline-flex min-h-11 items-center gap-2 hover:underline'>
            {learnCopy(lang, 'article', { number: nextArticle })}
            <ArrowRight aria-hidden='true' size={16} />
          </button>
        ) : nextChapterNumber != null && (
          <button type='button' onClick={onGoNextChapter} className='ml-auto inline-flex min-h-11 items-center gap-2 text-left hover:underline'>
            {learnCopy(lang, 'chapterTitle', { chapter: nextChapterNumber, title: nextChapterTitle ?? '' })}
            <ArrowRight aria-hidden='true' size={16} />
          </button>
        )}
      </footer>
    </article>
  );
}
