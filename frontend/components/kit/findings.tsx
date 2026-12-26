'use client';

import { Fragment, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { kesAmount, reportHref, shortAmount } from './format';
import { wavePath } from './geometry';
import { Button, Key, LEVELS, LevelLine, LevelSwatch, LevelTag, Picker, SearchField, SourceLine, type Level } from './parts';
import { TornNote } from './pictures';
import { PART_TONES, TONES, type Tone } from './tones';
import { useKitWords } from './useKitWords';
import type { KitWord } from './words';
import styles from './findings.module.css';
import kit from './kit.module.css';

export type SecondLabel = 'The rule' | 'What the auditor concluded' | 'Also in this finding';

export interface PlainFinding {
  title: string;
  happened: string;
  second: { label: SecondLabel; text: string } | null;
  answer: string | null;
  /** The key part of `text`, word for word, to mark */
  quote: string | null;
  amount_label: string | null;
  parts: { label: string; kes: number; wrong: boolean }[] | null;
}

/** One finding, as the server sends it. See `_files.md`, "A finding". */
export interface Finding {
  key: string;
  level: Level;
  year: string;
  scope: 'county' | 'national';
  county: string | null;
  group: string | null;
  office: string;
  heading: string;
  text: string;
  plain: PlainFinding | null;
  amount: { kes: number; label: string } | null;
  /** Null means not known, so nothing is said */
  raised_before: boolean | null;
  report: { title: string; page: number | null; url: string | null; url_absent_reason?: string | null; copy_url: string | null; size_mb: number | null };
}

const SECOND: Record<SecondLabel, KitWord> = {
  'The rule': 'ruleLabel',
  'What the auditor concluded': 'concludedLabel',
  'Also in this finding': 'alsoLabel',
};

export const findingTitle = (finding: Finding) => finding.plain?.title || finding.heading;
const size = (finding: Finding) => finding.amount?.kes ?? -1;

/** Biggest amounts first. Findings with no single amount come last, in the report's order. */
export function biggestFirst(findings: readonly Finding[]): Finding[] {
  return findings.map((finding, i) => ({ finding, i })).sort((a, b) => size(b.finding) - size(a.finding) || a.i - b.i).map(({ finding }) => finding);
}

/** The paragraph number, which is the last part of the key. */
export function paragraphNumber(finding: Pick<Finding, 'key'>): string | null {
  return /:p\d+:(\d[\w.-]*)$/.exec(finding.key)?.[1] ?? null;
}

/** Splits the auditor's words around the quote. Line breaks and double spaces don't count as a difference. */
export function markQuote(text: string, quote: string | null | undefined): { before: string; marked: string; after: string } | null {
  const words = quote?.trim().split(/\s+/).filter(Boolean);
  if (!words?.length) return null;
  const match = new RegExp(words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['’‘]/g, "['’‘]")).join('\\s+')).exec(text);
  return match && { before: text.slice(0, match.index), marked: match[0], after: text.slice(match.index + match[0].length) };
}

const fold = (words: string) => words.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'").toLowerCase();

export function matchesWords(finding: Finding, words: string) {
  const wanted = fold(words).split(/\s+/).filter(Boolean);
  if (!wanted.length) return true;
  const said = fold([finding.plain?.title, finding.plain?.happened, finding.heading, finding.text, finding.office].filter(Boolean).join(' '));
  return wanted.every(word => said.includes(word));
}

/* ── One finding, opened ── */

function PartsBar({ parts }: { parts: NonNullable<PlainFinding['parts']> }) {
  const shown = parts.filter(part => part.kes > 0).slice(0, 4);
  if (shown.length < 2) return null;
  let next = 0;
  const pieces = shown.map(part => ({ ...part, text: shortAmount(part.kes)!, tone: (part.wrong ? 'red' : PART_TONES[next++]) as Tone }));
  return (
    <div className={styles.parts}>
      <TornNote label={pieces.map(piece => `${piece.label}, KES ${piece.text}`).join('. ')}
        pieces={pieces.map(piece => ({ share: piece.kes, text: piece.text, tone: piece.tone }))}
        wide={{ width: 776, height: 64 }} phone={{ width: 326, height: 52 }} big={26} />
      <Key spread items={pieces.map(piece => ({ label: piece.label, tone: piece.tone, value: piece.text }))} />
    </div>
  );
}

/** One amount that grew: a bar for each step, on one scale, never parts of a whole. Only the last, what is owed now, is red. */
export function GrowingBars({ steps, label }: { steps: readonly { label: string; kes: number }[]; label: string }) {
  const most = Math.max(...steps.map(({ kes }) => kes));
  return (
    <figure className={styles.growing}>
      <figcaption className='sr-only'>{label}</figcaption>
      <ul>
        {steps.map((step, i) => (
          <li key={step.label}>
            <span>{step.label}</span>
            <b><span className='sr-only'>KES </span>{shortAmount(step.kes)}</b>
            <div aria-hidden='true'>
              <i style={{ width: `${((step.kes / most) * 100).toFixed(2)}%`, background: TONES[i === steps.length - 1 ? 'red' : 'greenMid'].fill }}>
                <svg width='800' height='26' focusable='false'><path d={wavePath(800, 26)} fill='none' stroke='#fff' strokeOpacity='.2' /></svg>
              </i>
            </div>
          </li>
        ))}
      </ul>
    </figure>
  );
}

/** A longer paragraph never shows whole at first. */
const LONG = 1500;
const LONG_ON_PHONE = 400;
/** A full stop after one of these doesn't end a sentence: "No. 45", "Mr. ", "ii. ". */
const SHORT_FORM = /(?:^|[\s(])(?:nos?|ref|kshs?|mrs?|ms|dr|eng|hon|prof|ltd|co|[a-z]|[ivx]+|[\d.]*\d)\.$/i;

/** The first two sentences, or three when they are short. Never more than 600 characters, for a table with no sentences. */
function firstSentences(text: string) {
  let end = 0, count = 0;
  for (const { index } of Array.from(text.matchAll(/[.!?](?=\s+["“(A-Z])/g))) {
    if (SHORT_FORM.test(text.slice(Math.max(0, index - 12), index + 1)) && !/\b\d{4}\.$/.test(text.slice(0, index + 1))) continue;
    end = index + 1;
    if (++count === 3 || (count === 2 && end >= 200)) break;
  }
  if (count < 2) end = text.length;
  return end <= 600 ? end : text.lastIndexOf(' ', 600);
}

/** The auditor's own words on the page they come from, with the button that opens it. */
export function ReportPage({ finding, noReport, briefOnPhone = false }: {
  finding: Finding;
  /** Said when there is no address for the report */
  noReport?: ReactNode;
  /** On a phone, also shortens a paragraph over 400 characters. Without it, only one over 1,500 is short at first. */
  briefOnPhone?: boolean;
}) {
  const word = useKitWords();
  const { page, size_mb: megabytes } = finding.report;
  const href = reportHref(finding.report.copy_url ?? finding.report.url, page);
  const number = paragraphNumber(finding);
  const quote = markQuote(finding.text, finding.plain?.quote);
  const [all, setAll] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const { length } = finding.text;
  const size = length > LONG ? 'always' : briefOnPhone && length > LONG_ON_PHONE ? 'phone' : undefined;
  const end = quote || !size ? length : firstSentences(finding.text);
  const before = quote?.before ?? '', shown = quote?.marked ?? finding.text.slice(0, end), after = quote?.after ?? finding.text.slice(end);
  const more = (text: string) => (/[a-z0-9]/i.test(text) ? '' : undefined);
  const brief = more(before + after) === '' ? size : undefined;
  // Closing a long paragraph would leave the reader far below it, so the short words come back into view.
  const change = () => {
    flushSync(() => setAll(!all));
    if (all) body.current?.scrollIntoView?.({ block: 'nearest' });
  };
  const numbered = number && !finding.text.trimStart().startsWith(number);
  return (
    <div className={styles.paper}>
      <div className={styles.paperHead}>
        <span>{word('auditorReport', { year: finding.year })}</span>
        {page != null && <span>{word('page', { page })}</span>}
      </div>
      <div ref={body} className={styles.paperBody} data-brief={brief} data-open={brief && all ? '' : undefined}>
        <p><b>{finding.office}</b></p>
        <blockquote lang='en'>
          {numbered && <span className={styles.number}>{number}. </span>}
          <span className={styles.rest}>{before}</span>
          <span className={styles.lead} data-before={more(before)} data-after={more(after)}>{quote ? <mark>{shown}</mark> : shown}</span>
          <span className={styles.rest}>{after}</span>
        </blockquote>
        {brief && <Button aria-expanded={all} onClick={change}>{word(all ? 'lessParagraph' : 'wholeParagraph')}</Button>}
      </div>
      {(href || noReport) && <div className={styles.paperFoot}>
        {href ? <>
          <a href={href} target='_blank' rel='noopener noreferrer' className={`${kit.button} ${kit.buttonMain}`}>
            {page != null ? word('openPage', { page }) : finding.report.title}
            <svg width='14' height='14' viewBox='0 0 14 14' fill='none' stroke='currentColor' strokeWidth='1.8' aria-hidden='true'><path d='M5 2H2v10h10V9M8 2h4v4M12 2L6.5 7.5' /></svg>
            <span className='sr-only'>, {word('newTab')}</span>
          </a>
          {megabytes != null && <span className={kit.small}>{word('pdf', { size: Math.max(1, Math.round(megabytes)) })}</span>}
        </> : <span>{noReport}</span>}
      </div>}
    </div>
  );
}

export function OpenFinding({ finding, showLevel = true, noReport, phoneTitle = true, headingId, picture, briefOnPhone }: {
  finding: Finding; showLevel?: boolean; noReport?: ReactNode;
  /** The page's own picture of the figures, when the finding has no parts to draw */
  picture?: ReactNode;
  /** On a phone, the auditor's marked words first, with a button for the whole paragraph */
  briefOnPhone?: boolean;
  /** Off when the title and amount are already in the row above, on a phone */
  phoneTitle?: boolean;
  headingId?: string;
}) {
  const word = useKitWords();
  const { plain, amount } = finding;
  const county = finding.scope === 'county';
  return (
    <article className={styles.open} aria-labelledby={headingId}>
      <div className={`${styles.openHead} ${phoneTitle ? '' : styles.quietOnPhone}`}>
        <div>
          <h3 id={headingId}>{findingTitle(finding)}</h3>
          {(showLevel || finding.raised_before) && <div className={styles.chips}>
            {showLevel && <LevelLine level={finding.level} />}
            {finding.raised_before && <span className={styles.again}>
              <svg width='13' height='13' viewBox='0 0 14 14' fill='none' stroke='currentColor' strokeWidth='1.8' aria-hidden='true'><path d='M12 7a5 5 0 1 1-1.6-3.7M12 1.5V4.5H9' /></svg>
              {word('raisedLastYear')}
            </span>}
          </div>}
        </div>
        {amount && <p className={styles.openAmount}><b>{kesAmount(amount.kes)}</b><span>{plain?.amount_label || amount.label}</span></p>}
      </div>
      {plain?.parts ? <PartsBar parts={plain.parts} /> : picture}
      {plain && <dl className={styles.facts}>
        <div><dt>{word('whatHappened')}</dt><dd>{plain.happened}</dd></div>
        {plain.second && <div><dt>{word(SECOND[plain.second.label])}</dt><dd>{plain.second.text}</dd></div>}
        <div><dt>{word(county ? 'countyAnswer' : 'ministryAnswer')}</dt><dd>{plain.answer || word(county ? 'noCountyAnswer' : 'noMinistryAnswer')}</dd></div>
      </dl>}
      <ReportPage key={finding.key} finding={finding} noReport={noReport} briefOnPhone={briefOnPhone} />
    </article>
  );
}

/** One finding as a small card: how serious, whose, the title, the auditor's words, the amount and the source. */
export function FindingCard({ finding, showYear = false, action }: { finding: Finding; showYear?: boolean; action?: ReactNode }) {
  const word = useKitWords();
  const { amount, plain, report } = finding;
  return (
    <article className={styles.card}>
      <p className={styles.cardWho}><LevelTag level={finding.level} /><span>{finding.office}</span>{showYear && <span>{finding.year}</span>}</p>
      <h3>{findingTitle(finding)}</h3>
      {plain?.quote ? <blockquote lang='en'>“{plain.quote}”</blockquote> : <blockquote lang='en' className={styles.cardCut}>{finding.text}</blockquote>}
      <div className={styles.cardFoot}>
        {amount ? <span className={styles.cardAmount}>{plain?.amount_label || amount.label}<b>{kesAmount(amount.kes)}</b></span> : action}
        <SourceLine publisher={word('auditor')} page={report.page} href={reportHref(report.copy_url ?? report.url, report.page)} />
      </div>
      {amount && action}
    </article>
  );
}

/* ── The list ── */

type Show = 'all' | Level;
type Group = { id: string; name: ReactNode; line?: string; level?: Level; all: string; items: Finding[] };

const MANY: Record<Level, { name: KitWord; why: KitWord; all: KitWord }> = {
  serious: { name: 'seriousMany', why: 'seriousWhy', all: 'seeAllSerious' },
  warning: { name: 'warningMany', why: 'warningWhy', all: 'seeAllWarnings' },
  note: { name: 'noteMany', why: 'noteWhy', all: 'seeAllNotes' },
};
const FEW = 3;
const FIRST = 9;
const STEP = 20;

export interface FindingsListProps {
  /** Every finding for the chosen year. The list searches, counts and sorts them itself. */
  findings: readonly Finding[];
  title: string;
  /** Under the title. Left out, it says how to use the list. */
  line?: ReactNode;
  /** On the right of the title when there are no pickers, such as the office and year */
  meta?: ReactNode;
  /** 'level' for a county, 'office' for a group of offices, 'none' for one office */
  group?: 'level' | 'office' | 'none';
  /** Tabs for All, Serious, Warnings and Notes. On when grouped by level. */
  tabs?: boolean;
  search?: boolean;
  years?: { options: readonly { value: string; label: string }[]; value: string; onChange: (year: string) => void };
  offices?: { options: readonly { value: string; label: string }[]; value: string; onChange: (office: string) => void };
  /** The open finding, when the page keeps it in its address */
  open?: string | null;
  onOpen?: (key: string | null) => void;
  /** Starts on this tab */
  level?: Show;
  foot?: ReactNode;
  /** Said under the auditor's words when the report has no address */
  noReport?: (finding: Finding) => ReactNode;
  /** Said when there are no findings at all, such as a year with no report */
  empty?: ReactNode;
  /** Added after a row's amount label */
  rowNote?: (finding: Finding) => string | null | undefined;
  /** A picture of an open finding's figures, for one that has no parts */
  picture?: (finding: Finding) => ReactNode;
  /** On a phone, the auditor's marked words first, with a button for the whole paragraph */
  briefOnPhone?: boolean;
  id?: string;
}

/** What the auditor found: the list on the left, the open finding on the right. On a phone it opens under its row. */
export function FindingsList({
  findings, title, line, meta, group = 'level', tabs = group === 'level', search = false, years, offices,
  open, onOpen, level = 'all', foot, noReport, rowNote, empty, picture, briefOnPhone, id,
}: FindingsListProps) {
  const word = useKitWords();
  const own = useId();
  const [words, setWords] = useState('');
  const [show, setShow] = useState<Show>(level);
  const [office, setOffice] = useState<string | null>(null);
  const [limit, setLimit] = useState(FIRST);
  const [picked, setPicked] = useState<string | null | undefined>(open);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => { setShow(level); }, [level]);
  useEffect(() => { if (open !== undefined) setPicked(open); }, [open]);
  useEffect(() => { setLimit(FIRST); }, [words, show, office, findings]);
  useEffect(() => { setOffice(null); }, [findings]);

  const sorted = useMemo(() => biggestFirst(findings), [findings]);
  const found = useMemo(() => sorted.filter(finding => matchesWords(finding, words)), [sorted, words]);
  const count = (which: Show) => which === 'all' ? found.length : found.filter(finding => finding.level === which).length;

  // Grouped only while nothing narrower is chosen. After that it is one long list.
  const narrowed = show !== 'all' || office !== null;
  const matching = found.filter(finding => (show === 'all' || finding.level === show) && (office === null || finding.office === office));
  const groups: Group[] = group === 'level' && show === 'all'
    ? LEVELS.map(which => {
      const items = found.filter(finding => finding.level === which);
      return { id: which, level: which, name: word(MANY[which].name), line: word(MANY[which].why), all: word(MANY[which].all, { count: items.length }), items };
    }).filter(({ items }) => items.length)
    : group === 'office' && !narrowed
      ? Array.from(new Set(found.map(finding => finding.office))).map(name => {
        const items = found.filter(finding => finding.office === name);
        return { id: name, name, all: word('showMore', { count: items.length - FEW }), items };
      })
      : [];
  const rows = groups.length ? groups.flatMap(({ items }) => items.length > FEW + 1 ? items.slice(0, FEW) : items) : matching.slice(0, matching.length === limit + 1 ? limit + 1 : limit);
  // A finding opened from the page's address may sit past "See all", so it still shows.
  const linked = picked ? matching.find(finding => finding.key === picked) : undefined;
  const chosen = picked === null ? undefined : linked ?? rows[0];
  const extra = chosen && !rows.includes(chosen) ? chosen : undefined;

  function pick(finding: Finding) {
    const phone = window.matchMedia?.('(max-width: 700px)').matches ?? false;
    const next = phone && finding.key === chosen?.key ? null : finding.key;
    setPicked(next);
    onOpen?.(next);
    if (phone && next) requestAnimationFrame(() => {
      list.current?.querySelector('[aria-expanded="true"]')?.scrollIntoView?.({ block: 'nearest' });
    });
  }

  const row = (finding: Finding) => {
    const on = finding.key === chosen?.key;
    const under = [
      finding.amount ? finding.plain?.amount_label || finding.amount.label : word('noAmount'),
      finding.raised_before && word('alsoLastYear'),
      finding.scope === 'county' && /^county assembly/i.test(finding.office) && word('assembly'), rowNote?.(finding),
    ].filter(Boolean).join(', ');
    return (
      <Fragment key={finding.key}>
        <button type='button' className={styles.row} aria-expanded={on} aria-controls={on ? `${own}-open` : undefined} onClick={() => pick(finding)}>
          <span className={styles.rowTitle}>{findingTitle(finding)}</span>
          {finding.amount && <span className={styles.rowAmount}>{kesAmount(finding.amount.kes)}</span>}
          <span className={styles.rowUnder}>{under}</span>
        </button>
        {on && <div id={`${own}-open`} className={styles.detail}>
          <div aria-live='polite'><OpenFinding finding={finding} showLevel={group === 'level'} phoneTitle={false} noReport={noReport?.(finding)} picture={picture?.(finding)} briefOnPhone={briefOnPhone} headingId={`${own}-finding`} /></div>
        </div>}
      </Fragment>
    );
  };

  const cells: ReactNode[] = [];
  if (extra) cells.push(row(extra));
  if (groups.length) {
    for (const part of groups) {
      const cut = part.items.length > FEW + 1;
      cells.push(
        <div key={part.id} className={styles.band}>
          <h3>{part.level && <LevelSwatch level={part.level} />}{part.name}<b className={part.level && kit[`text_${part.level}`]}>{part.items.length}</b></h3>
          {part.line && <p>{part.line}</p>}
        </div>,
        ...(cut ? part.items.slice(0, FEW) : part.items).filter(finding => finding !== extra).map(row),
      );
      if (cut) cells.push(<div key={`${part.id}-all`} className={styles.more}>
        <Button wide onClick={() => { if (part.level) setShow(part.level); else setOffice(part.id); }}>{part.all}</Button>
      </div>);
    }
  } else {
    if (office !== null) cells.push(<div key='office' className={styles.band}><h3>{office}<b>{matching.length}</b></h3>
      <button type='button' className={`${kit.link} ${kit.linkButton}`} onClick={() => setOffice(null)}>{word('all')}</button></div>);
    cells.push(...rows.filter(finding => finding !== extra).map(row));
    const left = matching.length - rows.length;
    if (left > 0) cells.push(<div key='more' className={styles.more}>
      <Button wide onClick={() => setLimit(rows.length + STEP)}>{word('showMore', { count: Math.min(left, STEP) })}</Button>
    </div>);
  }

  const controls = search || years || offices;
  return (
    <section id={id} aria-labelledby={`${own}-title`} className={kit.box}>
      {tabs && <div role='group' aria-label={word('howSerious')} className={styles.tabs}>
        {(['all', ...LEVELS] as const).map(which => (
          <button key={which} type='button' aria-pressed={show === which} onClick={() => setShow(which)}>
            <span>{which !== 'all' && <LevelSwatch level={which} />}{word(which === 'all' ? 'all' : MANY[which].name)}</span>
            <b className={which === 'all' ? undefined : kit[`text_${which}`]}>{count(which)}</b>
          </button>
        ))}
      </div>}
      <div className={`${kit.boxHead} ${controls ? styles.head : ''}`}>
        <div><h2 id={`${own}-title`} tabIndex={-1}>{title}</h2>{(line || findings.length > 0) && <p>{line ?? word('pickOne')}</p>}</div>
        {controls ? <div className={styles.controls}>
          {search && <SearchField label={word('search', { count: findings.length })} value={words} onChange={setWords} />}
          {years && <Picker label={word('year')} {...years} />}
          {offices && <Picker label={word('office')} {...offices} />}
        </div> : meta && <div className={kit.boxMeta}>{meta}</div>}
      </div>
      {matching.length ? (
        <div ref={list} className={styles.split} style={{ gridTemplateRows: `repeat(${cells.length}, max-content) 1fr` }}>{cells}</div>
      ) : <p role='status' className={styles.none}>{findings.length ? word('noMatch') : empty}</p>}
      {foot && <div className={kit.boxFoot}>{foot}</div>}
    </section>
  );
}
