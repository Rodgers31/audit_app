'use client';

import type { ReactNode } from 'react';
import { Box, Button, SearchField, SourceLine, Tag, TextLink, type SourceProps } from './parts';
import { TornStrip } from './pictures';
import type { Tone } from './tones';
import { useKitWords } from './useKitWords';
import styles from './kit.module.css';

/**
 * One message for each state. With a `title` it draws its own box. Without
 * one it draws only the inside, for use in a box that is already there.
 */
function Inside({ title, foot, children }: { title?: string; foot?: ReactNode; children: ReactNode }) {
  if (title) return <Box title={title} foot={foot && <div className={styles.stateFoot}>{foot}</div>}><div className={styles.state}>{children}</div></Box>;
  return <div className={styles.state}>{children}{foot && <div className={styles.stateFoot}>{foot}</div>}</div>;
}

/** A grey block the size of the figure that is coming. Never says a figure is missing. */
export function Loading({ title, label, height = 84, width = 500, line = true }: {
  title?: string;
  /** Such as "Loading Nairobi's figures". Shown under the block, or only read out when `quiet`. */
  label?: string;
  height?: number;
  width?: number;
  line?: boolean;
}) {
  const word = useKitWords();
  return (
    <Inside title={title}>
      <div className={styles.block} style={{ height, maxWidth: width }} aria-hidden='true' />
      {line && <div className={styles.block} style={{ height: 16, width: '60%' }} aria-hidden='true' />}
      <p role='status' className={label ? styles.small : 'sr-only'}>{label ?? word('loading')}</p>
    </Inside>
  );
}

/** One figure that is still loading, inside a sentence or a list. */
export function LoadingFigure({ width = '6ch', label }: { width?: string; label?: string }) {
  const word = useKitWords();
  return <span className={styles.blockInline} style={{ width }}><span className='sr-only'>{label ?? word('loading')}</span></span>;
}

/** Our server or theirs did not answer. The figure exists. */
export function DidNotLoad({ title, onRetry, retrying = false, source, explain }: {
  title?: string; onRetry: () => void; retrying?: boolean; source?: SourceProps; explain?: string;
}) {
  const word = useKitWords();
  return (
    <Inside title={title} foot={<>
      <Button kind='main' onClick={onRetry} disabled={retrying}>{word('tryAgain')}</Button>
      {source && <SourceLine {...source} />}
    </>}>
      <div role='alert' className={styles.state}>
        <p className={styles.noFigure}>{word('didNotLoad')}</p>
        <p>{explain ?? word('ourSide')}</p>
      </div>
    </Inside>
  );
}

/** We looked in the publisher's report and it is not there. Say why in `reason`, and give the page. */
export function NotPublished({ title, reason, source }: { title?: string; reason: string; source?: SourceProps }) {
  const word = useKitWords();
  return (
    <Inside title={title} foot={source && <SourceLine {...source} />}>
      <p className={styles.noFigure}>{word('noFigure')}</p>
      <p>{reason}</p>
    </Inside>
  );
}

/** A search with no result. `suggestion` must be a word that has results. */
export function NothingFound({ words, onChange, onClear, suggestion, searchLabel }: {
  words: string;
  onChange: (words: string) => void;
  onClear: () => void;
  suggestion?: { words: string; count: number; onPick: () => void };
  searchLabel: string;
}) {
  const word = useKitWords();
  return (
    <Inside title={word('nothingFor', { words })} foot={<>
      {suggestion && <Button kind='main' onClick={suggestion.onPick}>{word('searchFor', { words: suggestion.words })}</Button>}
      <Button onClick={onClear}>{word('clear')}</Button>
    </>}>
      <SearchField label={searchLabel} value={words} onChange={onChange} />
      {suggestion && <p role='status'>{word('didYouMean')} <b>{suggestion.words}</b>? {word('mentions', { count: suggestion.count })}</p>}
    </Inside>
  );
}

/** A year that is not finished. `period` says which months, in the reader's words. */
export function PartYear({ title, percent, text, tone, label, explain, period }: {
  title?: string; percent: number; text: string; tone: Tone; label: string; explain: string; period: string;
}) {
  return (
    <Inside title={title} foot={<Tag>{period}</Tag>}>
      <TornStrip percent={percent} text={text} tone={tone} label={label} />
      <p>{explain}</p>
    </Inside>
  );
}

/** A figure we changed: what we said, what is right, when, and the way to the correction. */
export function CorrectedFigure({ title, explain, date, href = '/corrections' }: {
  title?: string; explain: string; date: string; href?: string;
}) {
  const word = useKitWords();
  return (
    <Inside title={title} foot={<>
      <span className={styles.tagRow}><Tag filled>{word('corrected')}</Tag><span className={styles.small}>{date}</span></span>
      <TextLink href={href}>{word('seeCorrection')}</TextLink>
    </>}>
      <p>{explain}</p>
    </Inside>
  );
}
