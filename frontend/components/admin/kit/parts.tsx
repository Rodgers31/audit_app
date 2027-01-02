'use client';

import Link from 'next/link';
import { useId, type ButtonHTMLAttributes, type ReactNode, type Ref } from 'react';
import { Button, Stamp, TillSlip, type StampTone } from '@/components/kit';
import { nightDate, nightDay } from '@/lib/admin/nights';
import type { Night, SourceState } from './types';
import styles from './kit.module.css';

/* ── Small marks ── */

/** The gold count of what waits. Shows nothing for 0 and for a count that did not load. */
export function Badge({ count, what, keep = false }: {
  count: number | null | undefined;
  /** Read out after the number */
  what: string;
  /** Hold its place while there is no count, so nothing beside it moves when one arrives */
  keep?: boolean;
}) {
  if (!count) return keep ? <span className={styles.badgeSpace} /> : null;
  return <span className={styles.badge}>{count > 99 ? '99+' : count}<span className='sr-only'> {what}</span></span>;
}

export type TagTone = 'grey' | 'green' | 'amber' | 'red' | 'black';

/** A short word on a row. Red only on the exact thing that is wrong, amber when it needs the owner. */
export function AdminTag({ tone = 'grey', children }: { tone?: TagTone; children: ReactNode }) {
  return <span className={`${styles.tag} ${styles[`tag_${tone}`]}`}>{children}</span>;
}

export type Mark = 'done' | 'late' | 'failed' | 'not_started' | 'off';

const MARK_WORDS: Record<Mark, string> = { done: 'Loaded', late: 'Site didn’t answer', failed: 'Failed', not_started: 'Didn’t start', off: 'Switched off' };

/** The mark for what came of one source. */
export const markOf = (state: SourceState): Mark =>
  state === 'loaded' ? 'done' : state === 'no_answer' ? 'late' : state === 'not_started' ? 'not_started' : state === 'switched_off' ? 'off' : 'failed';

/** What came of something. The shape changes with the color, and the word is read out. */
export function StateMark({ mark, size = 16, label = MARK_WORDS[mark] }: {
  mark: Mark; size?: number;
  /** `''` when the same word stands beside it */
  label?: string;
}) {
  return (
    <svg width={size} height={size} viewBox='0 0 16 16' role={label ? 'img' : undefined} aria-label={label || undefined}
      aria-hidden={label ? undefined : true} focusable='false' data-mark={mark} className={styles.mark}>
      {mark === 'not_started'
        ? <rect x='1' y='1' width='14' height='14' rx='2' fill='none' strokeWidth='1.5' strokeDasharray='3 2.2' />
        : mark === 'off' ? <path d='M2.5 1h11A1.5 1.5 0 0 1 15 2.5v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 1 13.5v-11A1.5 1.5 0 0 1 2.5 1zM4.5 11.5l7-7' fill='none' strokeWidth='1.5' />
          : <rect width='16' height='16' rx='2' />}
      {mark === 'done' && <path d='M4 8.3l2.8 2.8L12 5.6' fill='none' strokeWidth='1.8' />}
      {mark === 'late' && <path d='M4.2 8h7.6' strokeWidth='2' />}
      {mark === 'failed' && <path d='M5 5l6 6M11 5l-6 6' strokeWidth='1.8' />}
    </svg>
  );
}

const USUAL: readonly Mark[] = ['done', 'late', 'failed', 'not_started'];
/** The marks a page needs to explain: the usual four, and "Switched off" only when one is. */
export const marksOf = (rows: readonly { state: SourceState | null }[]): readonly Mark[] => rows.some(row => row.state === 'switched_off') ? [...USUAL, 'off'] : USUAL;

/** What each mark means. */
export function MarkKey({ marks = USUAL }: { marks?: readonly Mark[] }) {
  return <ul className={styles.markKey}>{marks.map(mark => <li key={mark}><StateMark mark={mark} size={14} label='' />{MARK_WORDS[mark]}</li>)}</ul>;
}

/* ── Rows and lists ── */

/** Rows with a line between them. Put one `Row`, or anything else, in each. */
export function Rows({ children, label }: { children: ReactNode; label?: string }) {
  return <ul className={styles.rows} aria-label={label}>{children}</ul>;
}

/** One row: what it is, a note under it, a tag, and its buttons on the right. */
export function Row({ title, note, tag, start, children }: {
  title: ReactNode;
  note?: ReactNode;
  tag?: ReactNode;
  /** In front: a mark, a number or a small picture */
  start?: ReactNode;
  /** The buttons or the switch */
  children?: ReactNode;
}) {
  return (
    <li className={styles.row}>
      {start && <div className={styles.rowStart}>{start}</div>}
      <div className={styles.rowWords}>
        <div className={styles.rowTitle}>{title}{tag}</div>
        {note && <div className={styles.rowNote}>{note}</div>}
      </div>
      {children && <div className={styles.rowEnd}>{children}</div>}
    </li>
  );
}

/** The large number in front of a row. Red only when that thing is wrong. */
export function RowNumber({ value, tone }: { value: number | null; tone?: 'wrong' | 'quiet' }) {
  return <span className={styles.rowNumber} data-tone={tone}>{value ?? '–'}{value === null && <span className='sr-only'>We can’t tell right now</span>}</span>;
}

/** Labels on the left, values on the right. */
export function Facts({ items }: { items: readonly { label: string; value: ReactNode; wrong?: boolean }[] }) {
  return (
    <dl className={styles.facts}>
      {items.map(({ label, value, wrong }) => <div key={label}><dt>{label}</dt><dd data-wrong={wrong || undefined}>{value}</dd></div>)}
    </dl>
  );
}

/* ── Controls ── */

/** Takes something away or stops it. Always beside a way out, and always asks first if it can't be undone. */
export function DangerButton({ className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { ref?: Ref<HTMLButtonElement> }) {
  return <Button className={`${styles.danger} ${className}`} {...props} />;
}

/** On or off, with the word beside it. One that can't be used says why, next to it. */
export function Switch({ on, onChange, label, off, busy = false }: {
  on: boolean;
  onChange: (on: boolean) => void;
  /** What it switches. Read out, and not shown. */
  label: string;
  /** One sentence on why it can't be used. Giving it turns the switch off. */
  off?: string;
  busy?: boolean;
}) {
  const why = useId();
  return (
    <span className={styles.switchRow}>
      {off && <span id={why} className={styles.why}>{off}</span>}
      <button type='button' role='switch' aria-checked={on} aria-label={label} aria-describedby={off ? why : undefined} aria-busy={busy || undefined}
        disabled={!!off || busy} onClick={() => onChange(!on)} className={styles.switch}>
        <span className={styles.track} aria-hidden='true'><i /></span>
        <span aria-hidden='true' className={styles.switchWord}>{on ? 'On' : 'Off'}</span>
      </button>
    </span>
  );
}

/** A box to tick, with its words. */
export function Tick({ checked, onChange, children, note, disabled }: {
  checked: boolean; onChange: (checked: boolean) => void; children: ReactNode; note?: ReactNode; disabled?: boolean;
}) {
  return (
    <label className={styles.tick}>
      <input type='checkbox' checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
      <span><span>{children}</span>{note && <span className={styles.rowNote}>{note}</span>}</span>
    </label>
  );
}

/** One choice at a time that narrows a list. */
export function FilterChips<T extends string>({ items, value, onChange, label }: {
  items: readonly { value: T; label: string }[]; value: T; onChange: (value: T) => void; label: string;
}) {
  return (
    <div role='group' aria-label={label} className={styles.chips}>
      {items.map(item => <button key={item.value} type='button' aria-pressed={item.value === value} onClick={() => onChange(item.value)}>{item.label}</button>)}
    </div>
  );
}

/* ── A night ── */

/** The till slip for a night, with the stamp across its foot. */
export function NightSlip({ title, lines, total, stamp }: {
  title: string;
  lines: readonly { label: string; value: string; wrong?: boolean }[];
  total: { label: string; value: string };
  stamp?: { text: string; tone: StampTone };
}) {
  return (
    <div className={styles.nightSlip}>
      <TillSlip title={title} lines={lines} total={total} compact />
      {stamp && <div><Stamp text={stamp.text} tone={stamp.tone} size='large' /></div>}
    </div>
  );
}

const nightWords = (night: Night) => night.state === 'due' ? 'not due to end yet'
  : night.state === 'not_started' ? 'didn’t start'
    : `${night.sources_loaded} of ${night.sources_total} loaded${night.state === 'running' ? ' so far' : ''}`;

/**
 * One bar for each night, as tall as the sources that loaded. Green is every
 * source, amber is some, and a dashed frame is a night that didn't start.
 */
export function NightBars({ nights, href, timeZone }: {
  /** Newest first, as the server gives them. Drawn oldest first. */
  nights: readonly Night[];
  /** Makes each bar a link */
  href?: (night: Night) => string;
  timeZone?: string;
}) {
  return (
    <ol className={styles.nights}>
      {[...nights].reverse().map((night, i, all) => {
        const said = `${nightDate(night.due_at, timeZone)}: ${nightWords(night)}`;
        const idle = night.state === 'not_started' || night.state === 'due';
        const inside = <>
          <b aria-hidden='true'>{night.state === 'due' ? '–' : night.sources_loaded}</b>
          <span className={styles.nightBar} data-state={idle ? 'idle' : night.sources_loaded === night.sources_total ? 'all' : 'some'} aria-hidden='true'>
            {!idle && <i style={{ height: `${(night.sources_loaded / night.sources_total) * 100}%` }} />}
          </span>
          <span aria-hidden='true'>{nightDay(night.due_at, timeZone)}</span>
        </>;
        return (
          <li key={night.night} data-last={i === all.length - 1 || undefined}>
            {href ? <Link href={href(night)}><span className='sr-only'>{said}</span>{inside}</Link> : <div role='img' aria-label={said}>{inside}</div>}
          </li>
        );
      })}
    </ol>
  );
}
