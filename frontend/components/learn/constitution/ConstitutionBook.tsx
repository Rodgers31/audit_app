/**
 * The Constitution, as one book. Closed, it shows its 18 chapters. Open, it
 * shows one article: the official text first, plain words one tap away.
 *
 * The article in the address (?article=229) is what the book opens at, so a
 * shared link, the browser's Back button and a link from any page all work.
 */
'use client';

import { Button, DidNotLoad, LinkButton, Loading, SearchField } from '@/components/kit';
import { CONSTITUTION_META, findChapterForArticle, loadChapter } from '@/data/constitution';
import { CHAPTER_NAMES } from '@/data/constitution/plainTitles';
import type { ConstitutionChapter } from '@/data/constitution/types';
import { useLang } from '@/lib/i18n/LangProvider';
import { learnHome } from '@/lib/i18n/messages/learnHome';
import { ArrowLeft } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type TouchEvent } from 'react';
import ArticlePage, { type ArticleName, type ReadingMode } from './ArticlePage';
import ArticleRows from './ArticleRows';
import ClosedBook, { Chevron } from './ClosedBook';
import { followHere } from './followHere';
import type { ReferenceTarget } from './prose';
import { clearArticleLocation, pushArticleLocation, readArticleLocation } from './readerLocation';
import { toggleSavedArticle, useSavedArticles } from './savedArticles';
import SearchResults from './SearchResults';
import { useWide } from './useWide';
import styles from './book.module.css';

const ALL: ArticleName[] = CONSTITUTION_META.flatMap(chapter => chapter.articleTitles);
const NO_CLAUSES: readonly string[] = [];

/** What the open book is showing. A whole chapter is only listed on a phone: a computer opens its first article. */
interface Place {
  article: number;
  wholeChapter: boolean;
  clauses: readonly string[];
}

const chapterOf = (article: number) => findChapterForArticle(article)!.number;
const firstOf = (chapter: number) => CONSTITUTION_META.find(item => item.number === chapter)!.articleRange[0];
const isSearch = (words: string) => words.length > 1 || /^\d$/.test(words);
const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true;

/** Tells the book when the article in the address changes. It is on its own so the rest of the page needs no address to draw. */
function AddressWatch({ onChange }: { onChange: () => void }) {
  const article = useSearchParams()?.get('article');
  const latest = useRef(onChange);
  useEffect(() => { latest.current = onChange; });
  useEffect(() => { latest.current(); }, [article]);
  return null;
}

export default function ConstitutionBook() {
  const { lang } = useLang();
  const wide = useWide();
  const [place, setPlace] = useState<Place | null>(null);
  const [trail, setTrail] = useState<(Place & { y: number })[]>([]);
  const [words, setWords] = useState('');
  const [marks, setMarks] = useState('');
  const [listed, setListed] = useState<number | null>(null);
  const [dropped, setDropped] = useState<number[]>([]);
  const [chapter, setChapter] = useState<ConstitutionChapter | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Every visit starts with the official text. The choice lasts while the reader turns pages.
  const [mode, setMode] = useState<ReadingMode>('official');
  const [size, setSize] = useState(0);
  const saved = useSavedArticles();

  const book = useRef<HTMLElement>(null);
  const reading = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const met = useRef(false);
  /** What to do once the new page is on the screen. `y` is where the reader was. */
  const arriving = useRef<{ focus?: boolean; y?: number; stay?: boolean; chapter?: number } | null>(null);

  const chapterNumber = place && chapterOf(place.article);
  const article = chapter && chapter.number === chapterNumber ? chapter.articles.find(item => item.number === place?.article) : undefined;
  const query = words.trim();
  const searching = isSearch(query);
  const listing = Boolean(place?.wholeChapter) && !wide;

  useEffect(() => {
    if (chapterNumber === null) return;
    let current = true;
    setFailed(false);
    loadChapter(chapterNumber).then(loaded => {
      if (!current) return;
      if (loaded) setChapter(loaded);
      else setFailed(true);
    });
    return () => { current = false; };
  }, [chapterNumber, attempt]);

  const show = useCallback((next: Place, how: { focus?: boolean; y?: number; stay?: boolean } = {}) => {
    arriving.current = how;
    setPlace({ ...next });
    setListed(chapterOf(next.article));
    pushArticleLocation(next.article);
  }, []);

  const open = useCallback((number: number, stay = false) => {
    setTrail([]);
    setWords('');
    setMarks('');
    show({ article: number, wholeChapter: false, clauses: NO_CLAUSES }, { focus: !stay, stay });
  }, [show]);

  function close(chapterToDrop?: number) {
    setTrail([]);
    setWords('');
    setMarks('');
    setPlace(null);
    setDropped(chapterToDrop ? [chapterToDrop] : []);
    arriving.current = { chapter: chapterToDrop, focus: true };
    clearArticleLocation();
  }

  function follow(target: ReferenceTarget) {
    if (!place) return;
    const next: Place = target.kind === 'article'
      ? { article: target.articleNumber, wholeChapter: false, clauses: target.clauses }
      : { article: firstOf(target.chapterNumber), wholeChapter: true, clauses: NO_CLAUSES };
    setTrail(steps => [...steps, { ...place, y: window.scrollY }]);
    setMarks('');
    show(next, { focus: true });
  }

  function goBack() {
    const last = trail[trail.length - 1];
    if (!last) return;
    const { y, ...before } = last;
    setTrail(steps => steps.slice(0, -1));
    show(before, { focus: true, y });
  }

  /** The address changed: a shared link, the browser's Back button, or a link elsewhere on this page. */
  function addressChanged() {
    const first = !met.current;
    met.current = true;
    const wanted = readArticleLocation()?.article ?? null;
    if (wanted === (place?.article ?? null)) return;
    setWords('');
    setMarks('');
    if (wanted === null) {
      setPlace(null);
      setTrail([]);
      return;
    }
    const last = trail[trail.length - 1];
    if (last?.article === wanted) {
      const { y, ...before } = last;
      setTrail(steps => steps.slice(0, -1));
      show(before, { y });
      return;
    }
    setTrail([]);
    show({ article: wanted, wholeChapter: false, clauses: NO_CLAUSES }, { focus: !first });
  }

  const ready = !place || listing || Boolean(article);
  const isOpen = Boolean(place) || searching;

  // Typing on the closed book opens it, and clearing the words closes it again. Either way the typing carries on.
  const wasOpen = useRef(isOpen);
  useLayoutEffect(() => {
    if (wasOpen.current === isOpen) return;
    wasOpen.current = isOpen;
    if (searching || (!isOpen && !arriving.current)) book.current?.querySelector('input')?.focus({ preventScroll: true });
  }, [isOpen, searching]);

  useLayoutEffect(() => {
    const how = arriving.current;
    if (!how || !ready) return;
    arriving.current = null;
    if (!place) {
      const button = how.chapter && book.current?.querySelector<HTMLElement>(`[data-chapter="${how.chapter}"]`);
      if (button) { button.focus({ preventScroll: true }); button.scrollIntoView({ block: 'center' }); }
      else if (how.focus) book.current?.querySelector<HTMLElement>('input')?.focus({ preventScroll: true });
      return;
    }
    if (how.focus) title.current?.focus({ preventScroll: true });
    if (how.y !== undefined) { window.scrollTo({ top: how.y, behavior: 'instant' }); return; }
    // The article scrolls to the clause a mention named.
    if (how.stay || book.current?.querySelector('[data-named]')) return;
    const target = wide ? book.current : reading.current;
    const top = target?.getBoundingClientRect().top ?? 0;
    if (top < 0 || top > window.innerHeight * 0.6 || !wide) target?.scrollIntoView({ block: 'start', behavior: calm() ? 'auto' : 'smooth' });
  }, [place, ready, wide]);

  // The open chapter sits at the top of its list, with the open article in sight.
  useLayoutEffect(() => {
    const box = list.current;
    const head = box?.querySelector<HTMLElement>('[aria-expanded="true"]');
    if (!box || !head) return;
    const at = (element: HTMLElement) => element.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    const now = box.querySelector<HTMLElement>('[aria-current]');
    const top = at(head);
    box.scrollTop = now && at(now) - top > box.clientHeight - 90 ? at(now) - 200 : top;
  }, [listed, place?.article, isOpen, wide]);

  const at = place ? ALL.findIndex(item => item.number === place.article) : -1;
  const before = at > 0 ? ALL[at - 1]! : null;
  const after = at >= 0 ? ALL[at + 1] ?? null : null;

  useEffect(() => {
    if (!place || searching) return;
    const onKey = (event: KeyboardEvent) => {
      const from = event.target as HTMLElement | null;
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
        || from?.closest?.('input, textarea, select, summary, dialog[open], [contenteditable="true"]')) return;
      const next = event.key === 'ArrowRight' ? after : event.key === 'ArrowLeft' ? before : null;
      if (next) open(next.number);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [place, searching, before, after, open]);

  const swipe = useRef<{ x: number; y: number } | null>(null);
  function startSwipe({ touches, target }: TouchEvent) {
    const touch = touches.length === 1 ? touches[0] : undefined;
    swipe.current = touch && target instanceof Element && !target.closest('button, a, label') ? { x: touch.clientX, y: touch.clientY } : null;
  }
  function endSwipe({ changedTouches }: TouchEvent) {
    const start = swipe.current;
    const touch = changedTouches[0];
    swipe.current = null;
    if (!start || !touch || !article || searching) return;
    const across = touch.clientX - start.x;
    if (Math.abs(across) < 80 || Math.abs(across) <= 2 * Math.abs(touch.clientY - start.y)) return;
    const next = across < 0 ? after : before;
    if (next) open(next.number);
  }

  const warm = () => { void import('@/data/constitution/semantic-search').then(({ warmSemanticIndex }) => warmSemanticIndex()); };
  const from = trail[trail.length - 1];
  const shownChapter = chapterNumber ?? listed;

  const page = searching
    ? <SearchResults words={query} onPick={(hit, said) => {
      setTrail([]);
      setWords('');
      setMarks(said);
      show({ article: hit.article, wholeChapter: false, clauses: NO_CLAUSES }, { focus: true });
    }} />
    : place && (
      <div className={styles.reading}>
        {from && <Button className={styles.back} onClick={goBack}><ArrowLeft size={16} aria-hidden='true' />{learnHome(lang, 'backTo', { number: from.article })}</Button>}
        {listing ? (
          <div className={styles.wholeChapter}>
            <div>
              <p>{learnHome(lang, 'chapterShort', { chapter: chapterNumber! })}</p>
              <h2 ref={title} tabIndex={-1}>{CHAPTER_NAMES[chapterNumber!]![lang]}</h2>
              <p>{learnHome(lang, 'pickArticle')}</p>
            </div>
            <ArticleRows chapter={chapterNumber!} onPick={open} />
          </div>
        ) : article ? (
          <ArticlePage article={article} chapter={chapterNumber!} titleRef={title} mode={place.clauses.length ? 'official' : mode}
            onMode={next => { setMode(next); if (place.clauses.length) setPlace({ ...place, clauses: NO_CLAUSES }); }}
            size={size} onSize={() => setSize(step => (step + 1) % 3)}
            saved={saved.includes(article.number)} onSave={() => toggleSavedArticle(article.number)}
            before={before} after={after} onOpen={open} onMention={follow} clauses={place.clauses} words={marks} />
        ) : failed ? <DidNotLoad onRetry={() => setAttempt(count => count + 1)} /> : <Loading height={260} />}
      </div>
    );

  return (
    <section id='constitution-book' ref={book} aria-label={learnHome(lang, 'book')} className={styles.book}>
      <Suspense fallback={null}><AddressWatch onChange={addressChanged} /></Suspense>
      {!isOpen ? (
        <ClosedBook key='closed' wide={wide} words={words} onSearch={setWords} onSearchFocus={warm} onArticle={open} onChapter={number => open(firstOf(number))}
          dropped={dropped} onDrop={number => setDropped(now => now.includes(number) ? now.filter(item => item !== number) : [...now, number])} />
      ) : (
        <div className={`${styles.pages} ${styles.open}`}>
          <div className={styles.contents}>
            <div className={styles.contentsHead}>
              <h2>{learnHome(lang, 'book')}</h2>
              <div>
                <LinkButton onClick={() => close()}>{learnHome(lang, 'allChapters')}</LinkButton>
                {!wide && !searching && shownChapter && <LinkButton onClick={() => close(shownChapter)}>{learnHome(lang, 'chapterShort', { chapter: shownChapter })}</LinkButton>}
              </div>
              <SearchField label={learnHome(lang, 'search')} value={words} onChange={setWords} onFocus={warm} autoComplete='off' />
              {saved.length > 0 && (
                <details className={styles.savedList}>
                  <summary>{learnHome(lang, 'savedList')}<Chevron /></summary>
                  <ul className={styles.rows} lang='en'>
                    {ALL.filter(item => saved.includes(item.number)).map(item => (
                      <li key={item.number}><a href={`/learn?article=${item.number}#constitution-book`} onClick={followHere(() => open(item.number))}>
                        <b>{item.number}</b><span>{item.title}</span>
                      </a></li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
            {wide && (
              <div ref={list} className={styles.list} role='region' tabIndex={0} aria-label={learnHome(lang, 'list')}>
                {CONSTITUTION_META.map(({ number }) => (
                  <div key={number}>
                    <button type='button' aria-expanded={number === listed} onClick={() => setListed(number === listed ? null : number)}>
                      <b>{number}</b><span>{CHAPTER_NAMES[number]![lang]}</span><Chevron />
                    </button>
                    {number === listed && <ArticleRows chapter={number} current={searching ? undefined : place?.article} onPick={number => open(number, true)} />}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div ref={reading} className={styles.right} onTouchStart={startSwipe} onTouchEnd={endSwipe} onTouchCancel={() => { swipe.current = null; }}>
            {page}
          </div>
          <p className='sr-only' role='status'>{article && !searching && !listing ? learnHome(lang, 'opened', { number: article.number, title: article.title }) : ''}</p>
        </div>
      )}
    </section>
  );
}
