'use client';

import Link from 'next/link';
import { notFound, useParams } from 'next/navigation';
import { useState } from 'react';
import { AdminPage, Empty, Icon, LoadingShape, NoServer, Row, Rows, StateMark, markOf, type Night, type NightSource } from '@/components/admin/kit';
import { Box, Button, ButtonLink } from '@/components/kit';
import { clock, nightDate, useNight } from '@/lib/admin/nights';
import { capital, ended, inWords, missed, notLoaded, statusOf, stoppedAtLimit, switchedOff, useRecords, whatHappenedNext } from '@/lib/admin/sources';
import { sourceLabel } from '@/lib/admin/sourceLabels';
import { Out, UNKNOWN } from '../../parts';
import { Records } from '../../Record';
import styles from '../../data.module.css';

const DAY = 86_400_000, MINUTE = 60_000;
const beside = (night: string, days: number) => new Date(Date.parse(`${night}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
/** When a night is due, before the server has said so: 2 in the morning, UTC. Its own answer replaces this. */
const guess = (night: string) => `${night}T02:00:00Z`;
/** "28 Dec" */
const short = (due: string) => nightDate(due).replace(/([A-Z][a-z]{2})[a-z]*$/, '$1');

/** "from 8:10 to 9:00 pm" */
function fromTo(start: string, end: string): string {
  const [from, to] = [clock(start), clock(end)];
  return `from ${from.slice(-2) === to.slice(-2) ? from.slice(0, -3) : from} to ${to}`;
}

function nightLine(night: Night): string {
  const { sources_loaded: loaded, sources_total: total, started_at: start, finished_at: end } = night;
  if (night.state === 'not_started') return 'It didn’t start.';
  if (night.state === 'due') return `It is due at ${clock(night.due_at)}.`;
  if (night.state === 'running') return `${loaded} of ${total} sources loaded so far.`;
  return `${loaded} of ${total} sources loaded${start && end ? `, ${fromTo(start, end)}` : ''}.`;
}

/* ── Who was read, and when ── */

/** The words on or beside a bar. Nothing for one that loaded. */
function barWords(row: NightSource): string | null {
  if (row.state === 'loaded' || row.state === null) return null;
  if (row.state === 'not_started') return 'didn’t start';
  if (row.state === 'switched_off') return 'switched off';
  if (row.state === 'cut_off') return 'ran out of time';
  if (stoppedAtLimit(row) && row.minutes !== null) return `${Math.round(row.minutes)} min, stopped`;
  return row.state === 'no_answer' ? 'no answer' : 'failed';
}

function TimeLine({ night }: { night: Night }) {
  const rows = night.sources.filter(row => row.state !== null);
  const times = rows.flatMap(row => [row.started_at, row.finished_at]).filter(time => time !== null).map(Date.parse);
  const first = Math.min(...times), last = Math.max(...times);
  const step = ([10, 20, 30, 60].find(minutes => (last - first) / (minutes * MINUTE) <= 7) ?? 120) * MINUTE;
  const start = Math.floor(first / step) * step;
  // One that ends seconds after a mark doesn't need another ten minutes drawn.
  const end = Math.max(start + step, Math.ceil((last - MINUTE) / step) * step);
  const at = (time: number) => ((time - start) / (end - start)) * 100;
  const ticks = Array.from({ length: Math.round((end - start) / step) + 1 }, (_, i) => start + i * step);
  return (
    <div className={styles.timeLine}>
      <ol>
        {rows.map(row => {
          const words = barWords(row), off = row.state === 'switched_off', wrong = row.state !== 'loaded' && !off;
          const from = row.started_at && at(Date.parse(row.started_at)), to = row.finished_at && at(Date.parse(row.finished_at));
          const drawn = typeof from === 'number' && typeof to === 'number';
          const wide = drawn && to - from >= 19;
          return (
            <li key={row.source} data-wrong={wrong || undefined}>
              <span className={styles.who}>{sourceLabel(row.source)}{words && <span className={styles.phoneWords}> · {row.state === 'not_started' || off ? words : row.state === 'no_answer' ? 'no answer' : 'failed'}</span>}
                <span className='sr-only'>{drawn ? `, ${fromTo(row.started_at!, row.finished_at!)}, ${words ?? 'loaded'}` : `, ${words}`}</span>
              </span>
              <span aria-hidden='true' className={styles.lane}>
                {drawn && <i data-mark={markOf(row.state!)} style={{ left: `${from}%`, width: `${Math.max(0, to - from)}%` }}>{wide && words}</i>}
                {words && !wide && <b data-mark={markOf(row.state!)} style={!drawn ? { left: 0 } : from > 35 ? { right: `${100 - from}%` } : { left: `${to}%` }}>{words}</b>}
              </span>
            </li>
          );
        })}
      </ol>
      <div aria-hidden='true' className={styles.ticks}>
        {ticks.map(tick => <span key={tick} style={{ left: `${at(tick)}%` }}><small>{clock(new Date(tick).toISOString()).slice(0, -3)}</small></span>)}
      </div>
    </div>
  );
}

/** "Two slow reads used 20 minutes of it." */
function slowReads(rows: readonly NightSource[]): string {
  const slow = rows.filter(stoppedAtLimit), minutes = Math.round(slow.reduce((sum, row) => sum + (row.minutes ?? 0), 0));
  return `The load has a set amount of time.${slow.length && minutes ? ` ${capital(inWords(slow.length))} slow read${slow.length === 1 ? '' : 's'} used ${minutes} minutes of it.` : ''}`;
}

/* ── What came of it ── */

function NotLoaded({ rows, off }: { rows: readonly NightSource[]; off: readonly NightSource[] }) {
  if (!rows.length && !off.length) return <Box title='What didn’t load'><Empty heading='Everything loaded' /></Box>;
  return (
    <Box title='What didn’t load'>
      <Rows>
        {[...rows, ...off].map(row => {
          const href = `/admin/data/sources/${row.source}`, name = sourceLabel(row.source);
          return (
            <Row key={row.source} start={<StateMark mark={markOf(row.state!)} size={18} />} note={row.reason?.text ?? UNKNOWN}
              title={<><span className={styles.onWide}>{name}</span><Link href={href} className={styles.wholeRow}>{name}</Link></>}>
              <span className={styles.onWide}><ButtonLink href={href}>Open<span className='sr-only'> {name}</span></ButtonLink></span>
            </Row>
          );
        })}
      </Rows>
    </Box>
  );
}

function readersSaw(night: Night, rows: readonly NightSource[]): string {
  const old = rows.length === 0 ? '' : rows.length === night.sources_total ? 'The figures we already had.'
    : `The figures we already had for ${rows.length === 1 ? 'that one' : `those ${inWords(rows.length)}`}.`;
  const pages = night.pages_refreshed === null ? 'We can’t tell right now whether the pages were refreshed.'
    : !night.pages_refreshed ? `The pages weren’t refreshed that night, so ${rows.length ? 'the rest' : 'they'} could be up to a day behind.`
      : rows.length ? '' : 'The pages were refreshed that night.';
  return [old, pages].filter(Boolean).join(' ');
}

function FullRecord({ night, kept }: { night: Night; kept: boolean }) {
  const [open, setOpen] = useState(false);
  if (!kept && !night.record_url) return null;
  return (
    <Box title='The full record'>
      <div className={styles.fullRecord}>
        <p>For when you need to dig.</p>
        <div className={styles.buttons}>
          {kept && <Button aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide the record' : 'Show the record'}</Button>}
          {night.record_url && <Out href={night.record_url}>Open on GitHub</Out>}
        </div>
      </div>
      {open && <NightRecords night={night.night} />}
    </Box>
  );
}
function NightRecords({ night }: { night: string }) {
  const { data, error, isFetching, refetch } = useRecords(night);
  if (data) return <Records records={data} />;
  return error ? <NoServer unknown='what the record says' onRetry={() => void refetch()} retrying={isFetching} /> : <LoadingShape />;
}

function OneNight({ night, next }: { night: Night; next: Night | undefined }) {
  const over = ended(night), began = night.sources.some(row => row.started_at !== null);
  if (!began) {
    const waiting = night.state === 'due' || night.state === 'running';
    return <>
      {waiting ? <Box title='Who was read, and when'>Nothing has been read yet.</Box>
        : <Box title='The load didn’t start'>{night.reason?.text ?? `${UNKNOWN} why.`}</Box>}
      {!waiting && <Box title='What readers saw'>The figures we already had.</Box>}
      <FullRecord night={night} kept={false} />
    </>;
  }
  const rows = notLoaded(night), off = switchedOff(night);
  const after = over && next ? whatHappenedNext(rows, next, nightDate(next.due_at)) : null;
  return <>
    <div className={styles.twoBoxes}>
      <Box title='Who was read, and when' line={slowReads(rows.filter(missed))}><TimeLine night={night} /></Box>
      {over || rows.length ? <NotLoaded rows={rows} off={off} /> : <Box title='What didn’t load'>It is still going.</Box>}
    </div>
    {over && <div className={after ? styles.twoBoxes : undefined}>
      <Box title='What readers saw'><p className={styles.narrow}>{readersSaw(night, rows)}</p></Box>
      {after && <Box title='What happened next'>{after}</Box>}
    </div>}
    <FullRecord night={night} kept />
  </>;
}

export default function Page() {
  const { night } = useParams<{ night: string }>();
  const real = /^\d{4}-\d{2}-\d{2}$/.test(night) && !Number.isNaN(Date.parse(night)) && new Date(night).toISOString().startsWith(night);
  if (!real) notFound();
  return <NightPage night={night} />;
}

function NightPage({ night }: { night: string }) {
  const { data, error, isFetching, refetch } = useNight(night);
  const earlier = useNight(beside(night, -1)), later = useNight(beside(night, 1));
  const status = statusOf(error);
  if (status === 404 || status === 422) notFound();
  const [now] = useState(() => Date.now());
  const due = (at: number, answer: Night | undefined) => answer?.due_at ?? guess(beside(night, at));
  const back = due(-1, earlier.data), on = due(1, later.data);
  return (
    <AdminPage at='/admin/data/nights/[night]' title={`The night of ${nightDate(data?.due_at ?? guess(night))}`}
      // A space holds the line's place, so nothing moves when it arrives.
      line={data ? nightLine(data) : '\u00a0'}
      actions={<>
        {statusOf(earlier.error) !== 404 && <ButtonLink href={`/admin/data/nights/${beside(night, -1)}`}><Icon name='prev' size={16} />{short(back)}</ButtonLink>}
        {Date.parse(on) <= now && statusOf(later.error) !== 404 && <ButtonLink href={`/admin/data/nights/${beside(night, 1)}`}>{short(on)}<Icon name='next' size={16} /></ButtonLink>}
      </>}>
      {data ? <OneNight key={data.night} night={data} next={later.data} /> : (
        <Box key='waiting' caption='This page'>
          {error ? <NoServer unknown='how that night went' onRetry={() => void refetch()} retrying={isFetching} /> : <LoadingShape lines={9} />}
        </Box>
      )}
    </AdminPage>
  );
}
