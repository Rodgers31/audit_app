/**
 * Learning Hub — civic learning hub for AuditGava.
 *
 * Layout (top → bottom):
 *   1. LearnHero          — headline + hero search (hybrid BM25 + semantic)
 *   2. ConstitutionBook   — interactive reader for the Constitution
 *   3. Keep learning      — three entry points into dedicated practice pages
 *   4. PopularQuestions   — expandable civic FAQ
 *   5. CTA                — jump back to the dashboard
 *
 * The hero search pipes into the ConstitutionBook: number queries (e.g.
 * "Article 229") directly open that article; keyword queries seed the
 * book's search so the user sees matches in context.
 */
'use client';

import PageShell from '@/components/layout/PageShell';
import ConstitutionBook from '@/components/learn/constitution/ConstitutionBook';
import { DEFAULT_READER_LOCATION, pushArticleLocation, readArticleLocation } from '@/components/learn/constitution/readerLocation';
import LearnHero from '@/components/learn/LearnHero';
import PopularQuestions from '@/components/learn/PopularQuestions';
import {
  CONSTITUTION_META,
  findChapterForArticle,
  TOTAL_ARTICLES,
} from '@/data/constitution';
import { useLang } from '@/lib/i18n/LangProvider';
import { learnCopy } from '@/lib/i18n/messages/learn';
import { BUDGET_GUIDE_MESSAGES } from '@/lib/i18n/messages/budgetGuide';
import { COUNTY_MONEY_GUIDE_MESSAGES } from '@/lib/i18n/messages/countyMoneyGuide';
import { BUDGET_GUIDE_PATH } from './budget-guide/budgetGuideData';
import { COUNTY_MONEY_GUIDE_PATH } from './county-money-guide/countyMoneyGuideData';
import {
  ArrowRight,
  ChevronRight,
  Gamepad2,
  Heart,
  Landmark,
  Library,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AUDITOR_GUIDE_MESSAGES } from '@/lib/i18n/messages/auditorGuide';
import { AUDITOR_GUIDE_ANCHOR, AUDITOR_GUIDE_PATH } from './auditor-general-guide/auditorGuideData';

const KEEP_LEARNING: {
  href: string;
  eyebrow: string;
  title: string;
  description: string;
  icon: React.ElementType;
}[] = [
  {
    href: '/learn/quiz',
    eyebrow: 'Practice',
    title: 'Civic quiz',
    description:
      'Short, playful questions that turn what you just read into recall you can use.',
    icon: Gamepad2,
  },
  {
    href: '/learn/government',
    eyebrow: 'Explore',
    title: 'Government explorer',
    description:
      'Walk through the three arms of government and the commissions that keep them honest.',
    icon: Landmark,
  },
  {
    href: '/learn/glossary',
    eyebrow: 'Reference',
    title: 'Plain-English glossary',
    description:
      'Plain-English explanations of common budget, audit and public finance terms.',
    icon: Library,
  },
  {
    href: '/learn/why-it-matters',
    eyebrow: 'Real life',
    title: 'Why this matters',
    description:
      'The stories behind each clause — how constitutional rights touch your day-to-day.',
    icon: Heart,
  },
];

function parseArticleNumber(q: string): number | null {
  const trimmed = q.trim();
  const m = trimmed.match(/^(?:article|art\.?)\s+(\d+)$/i);
  if (m) return parseInt(m[1]!, 10);
  if (/^\d{1,3}$/.test(trimmed)) return parseInt(trimmed, 10);
  return null;
}

export default function LearningHubPage() {
  const { lang } = useLang();
  /* ── Constitution book seeding ── */
  const [seedQuery, setSeedQuery] = useState<string>('');
  const [seedChapter, setSeedChapter] = useState(DEFAULT_READER_LOCATION.chapter);
  const [seedArticle, setSeedArticle] = useState(DEFAULT_READER_LOCATION.article);
  const [bookKey, setBookKey] = useState<number>(0);
  const bookRef = useRef<HTMLDivElement>(null);

  const scrollToBook = useCallback(() => {
    // Small delay so that:
    //   • React has committed the state update (bookKey bump, seeds)
    //   • The ConstitutionBook's own re-focus/re-fetch effects have run
    //   • The exit animation of the hero dropdown has finished its first frame
    // Smooth scroll otherwise gets silently cancelled by those concurrent layout
    // shifts on some browsers.
    setTimeout(() => {
      bookRef.current?.scrollIntoView({ block: 'start' });
    }, 60);
  }, []);

  useEffect(() => {
    if (readArticleLocation()) scrollToBook();
  }, [scrollToBook]);

  const openArticle = useCallback(
    (articleNumber: number) => {
      const meta = findChapterForArticle(articleNumber);
      if (!meta) return;
      setSeedChapter(meta.number);
      setSeedArticle(articleNumber);
      pushArticleLocation(articleNumber);
      setSeedQuery('');
      setBookKey((k) => k + 1);
      scrollToBook();
    },
    [scrollToBook]
  );

  /** Jump to a specific chapter + article (used by hero autocomplete). */
  const jumpToArticle = useCallback(
    (chapterNumber: number, articleNumber: number) => {
      setSeedChapter(chapterNumber);
      setSeedArticle(articleNumber);
      pushArticleLocation(articleNumber);
      setSeedQuery('');
      setBookKey((k) => k + 1);
      scrollToBook();
    },
    [scrollToBook]
  );

  const handleHeroSearch = useCallback(
    (raw: string) => {
      const q = raw.trim();
      if (!q) return;
      const articleNum = parseArticleNumber(q);
      if (articleNum !== null) {
        openArticle(articleNum);
        return;
      }
      setSeedQuery(q);
      setBookKey((k) => k + 1);
      scrollToBook();
    },
    [openArticle, scrollToBook]
  );

  return (
    <PageShell
      title='Learning Hub'
      subtitle='Understand the rules behind every shilling — the Constitution, budgets, audits and devolution, in plain Kenyan English.'>
      {/* 1 ── Hero ─────────────────────────────────── */}
      <LearnHero onSearchSubmit={handleHeroSearch} onArticleSelect={jumpToArticle} />

      <section id='guided-paths' aria-labelledby='guided-paths-title' className='scroll-mt-24 space-y-2'>
        <h2 id='guided-paths-title' className='font-display text-2xl font-semibold text-neutral-text'>
          {BUDGET_GUIDE_MESSAGES.paths[lang]}
        </h2>
        <Link href={BUDGET_GUIDE_PATH}
          className='audit-panel flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-sm font-semibold text-neutral-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-signal-good sm:w-fit'>
          <span className='min-w-0 break-words'>{BUDGET_GUIDE_MESSAGES.title[lang]}</span>
          <ChevronRight size={16} aria-hidden='true' className='shrink-0' />
        </Link>
        <Link href={COUNTY_MONEY_GUIDE_PATH}
          className='audit-panel flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-sm font-semibold text-neutral-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-signal-good sm:w-fit'>
          <span className='min-w-0 break-words'>{COUNTY_MONEY_GUIDE_MESSAGES.title[lang]}</span>
          <ChevronRight size={16} aria-hidden='true' className='shrink-0' />
        </Link>
      </section>

      {/* 2 ── Constitution book ───────────────────── */}
      <div ref={bookRef} className='scroll-mt-[72px]'>
        <div className='mb-3 flex items-end justify-between gap-4'>
          <div>
            <h2 className='font-display text-2xl leading-tight text-gov-dark dark:text-white sm:text-[1.7rem]'>
              The Constitution, as a book you can actually read
            </h2>
            <p className='text-sm text-neutral-muted'>
              {learnCopy(lang, 'bookCoverage', { chapters: CONSTITUTION_META.length, articles: TOTAL_ARTICLES })}
            </p>
          </div>
        </div>
        <ConstitutionBook
          key={bookKey}
          initialChapter={seedChapter}
          initialArticle={seedArticle}
          seedQuery={seedQuery}
        />
      </div>

      {/* 3 ── Keep learning ───────────────────────── */}
      <section aria-labelledby='keep-learning-heading' className='space-y-4'>
        <div className='flex flex-wrap items-end justify-between gap-3'>
          <div>
            <h2
              id='keep-learning-heading'
              className='font-display text-2xl leading-tight text-gov-dark dark:text-white sm:text-[1.7rem]'>
              Keep learning
            </h2>
            <p className='text-sm text-neutral-muted'>
              Four focused stops once you&rsquo;ve closed the book — pick whichever fits your
              mood.
            </p>
          </div>
        </div>

        <Link
          id={AUDITOR_GUIDE_ANCHOR}
          href={AUDITOR_GUIDE_PATH}
          className='audit-panel flex min-h-11 w-full scroll-mt-24 items-center justify-between gap-2 px-3 py-2 text-sm font-semibold text-neutral-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-signal-good sm:w-fit'>
          <span className='min-w-0 break-words'>{AUDITOR_GUIDE_MESSAGES.title[lang]}</span>
          <ArrowRight size={16} aria-hidden='true' className='shrink-0' />
        </Link>

        <div className='grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4'>
          {KEEP_LEARNING.map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.href}
                href={card.href}
                className='audit-panel group flex h-full flex-col p-5 text-neutral-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-signal-good'>
                <span className='flex items-center gap-2 text-audit-label font-semibold text-neutral-muted'>
                  <Icon size={16} aria-hidden='true' className='shrink-0' />
                  {card.eyebrow}
                </span>
                <h3 className='mt-2 font-display text-audit-heading font-semibold group-hover:underline'>
                  {card.title}
                </h3>
                <p className='mt-1 flex-1 text-sm leading-relaxed text-neutral-muted'>
                  {card.description}
                </p>
              </Link>
            );
          })}
        </div>
      </section>

      {/* 4 ── Popular questions ───────────────────── */}
      <PopularQuestions onOpenArticle={openArticle} />

      {/* 5 ── CTA ─────────────────────────────────── */}
      <section
        aria-labelledby='learn-dashboard-title'
        className='audit-panel p-6 text-center text-neutral-text sm:p-8'>
        <h2 id='learn-dashboard-title' className='font-display text-audit-stat font-semibold'>
          Ready to put your knowledge to use?
        </h2>
        <p className='mx-auto mt-2 max-w-lg text-neutral-muted'>
          Explore live government data — audits, budgets, debt and county spending — powered by the
          same constitutional rules you just read.
        </p>
        <Link
          href='/'
          className='mt-6 inline-flex min-h-11 items-center gap-2 rounded bg-gov-gold px-6 py-3 font-semibold text-gov-dark hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-signal-good'>
          Go to dashboard
          <ArrowRight size={16} aria-hidden='true' className='shrink-0' />
        </Link>
      </section>
    </PageShell>
  );
}
