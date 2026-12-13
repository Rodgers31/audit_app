/**
 * LearnHero — the opening of the Learn hub.
 *
 * Search-forward layout: a single prominent search field with live
 * autocomplete. As the user types, matching articles appear in a
 * dropdown below — click one to jump straight to that article in
 * the Constitution book. If they'd rather see a ranked list in
 * context, the Enter key / Search button forwards the query to the
 * book's own search.
 *
 * The stat chips translate the scale of the content into a sentence.
 */
'use client';

import { CONSTITUTION_META, TOTAL_ARTICLES } from '@/data/constitution';
import { runSearch, type SearchHit } from '@/data/constitution/search';
import { warmSemanticIndex } from '@/data/constitution/semantic-search';
import { POPULAR_QUESTIONS } from '@/data/popularQuestions';
import { TOTAL_QUESTIONS } from '@/data/quizData';
import { useLang } from '@/lib/i18n/LangProvider';
import { learnCopy } from '@/lib/i18n/messages/learn';
import {
  ArrowRight,
  BookOpen,
  Brain,
  ChevronRight,
  GraduationCap,
  HelpCircle,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface LearnHeroProps {
  /** Forward the query to the Constitution book and scroll it into view. */
  onSearchSubmit: (query: string) => void;
  /** Jump directly to a specific article, picked from the autocomplete. */
  onArticleSelect: (chapterNumber: number, articleNumber: number) => void;
}

const EXAMPLE_QUERIES = ['Article 229', 'Auditor General', 'Chapter 6', 'Public debt', 'Devolution'];

export default function LearnHero({ onSearchSubmit, onArticleSelect }: LearnHeroProps) {
  const { lang } = useLang();
  const [value, setValue] = useState('');
  const [debounced, setDebounced] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  /* ── Warm the semantic index once, in the background. The model is
     ~23MB quantized — download it after first paint so it's ready by
     the time the user finishes typing their first query. ── */
  useEffect(() => {
    const id = setTimeout(() => {
      warmSemanticIndex();
    }, 1200);
    return () => clearTimeout(id);
  }, []);

  /* ── Debounce ── */
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), 180);
    return () => clearTimeout(id);
  }, [value]);

  /* ── Run search when debounced value changes ── */
  useEffect(() => {
    const q = debounced.trim();
    if (q.length === 0) {
      setHits([]);
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    runSearch(q, 7).then((res) => {
      if (cancelled) return;
      setHits(res.hits);
      setIsLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [debounced]);

  /* ── Close the suggestions on outside pointer interaction ── */
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, []);

  const submit = (q: string) => {
    const clean = q.trim();
    if (!clean) return;
    onSearchSubmit(clean);
    setOpen(false);
  };

  const pickHit = (h: SearchHit) => {
    onArticleSelect(h.chapter.number, h.article.number);
    setOpen(false);
  };

  const query = debounced.trim();
  const showDropdown = open && query.length > 0;
  const showHits = showDropdown && hits.length > 0;
  const showSearchAll = showDropdown && query.length >= 2;

  return (
    <section
      aria-labelledby='learn-hero-heading'
      className='audit-panel text-neutral-text'>
      <div className='relative grid gap-6 p-5 sm:p-8 lg:grid-cols-[1.3fr_1fr] lg:items-center lg:p-10'>
        {/* Left — copy + search */}
        <div className='min-w-0 max-w-2xl'>
          <h2
            id='learn-hero-heading'
            className='font-display text-audit-stat font-semibold text-neutral-text sm:text-audit-title'>
            Understand Kenya&rsquo;s money, law &amp; power
          </h2>

          <p
            className='mt-3 max-w-xl text-base leading-relaxed text-neutral-muted'>
            Plain-language explainers, a searchable Constitution, and quick quizzes —
            all built from the same audited facts that power the rest of the dashboard.
          </p>

          {/* Search — with live autocomplete */}
          <div
            ref={wrapperRef}
            onKeyDown={e => {
              if (e.key !== 'Escape' || !showDropdown) return;
              e.preventDefault();
              inputRef.current?.focus();
              setOpen(false);
            }}
            onBlur={e => {
              if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
            }}
            className='relative mt-6 w-full max-w-xl'>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submit(value);
              }}
              className='flex min-w-0 items-center gap-1 rounded border border-neutral-border bg-surface-base p-1 focus-within:border-neutral-text'>
              <Search size={18} aria-hidden='true' className='ml-1.5 shrink-0 text-neutral-muted' />
              <input
                ref={inputRef}
                type='search'
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  setOpen(true);
                }}
                onFocus={() => setOpen(true)}
                placeholder={learnCopy(lang, 'heroSearchPlaceholder')}
                className='min-h-11 min-w-0 flex-1 rounded bg-transparent px-1 text-base text-neutral-text placeholder:text-neutral-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-signal-good [&::-webkit-search-cancel-button]:appearance-none'
                aria-label={learnCopy(lang, 'heroSearchLabel')}
                autoComplete='off'
              />
              {isLoading && (
                <Loader2 size={16} aria-hidden='true' className='shrink-0 text-neutral-muted motion-safe:animate-spin' />
              )}
              {value && !isLoading && (
                <button
                  type='button'
                  onClick={() => {
                    setValue('');
                    setDebounced('');
                    setHits([]);
                    inputRef.current?.focus();
                  }}
                  className='audit-control min-w-11 shrink-0 px-2'
                  aria-label={learnCopy(lang, 'heroSearchClear')}>
                  <X size={14} aria-hidden='true' />
                </button>
              )}
              <button
                type='submit'
                className='inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded bg-gov-forest px-2 text-sm font-semibold text-white hover:underline sm:px-4'>
                <span className='sr-only sm:not-sr-only'>{learnCopy(lang, 'search')}</span>
                <ArrowRight aria-hidden='true' size={15} />
              </button>
            </form>

            {showDropdown && (showHits || showSearchAll) && (
              <div className='audit-panel absolute inset-x-0 top-full z-30 mt-2 overflow-hidden text-neutral-text'>
                {showHits && (
                  <>
                    <div className='border-b border-neutral-border px-3 py-2 text-xs font-semibold text-neutral-muted'>
                      {learnCopy(lang, 'heroSearchMatching')}
                    </div>
                    <ul className='max-h-[min(20rem,50dvh)] overflow-y-auto p-1'>
                      {hits.map((h, i) => (
                        <li key={`${h.chapter.number}-${h.article.number}-${i}`}>
                          <button
                            type='button'
                            onClick={() => pickHit(h)}
                            className='flex min-h-11 w-full items-start gap-3 rounded px-2 py-2 text-left hover:bg-surface-sunken focus-visible:outline focus-visible:outline-2 focus-visible:outline-signal-good'>
                            <span className='mt-1 shrink-0 font-mono text-xs text-neutral-muted'>
                              {learnCopy(lang, 'article', { number: h.article.number })}
                            </span>
                            <div className='min-w-0 flex-1'>
                              <div className='break-words text-xs text-neutral-muted'>
                                {learnCopy(lang, 'readerSearchChapter', { chapter: h.chapter.number })} ·{' '}
                                <span lang='en'>{h.chapter.title}</span>
                              </div>
                              <div lang='en' className='break-words text-sm font-semibold text-neutral-text'>
                                {h.article.title}
                              </div>
                              {h.excerpt && (
                                <div lang='en' className='mt-0.5 line-clamp-2 text-xs text-neutral-muted'>
                                  {h.excerpt}
                                </div>
                              )}
                            </div>
                            <ChevronRight
                              size={14}
                              aria-hidden='true'
                              className='mt-2 shrink-0 text-neutral-muted'
                            />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}

                {showSearchAll && (
                  <button
                    type='button'
                    onClick={() => submit(value)}
                    className='flex min-h-11 w-full items-center justify-between gap-3 border-t border-neutral-border bg-surface-sunken px-3 py-2 text-left text-sm font-semibold text-neutral-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-signal-good'>
                    <span className='min-w-0 break-words'>
                      {learnCopy(lang, 'heroSearchAll', { query })}
                    </span>
                    <ArrowRight size={14} aria-hidden='true' className='shrink-0' />
                  </button>
                )}

                {!showHits && showSearchAll && !isLoading && (
                  <div role='status' className='border-t border-neutral-border px-3 py-2 text-sm text-neutral-muted'>
                    {learnCopy(lang, 'readerSearchEmpty')}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Example chips */}
          <div className='mt-3 flex flex-wrap items-center gap-1.5 text-sm text-neutral-muted'>
            <span>{learnCopy(lang, 'heroSearchTry')}</span>
            {EXAMPLE_QUERIES.map((q) => (
              <button
                key={q}
                type='button'
                onClick={() => {
                  setValue(q);
                  submit(q);
                }}
                className='audit-control px-2.5 font-medium'>
                {q}
              </button>
            ))}
          </div>
        </div>

        {/* Right — stat cards */}
        <div className='grid min-w-0 grid-cols-2 gap-3 sm:gap-4'>
          <StatCard
            icon={BookOpen}
            value={CONSTITUTION_META.length}
            label={learnCopy(lang, 'heroChapters')}
          />
          <StatCard
            icon={GraduationCap}
            value={TOTAL_ARTICLES}
            label={learnCopy(lang, 'heroArticles')}
          />
          <StatCard
            icon={Brain}
            value={TOTAL_QUESTIONS}
            label={learnCopy(lang, 'heroQuiz')}
          />
          <StatCard
            icon={HelpCircle}
            value={POPULAR_QUESTIONS.length}
            label={learnCopy(lang, 'heroPopular')}
          />
        </div>
      </div>
    </section>
  );
}

function StatCard({ icon: Icon, value, label }: {
  icon: React.ElementType;
  value: number;
  label: string;
}) {
  return (
    <div className='audit-panel bg-surface-elevated p-4'>
      <Icon size={16} aria-hidden='true' className='mb-1.5 text-neutral-muted' />
      <div className='audit-figure text-audit-stat text-neutral-text'>{value}</div>
      <div className='text-xs text-neutral-muted'>{label}</div>
    </div>
  );
}
