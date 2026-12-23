'use client';

import Link from 'next/link';
import { useEffect, useId, useLayoutEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';
import { Swatch, Stamp, StampedFile, type StampTone } from './pictures';
import { TONES, type Tone } from './tones';
import { useKitWords } from './useKitWords';
import type { KitWord } from './words';
import styles from './kit.module.css';

export type Level = 'serious' | 'warning' | 'note';
export type Verdict = 'clean' | 'parts' | 'wrong' | 'unjudged';
export type Letter = 'A' | 'B' | 'C' | 'D' | 'F';

const outside = (href: string) => /^(?:https?:)?\/\//i.test(href);

/** A site link, an address in the page, a mailto, or an outside page in a new tab. */
function Anchor({ href, className, children, newTab = outside(href), current }: {
  href: string; className?: string; children: ReactNode; newTab?: boolean; current?: boolean;
}) {
  const common = { className, 'aria-current': current ? 'page' as const : undefined };
  if (newTab) return <a href={href} target='_blank' rel='noopener noreferrer' {...common}>{children}</a>;
  if (href.startsWith('/')) return <Link href={href} {...common}>{children}</Link>;
  return <a href={href} {...common}>{children}</a>;
}

/* ── The page ── */

export interface Crumb { label: string; href: string }

/** Where the reader is. */
export function Breadcrumb({ items }: { items: readonly Crumb[] }) {
  const word = useKitWords();
  if (!items.length) return null;
  return (
    <nav aria-label={word('crumbs')} className={styles.crumbs}>
      <ol>{items.map(({ label, href }) => <li key={href}><Anchor href={href}>{label}</Anchor></li>)}</ol>
    </nav>
  );
}

/** The one page header: where you are, the title, one line, and the actions on the right. */
export function PageHeader({ title, line, crumbs = [], actions }: {
  title: string; line?: ReactNode; crumbs?: readonly Crumb[]; actions?: ReactNode;
}) {
  return (
    <header className={styles.header}>
      <div className={styles.headerIn}>
        <Breadcrumb items={crumbs} />
        <div className={styles.headerRow}>
          <div className={styles.headerWords}>
            <h1>{title}</h1>
            {line && <p>{line}</p>}
          </div>
          {actions && <div className={styles.actions}>{actions}</div>}
        </div>
      </div>
    </header>
  );
}

/** The whole page under the site header: the page header, tabs if there are any, then boxes one under another. */
export function Page({ header, tabs, children }: { header: ReactNode; tabs?: ReactNode; children: ReactNode }) {
  return <div className={styles.page}>{header}{tabs}<div className={styles.body}>{children}</div></div>;
}

/** Tabs that change the page. `short` is the word on a phone. */
export function PageTabs({ items, current, label }: {
  items: readonly { href: string; label: string; short?: string }[]; current: string; label: string;
}) {
  return (
    <nav aria-label={label} className={styles.tabs}>
      <div>{items.map(item => (
        <Anchor key={item.href} href={item.href} current={item.href === current}>
          {item.short ? <><span className={styles.onWide}>{item.label}</span><span className={styles.onPhone}>{item.short}</span></> : item.label}
        </Anchor>
      ))}</div>
    </nav>
  );
}

/** A framed box with its heading row, body, optional side column and foot line. */
export function Box({ title, line, meta, side, sideWidth = 380, foot, children, level = 2, id, flush = false, caption }: {
  /** Left out only when the page header already names the one box on the page. Give `caption` then. */
  title?: ReactNode;
  line?: ReactNode;
  /** The year or date on the right of the heading, or a picker */
  meta?: ReactNode;
  side?: ReactNode;
  sideWidth?: number;
  foot?: ReactNode;
  children?: ReactNode;
  level?: 2 | 3;
  id?: string;
  /** No padding, for lists and tables that reach the frame */
  flush?: boolean;
  /** Read out in place of a title */
  caption?: string;
}) {
  const own = useId();
  const Heading = level === 2 ? 'h2' : 'h3';
  const headingId = id ? `${id}-title` : `${own}-title`;
  return (
    <section id={id} aria-labelledby={title ? headingId : undefined} aria-label={title ? undefined : caption} className={styles.box}>
      {title && <div className={styles.boxHead}>
        <div><Heading id={headingId} tabIndex={-1}>{title}</Heading>{line && <p>{line}</p>}</div>
        {meta && <div className={styles.boxMeta}>{meta}</div>}
      </div>}
      <div className={styles.boxMain} style={side ? { '--kit-side': `${sideWidth}px` } as React.CSSProperties : undefined} data-side={side ? '' : undefined}>
        <div className={flush ? styles.boxFlush : styles.boxBody}>{children}</div>
        {side && <div className={styles.boxSide}>{side}</div>}
      </div>
      {foot && <div className={styles.boxFoot}>{foot}</div>}
    </section>
  );
}

/* ── Two buttons and one link ── */

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'main' | 'other'; wide?: boolean; ref?: Ref<HTMLButtonElement> };

const buttonClass = (kind: 'main' | 'other', wide: boolean, extra = '') =>
  `${styles.button} ${kind === 'main' ? styles.buttonMain : ''} ${wide ? styles.buttonWide : ''} ${extra}`;

export function Button({ kind = 'other', wide = false, className, type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={buttonClass(kind, wide, className)} {...props} />;
}

export function ButtonLink({ href, kind = 'other', wide = false, newTab, children }: {
  href: string; kind?: 'main' | 'other'; wide?: boolean; newTab?: boolean; children: ReactNode;
}) {
  return <Anchor href={href} newTab={newTab} className={buttonClass(kind, wide)}>{children}</Anchor>;
}

export function TextLink({ href, children, newTab }: { href: string; children: ReactNode; newTab?: boolean }) {
  return <Anchor href={href} newTab={newTab} className={styles.link}>{children}</Anchor>;
}

/** A button that reads as a link, for something that happens on this page. */
export function LinkButton({ className = '', type = 'button', ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type={type} className={`${styles.link} ${styles.linkButton} ${className}`} {...props} />;
}

/* ── Tags ── */

const LEVEL_TONE: Record<Level, Tone> = { serious: 'red', warning: 'amber', note: 'grey' };
export const LEVELS = ['serious', 'warning', 'note'] as const satisfies readonly Level[];

/** How serious, as a filled tag. */
export function LevelTag({ level }: { level: Level }) {
  const word = useKitWords();
  return <span className={`${styles.tag} ${styles[`tag_${level}`]}`}>{word(level)}</span>;
}

export function LevelSwatch({ level }: { level: Level }) {
  return <Swatch tone={LEVEL_TONE[level]} />;
}

/** How serious, as a colored square and a word, with what it means. */
export function LevelLine({ level, why = true }: { level: Level; why?: boolean }) {
  const word = useKitWords();
  return (
    <span className={styles.levelLine}>
      <b className={styles[`text_${level}`]}><LevelSwatch level={level} />{word(level)}</b>
      {why && <span>{word(level === 'serious' ? 'seriousOne' : `${level}Why`)}</span>}
    </span>
  );
}

/** The auditor's verdict in a line of text or a list. `strong` fills it. */
export function VerdictTag({ verdict, strong = false }: { verdict: Verdict; strong?: boolean }) {
  const word = useKitWords();
  return <span className={`${styles.tag} ${styles[`verdict_${verdict}`]} ${strong ? styles.verdictStrong : ''}`}>{word(verdict)}</span>;
}

const VERDICT_STAMP: Record<Verdict, { tone: StampTone; words: KitWord }> = {
  clean: { tone: 'good', words: 'cleanStamp' },
  parts: { tone: 'warning', words: 'partsStamp' },
  wrong: { tone: 'bad', words: 'wrongStamp' },
  unjudged: { tone: 'black', words: 'unjudgedStamp' },
};

export function VerdictStamp({ verdict, size = 'small' }: { verdict: Verdict; size?: 'small' | 'normal' | 'large' }) {
  const word = useKitWords();
  const { tone, words } = VERDICT_STAMP[verdict];
  return <Stamp text={word(words)} tone={tone} size={size} label={word(verdict)} />;
}

/** The stamped file with the right stamp for a verdict. */
export function VerdictFile({ verdict, above, name, year, size }: {
  verdict: Verdict; above?: string; name: string; year: string; size?: 'small' | 'large';
}) {
  const word = useKitWords();
  const { tone, words } = VERDICT_STAMP[verdict];
  return <StampedFile above={above} name={name} year={year} size={size} stamp={word(words)} tone={tone}
    label={`${above ? `${above} ` : ''}${name}, ${year}: ${word(verdict)}`} />;
}

export const VERDICTS = ['clean', 'parts', 'wrong', 'unjudged'] as const satisfies readonly Verdict[];

/** The four verdicts and what each means, with this one marked. */
export function VerdictGuide({ current }: { current?: Verdict }) {
  const word = useKitWords();
  return (
    <dl className={styles.verdicts}>
      {VERDICTS.map(verdict => (
        <div key={verdict} data-current={verdict === current ? '' : undefined} className={verdict === current ? styles[`ink_${verdict}`] : undefined}>
          <dt className={styles[`ink_${verdict}`]}>{word(verdict)}</dt><dd>{word(`${verdict}Why`)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** AuditGava's own letter. A 85 and above, B 70 to 84, C 55 to 69, D 40 to 54, F below 40. */
export function GradeLetter({ letter, size = 'normal' }: { letter: Letter; size?: 'small' | 'normal' | 'large' }) {
  const word = useKitWords();
  return (
    <span role='img' aria-label={`${word('grade', { letter })}, ${word(`letter${letter}`)}`}
      className={`${styles.grade} ${styles[`grade_${letter}`]} ${styles[`grade_${size}`]}`}><span aria-hidden='true'>{letter}</span></span>
  );
}

/** A plain outlined or filled tag, such as "Nine months only" or "Corrected". */
export function Tag({ children, filled = false }: { children: ReactNode; filled?: boolean }) {
  return <span className={`${styles.tag} ${filled ? styles.tagFilled : styles.tag_note}`}>{children}</span>;
}

/* ── Bars and keys ── */

/** A plain bar. `mark` is a line across it, such as a legal limit. The number goes beside it, in the page's own words. */
export function Bar({ percent, tone, label, mark, dashed = false }: {
  percent: number; tone: Tone; label: string; mark?: number; dashed?: boolean;
}) {
  const share = (value: number) => `${Math.min(100, Math.max(0, value)).toFixed(2)}%`;
  return (
    <div role='img' aria-label={label} className={`${styles.bar} ${dashed ? styles.barDashed : ''}`}>
      <i style={{ width: share(percent), background: TONES[tone].fill }} />
      {mark !== undefined && <s style={{ left: share(mark) }} />}
    </div>
  );
}

/** What each color in a picture stands for, with its figure. */
export function Key({ items, spread = false }: {
  items: readonly { label: string; tone?: Tone; dashed?: boolean; value?: string }[];
  /** On a phone, one line each with the figure on the right */
  spread?: boolean;
}) {
  return (
    <ul className={`${styles.key} ${spread ? styles.keySpread : ''}`}>
      {items.map(item => <li key={item.label}><Swatch tone={item.tone} dashed={item.dashed} /><span>{item.label}</span>{item.value && <b>{item.value}</b>}</li>)}
    </ul>
  );
}

export interface YearCount { year: string; serious: number; warning: number; note: number }

/** Findings each year, stacked by how serious. With `onPick`, each year is a button. */
export function FindingYears({ years, current, onPick, height = 134 }: {
  years: readonly YearCount[]; current?: string; onPick?: (year: string) => void; height?: number;
}) {
  const word = useKitWords();
  const total = (year: YearCount) => year.serious + year.warning + year.note;
  const most = Math.max(1, ...years.map(total));
  return (
    <div className={styles.years} data-pick={onPick ? '' : undefined}>
      {years.map(year => {
        const inside = <>
          <b>{total(year)}<span className='sr-only'>{word('yearBar', { serious: year.serious, warning: year.warning, note: year.note })}</span></b>
          {LEVELS.filter(level => year[level] > 0).map(level => (
            <i key={level} aria-hidden='true' style={{ height: Math.max(3, Math.round((year[level] / most) * height)), background: TONES[LEVEL_TONE[level]].fill }} />
          ))}
          <span><span className={styles.onWide}>{year.year}</span><span className={styles.onPhone}>{year.year.slice(2)}</span></span>
        </>;
        // No label of its own: a reader hears what is shown, in the same order.
        return onPick
          ? <button key={year.year} type='button' aria-pressed={year.year === current} data-current={year.year === current ? '' : undefined} onClick={() => onPick(year.year)}>{inside}</button>
          : <div key={year.year} data-current={year.year === current ? '' : undefined}>{inside}</div>;
      })}
    </div>
  );
}

/* ── Controls ── */

/** Two to four choices side by side. */
export function Choices<T extends string>({ options, value, onChange, label }: {
  options: readonly { value: T; label: string }[]; value: T; onChange: (value: T) => void; label: string;
}) {
  return (
    <div role='group' aria-label={label} className={styles.choices}>
      {options.map(option => (
        <button key={option.value} type='button' aria-pressed={option.value === value} onClick={() => onChange(option.value)}>{option.label}</button>
      ))}
    </div>
  );
}

type Control = HTMLInputElement | HTMLSelectElement;

/**
 * What a reader chose or typed before the page was ready. React would put the
 * control back to the page's own value and lose it. The reader's choice is
 * neither that value nor the one the server marked, which can differ when the
 * address asks for something.
 */
function changedEarly(control: Control, value: string): string | null {
  const marked = control instanceof HTMLInputElement ? control.defaultValue
    : (Array.from(control.options).find(option => option.defaultSelected) ?? control.options[0])?.value;
  return control.value !== value && control.value !== marked ? control.value : null;
}

/**
 * Hands on what the reader did early, once the page is ready. Give the result to
 * the control as its ref. It is not looked up by its id, because on a slow start
 * React's id can differ from the one the server printed.
 */
export function useEarlyChange<T extends Control>(value: string, onChange: (value: string) => void) {
  const control = useRef<T>(null);
  const change = useRef(onChange);
  useEffect(() => { change.current = onChange; });
  const early = useRef<string | null>(null);
  // As soon as React has the control, and before it writes its own value into it.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only the page's first value counts
  useLayoutEffect(() => { if (control.current) early.current = changedEarly(control.current, value); }, []);
  useEffect(() => {
    if (early.current === null) return;
    // After the page's own start, so a choice that opens another page can.
    const wait = setTimeout(() => { change.current(early.current!); early.current = null; });
    return () => clearTimeout(wait);
  }, []);
  return control;
}

export function Picker({ label, options, value, onChange, wide = false }: {
  /** Read out to screen readers. The chosen option is what shows. */
  label: string;
  options: readonly { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  wide?: boolean;
}) {
  const control = useEarlyChange<HTMLSelectElement>(value, onChange);
  // The browser's own memory of an earlier visit is not a choice, so it is off.
  return (
    <select ref={control} autoComplete='off' aria-label={label} value={value} onChange={event => onChange(event.target.value)} className={`${styles.picker} ${wide ? styles.buttonWide : ''}`}>
      {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  );
}

export function SearchField({ label, value, onChange, placeholder = label, ...props }: {
  label: string; value: string; onChange: (value: string) => void; placeholder?: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'placeholder' | 'type'>) {
  const control = useEarlyChange<HTMLInputElement>(value, onChange);
  return (
    <label className={styles.search}>
      <svg width='20' height='20' viewBox='0 0 20 20' fill='none' stroke='currentColor' strokeWidth='2' aria-hidden='true'><circle cx='8.5' cy='8.5' r='6' /><path d='M13 13l5 5' /></svg>
      <input ref={control} type='search' autoComplete='off' {...props} aria-label={label} placeholder={placeholder} value={value} onChange={event => onChange(event.target.value)} />
    </label>
  );
}

/** A labeled field in a form. The label is tied to the field. */
export function Field({ label, hint, error, ...props }: { label: string; hint?: string; error?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const own = useId();
  const id = props.id ?? own;
  const about = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <input {...props} id={id} aria-describedby={about} aria-invalid={error ? true : undefined} />
      {hint && <p id={`${id}-hint`}>{hint}</p>}
      {error && <p id={`${id}-error`} className={styles.text_serious}>{error}</p>}
    </div>
  );
}

/* ── Where a figure comes from ── */

export interface SourceProps {
  /** Who published it, such as "Controller of Budget" */
  publisher: string;
  /** 43, "685 to 687" */
  page?: number | string | null;
  /** The date, year or table */
  detail?: string;
  /** Opens the report. With no address the line is plain text. */
  href?: string | null;
}

/** The same source line everywhere: who published it, the page and the date. */
export function SourceLine({ publisher, page, detail, href }: SourceProps) {
  const word = useKitWords();
  const text = [publisher, page != null && page !== '' ? word('pageShort', { page }) : null, detail].filter(Boolean).join(', ');
  return (
    <span className={styles.source}>
      {href ? <Anchor href={href}>{text}{outside(href) && <span className='sr-only'>, {word('newTab')}</span>}</Anchor> : <span>{text}</span>}
    </span>
  );
}

/** Several source lines in a row. */
export function Sources({ items }: { items: readonly SourceProps[] }) {
  return <div className={styles.sources}>{items.map(item => <SourceLine key={`${item.publisher}${item.page ?? ''}${item.detail ?? ''}`} {...item} />)}</div>;
}

/** "What we don't have yet", at the end of a page. */
export function Gaps({ items, title }: { items: readonly { what: string; why: string }[]; title?: string }) {
  const word = useKitWords();
  if (!items.length) return null;
  return (
    <section className={styles.gaps}>
      <h2>{title ?? word('missing')}</h2>
      <dl>{items.map(({ what, why }) => <div key={what}><dt>{what}</dt><dd>{why}</dd></div>)}</dl>
    </section>
  );
}
