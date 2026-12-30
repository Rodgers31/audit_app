'use client';

import { DidNotLoad, Loading } from '@/components/kit';
import type { Mention } from '@/data/constitution/search';
import { useLang } from '@/lib/i18n/LangProvider';
import { learnHome } from '@/lib/i18n/messages/learnHome';
import { useEffect, useState } from 'react';
import { followHere } from './followHere';
import { highlightSearch } from './prose';
import styles from './book.module.css';

const MOST = 30;

interface Found { words: string; hits: Mention[]; count: number; close: boolean }

async function find(words: string): Promise<Found> {
  const { articlesMentioning, parseArticleNumber, runSearch } = await import('@/data/constitution/search');
  if (parseArticleNumber(words) === null) {
    const hits = await articlesMentioning(words);
    if (hits.length) return { words, hits: hits.slice(0, MOST), count: hits.length, close: false };
  }
  // An article number, or a question in the reader's own words that no article repeats.
  const { mode, hits } = await runSearch(words, 10);
  return {
    words,
    hits: hits.map(({ chapter, article, excerpt, isArticleLookup }) => ({
      chapter: chapter.number, article: article.number, title: article.title, excerpt: isArticleLookup ? '' : excerpt ?? '',
    })),
    count: hits.length,
    close: mode !== 'article' && hits.length > 0,
  };
}

/** The right page of the book while there are words in the search field. */
export default function SearchResults({ words, onPick }: { words: string; onPick: (hit: Mention, words: string) => void }) {
  const { lang } = useLang();
  const [found, setFound] = useState<Found | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setFailed(false);
    const timer = window.setTimeout(() => {
      find(words).then(
        result => { if (current) setFound(result); },
        () => { if (current) setFailed(true); },
      );
    }, 180);
    return () => { current = false; window.clearTimeout(timer); };
  }, [words, attempt]);

  if (failed) return <div className={styles.results}><DidNotLoad onRetry={() => setAttempt(count => count + 1)} /></div>;
  // The last results stay while the next ones load, so typing doesn't make the page jump.
  if (!found) return <div className={styles.results}><Loading height={120} /></div>;

  const { hits, count, close } = found;
  const title = close || !count ? 'resultsNone' : count === 1 ? 'resultsOne' : 'resultsMany';
  const line = close || count > MOST ? 'closest' : count ? 'pickOne' : 'tryAnother';
  return (
    <div className={styles.results} aria-busy={found.words !== words}>
      <div role='status'>
        <h2>{learnHome(lang, title, { count, words: found.words })}</h2>
        <p>{learnHome(lang, line, { count: hits.length })}</p>
      </div>
      <ul>
        {hits.map(hit => (
          <li key={hit.article}>
            <a href={`/learn?article=${hit.article}#constitution-book`} onClick={followHere(() => onPick(hit, found.words))}>
              <b>{hit.article}</b>
              <span lang='en'>
                <strong>{highlightSearch(hit.title, found.words, found.words.split(/\s+/))}</strong>
                {hit.excerpt && <span>{highlightSearch(hit.excerpt, found.words, found.words.split(/\s+/))}</span>}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
