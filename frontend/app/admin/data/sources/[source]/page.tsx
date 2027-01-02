'use client';

import { notFound, useParams } from 'next/navigation';
import { Fragment, type ReactNode } from 'react';
import { AdminPage, Empty, Facts, LoadingShape, MarkKey, NoServer, Row, Rows, StateMark, Switch, markOf, marksOf, type Night, type NightSource } from '@/components/admin/kit';
import { Box, ButtonLink, SourceLine } from '@/components/kit';
import { clock, nightDate, nightDay, useNights } from '@/lib/admin/nights';
import { takesFile, useReports, type Reports } from '@/lib/admin/reports';
import { useNightSwitch, useRunPlace, whyRefused, type Nightly as Switched } from '@/lib/admin/runs';
import { ended, isNightly, isOurs, isSource, publicPage, saidOf, sourceLine, useSource, type SourceAnswer } from '@/lib/admin/sources';
import { sourceLabel } from '@/lib/admin/sourceLabels';
import { Out, UNKNOWN } from '../../parts';
import { RecordDetails } from '../../Record';
import styles from '../../data.module.css';

interface Read { night: Night; row: NightSource | undefined }

/** "In December." when every night is in the same month. */
function oneMonth(nights: readonly Night[]): string {
  const months = nights.map(night => nightDate(night.due_at).replace(/^\d+ /, ''));
  return months.every(month => month === months[0]) ? `In ${months[0]}. ` : '';
}

function HowLong({ reads, limit }: { reads: readonly Read[]; limit: number }) {
  return (
    <div className={styles.howLong}>
      <p className={styles.limit}>We stop at {limit} minutes</p>
      <ol>
        {reads.map(({ night, row }) => {
          const minutes = row?.minutes ?? null, mark = row?.state ? markOf(row.state) : null;
          const said = `${nightDate(night.due_at)}: ${saidOf(row)}${minutes === null ? '' : `, ${minutes} minutes`}`;
          return (
            <li key={night.night}>
              <span className='sr-only'>{said}</span>
              <span aria-hidden='true' className={styles.column}>
                {minutes !== null && mark && <i data-mark={mark} style={{ height: `${Math.min(100, (minutes / limit) * 100)}%` }} />}
                {mark === 'not_started' && <i data-mark={mark} />}
              </span>
              <span aria-hidden='true'>{nightDay(night.due_at)}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function WhatWeHold({ answer }: { answer: SourceAnswer }) {
  const { source, report, held, last_read: last, comes_out } = answer;
  const figures = last?.figures;
  const when = last && `${nightDate(last.at)}, ${clock(last.at)}`;
  return (
    <Box title='What we hold' foot={report?.url && <SourceLine publisher='Open the report' href={report.url} />}>
      <Facts items={[
        { label: 'Report', value: held === null ? UNKNOWN : report?.words ?? 'We hold no report yet' },
        ...(report && !isOurs(source) ? [{ label: 'Published', value: report.published ? nightFull(report.published) : 'We don’t know the date' }] : []),
        ...(last ? [{ label: 'Figures read', value: figures == null ? UNKNOWN : `${figures.toLocaleString('en-GB')}${report?.counties ? `, for ${report.counties} counties` : ''}` }] : []),
        ...(comes_out ? [{ label: 'Comes out', value: comes_out }] : []),
        ...(answer.nightly ? [{ label: 'Last read', value: when ?? 'Not in the last month' }] : []),
      ]} />
    </Box>
  );
}
/** "25 September 2026". A publisher's date is a day, and not a moment in somebody's own time. */
const nightFull = (day: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(day));

/** A report can be handed in only for some sources, and for national spending only for part of a year. */
function HandItIn({ source, reports }: { source: string; reports: Reports | undefined }) {
  const uses = reports?.uses.filter(use => use.source === source) ?? [];
  if (!uses.length) return null;
  const not = uses.find(use => !use.ready);
  return (
    <div className={styles.handIn}>
      {takesFile(reports, source) ? <>
        <p>You can hand us the report. Open it in your own browser, save it, then add it here. It goes through the same checks as the nightly load.{not && ` We can’t take ${not.full_year ? 'the full-year report' : 'every report'} yet.`}</p>
        <ButtonLink kind='main' href='/admin/data/add'>Add this report</ButtonLink>
      </> : <p>You can’t hand us this report yet.</p>}
    </div>
  );
}

function KeepsMissing({ source, nightly, reports }: { source: string; nightly: Switched | null; reports: Reports | undefined }) {
  const change = useNightSwitch(source);
  const on = change.isPending ? change.variables : nightly?.on;
  return (
    <Box title='If it keeps missing'>
      <HandItIn source={source} reports={reports} />
      <Rows>
        <Row title='Read it every night' note='Off keeps the figures we have and stops trying.'>
          {on === undefined ? UNKNOWN : (
            <Switch on={on} label='Read it every night' busy={change.isPending} onChange={wanted => change.mutate(wanted)}
              off={nightly?.can_switch === false ? 'The night has to read at least two sources.' : undefined} />
          )}
        </Row>
      </Rows>
      {change.error && <p role='alert'>{whyRefused(change.error) ?? 'We can’t reach the server, so nothing was changed.'}</p>}
    </Box>
  );
}

/** One that is read every night: how long each took, and why it missed. */
function Nightly({ answer, nights: { data, isFetching, refetch }, nightly, reports }: { answer: SourceAnswer; nights: ReturnType<typeof useNights>; nightly: Switched | null; reports: Reports | undefined }) {
  const { source } = answer;
  if (!data) {
    return (
      <div className={styles.twoBoxes}>
        <Box title='How long it took each night'><NoServer unknown='how its nights went' onRetry={() => void refetch()} retrying={isFetching} /></Box>
        <WhatWeHold answer={answer} />
      </div>
    );
  }
  const reads = [...data.nights].reverse().map(night => ({ night, row: night.sources.find(one => one.source === source) }));
  // A night that never began is no fault of this source. It has its own page.
  const misses = reads.filter(({ night, row }) => ended(night) && row?.state && row.state !== 'loaded' && row.state !== 'switched_off').reverse();
  const tried = reads.some(({ row }) => row && row.minutes !== null);
  return <>
    <div className={styles.twoBoxes}>
      <Box title='How long it took each night' line={`${oneMonth(data.nights)}The limit keeps one slow site from holding up the rest.`} foot={tried && <MarkKey marks={marksOf(reads.flatMap(({ row }) => row ?? []))} />}>
        {tried ? <HowLong reads={reads} limit={answer.limit_minutes} /> : <Empty heading='No night read it' />}
      </Box>
      <WhatWeHold answer={answer} />
    </div>
    <div className={styles.twoBoxes}>
      <Box title='Why it missed' line={misses.length ? 'The nights it didn’t load, newest first.' : undefined}>
        {misses.length ? (
          <Rows>
            {misses.map(({ night, row }) => (
              <Row key={night.night} title={nightDate(night.due_at)} note={row!.reason?.text ?? UNKNOWN} start={<StateMark mark={markOf(row!.state!)} size={18} />} />
            ))}
          </Rows>
        ) : tried ? 'It loaded every night.' : 'No night got as far as reading it.'}
      </Box>
      <KeepsMissing source={source} nightly={nightly} reports={reports} />
    </div>
  </>;
}

/** All the answers are asked for at once, and the page is drawn once. */
function NightlyPage({ source }: { source: string }) {
  const held = useSource(source), nights = useNights(), place = useRunPlace(source), reports = useReports();
  return <SourcePage source={source} held={held} waiting={nights.isPending || place.isPending || reports.isLoading} canRun={place.data?.can_run}>{answer => <Nightly answer={answer} nights={nights} nightly={place.data?.nightly ?? null} reports={reports.data} />}</SourcePage>;
}

function OtherPage({ source }: { source: string }) {
  const place = useRunPlace(source);
  return (
    <SourcePage source={source} held={useSource(source)} canRun={place.data?.can_run}>
      {answer => (
        <div className={styles.twoBoxes}>
          <Box title='The last time it was read' line='This one isn’t read every night.'>
            {answer.last_record ? <RecordDetails record={answer.last_record} /> : <Empty heading='It hasn’t been read yet' />}
          </Box>
          <WhatWeHold answer={answer} />
        </div>
      )}
    </SourcePage>
  );
}

function SourcePage({ source, held: { data, error, isFetching, refetch }, waiting = false, canRun = false, children }: {
  source: string; held: ReturnType<typeof useSource>; waiting?: boolean; /** The server can start it */ canRun?: boolean; children: (answer: SourceAnswer) => ReactNode;
}) {
  const seen = publicPage(source);
  return (
    <AdminPage at='/admin/data/sources/[source]' title={sourceLabel(source)} line={sourceLine(source, data?.report?.counties)} actions={<>
      {seen && <Out href={seen}>See it on the site</Out>}
      {canRun && <ButtonLink kind='main' href={`/admin/data/run/${source}`}>Run it now</ButtonLink>}
    </>}>
      {data && !waiting ? <Fragment key='ready'>{children(data)}</Fragment> : (
        <Box key='waiting' caption='This page'>
          {error ? <NoServer unknown='what we hold from it' onRetry={() => void refetch()} retrying={isFetching} /> : <LoadingShape lines={6} />}
        </Box>
      )}
    </AdminPage>
  );
}

export default function Page() {
  const { source } = useParams<{ source: string }>();
  if (!isSource(source)) notFound();
  return isNightly(source) ? <NightlyPage key={source} source={source} /> : <OtherPage key={source} source={source} />;
}
