'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { AdminPage, AdminTag, DoneMessage, LoadingShape, NoServer, Row, Rows } from '@/components/admin/kit';
import { Box, Button, ButtonLink } from '@/components/kit';
import {
  atTime, BEING_READ, isGoing, newestFirst, nextRows, outRow, reportPage, useAskToRead, useCountAgain, useNewReport, useNewReports, useReading, useRefreshPages,
  waitingRow, type AddedReport, type NewReports, type OnSite, type ReportRow, type WaitingReport,
} from '@/lib/admin/newReports';
import { nightDate } from '@/lib/admin/nights';
import { useReports } from '@/lib/admin/reports';
import { whyRefused } from '@/lib/admin/runs';
import { useNow } from '../run/[source]/shared';
import { AddOne } from './AddOne';
import { NO_ANSWER, ReportMark, RowButton, ThrowAway, Wrong } from './parts';
import styles from './reports.module.css';

const ListRow = ({ row }: { row: ReportRow }) => (
  <Row start={<ReportMark mark={row.mark} />} title={row.title} note={row.note}>{row.button && <RowButton button={row.button} name={row.title} />}</Row>
);

/** One we couldn't read. It may be being read again just now. */
function WaitingRow({ report }: { report: WaitingReport }) {
  const again = useCountAgain();
  useReading(isGoing(report.reading) ? report.reading!.run : null, again);
  return <ListRow row={waitingRow(report)} />;
}

/** One the owner added. The page asks for it to be read, so the button is only for when that didn't work. */
function AddedRow({ report, asking, refused, onRead, onGone }: { report: AddedReport; asking: boolean; refused: string | null; onRead: () => void; onGone: () => void }) {
  const now = useNow(), again = useCountAgain(), { reading } = report;
  const going = isGoing(reading), { lost } = useReading(going ? reading!.run : null, again);
  const added = `You added it ${atTime(report.added_at, now)}.`;
  const note = going ? `${added} ${BEING_READ}` : asking ? `${added} Asking GitHub to read it` : reading ? reading.why?.text ?? `${added} We can’t tell what came of reading it` : `${added} It hasn’t been read yet`;
  return (
    <Row start={<ReportMark mark={going || asking ? 'going' : reading ? 'failed' : 'not_started'} />} title={report.name} note={<>{note}
      <Wrong>{going ? lost && 'We can’t reach the server, so this may have moved on.' : refused}</Wrong></>}>
      {!going && <>
        <Button kind='main' disabled={asking} onClick={onRead}>{reading ? 'Try again' : 'Read it'}</Button>
        <ThrowAway sha256={report.file} read={false} onGone={onGone} />
      </>}
    </Row>
  );
}

type Any = { at: number; year: string; part: AddedReport['part']; published_on?: string | null; row: React.ReactNode };

function Waiting({ data, asking, refused, onRead, gone, onGone }: {
  data: NewReports; asking: string | null; refused: { file: string; text: string } | null; onRead: (file: string) => void; gone: boolean; onGone: () => void;
}) {
  const rows = newestFirst<Omit<Any, 'at'>>([
    ...data.added.map(one => ({ ...one, row: <AddedRow key={one.file} report={one} asking={asking === one.file} refused={refused?.file === one.file ? refused.text : null} onRead={() => onRead(one.file)} onGone={onGone} /> })),
    ...data.out.map(one => ({ ...one, row: <ListRow key={one.id} row={outRow(one)} /> })),
    ...data.waiting.map(one => ({ ...one, row: <WaitingRow key={one.id} report={one} /> })),
  ]);
  return (
    <Box title='Waiting for you'>
      <div className={styles.stack}>
        {gone && <DoneMessage>It is thrown away. Nothing on the site moved.</DoneMessage>}
        {data.why_not ? <p>{data.why_not.text}</p> : (
          <Rows label='Waiting for you'>
            {rows.length ? rows.map(one => one.row) : <Row start={<ReportMark mark='done' />} title='Nothing is waiting' note='We look for new reports every night' />}
          </Rows>
        )}
      </div>
    </Box>
  );
}

/** One the owner put up, and the way back to it. When it went up is on the report itself. */
function OnSiteRow({ report, id }: { report: OnSite; id: string }) {
  const { data } = useNewReport(id);
  const refresh = useRefreshPages(id);
  const late = data?.state === 'up' && data.pages === 'late';
  const who = data?.put_up_by_you === false ? 'Another admin' : 'You';
  const note = late ? 'It’s on the site. Some pages still show the old figures. They change by themselves within a day'
    : report.theirs_is_the_same ? 'You added it. The Controller of Budget’s own file is the same'
      : data?.put_up_at && data.put_up_by_you !== null ? `${who} put it on the site on ${nightDate(data.put_up_at)}` : 'Readers see it now';
  return (
    <Row start={late && <ReportMark mark='late' />} title={report.name} tag={!late && <AdminTag tone='green'>On the site</AdminTag>} note={<>{note}
      <Wrong>{refresh.error && `${NO_ANSWER} if they were refreshed.`}</Wrong></>}>
      {late && <Button disabled={refresh.isPending} onClick={() => refresh.mutate()}>{refresh.isPending ? 'Refreshing them' : 'Refresh them now'}</Button>}
      <ButtonLink href={reportPage(id)}>Look at it<span className='sr-only'>, {report.name}</span></ButtonLink>
    </Row>
  );
}

function List() {
  const asked = useSearchParams()?.get('add') ?? null;
  const list = useNewReports(), files = useReports(), read = useAskToRead();
  const [gone, setGone] = useState(false);
  const data = list.data, file = read.variables && 'file' in read.variables ? read.variables.file : null;
  const known = data?.out.find(one => one.id === asked)?.url, ready = !!files.data;
  // "Add it" leads to the box, also for somebody who can't see that it is further down.
  useEffect(() => { if (asked && ready) document.getElementById('add-title')?.focus(); }, [asked, ready]);
  const onRead = (sha256: string) => { if (!read.isPending) { setGone(false); read.mutate({ file: sha256 }); } };
  const up = data ? newestFirst([...data.on_site.county, ...data.on_site.national].filter(one => one.id !== null)) : [];
  const next = data && !data.why_not ? nextRows(data) : [];

  if (!data && !list.error || files.isLoading) return <Box caption='This page'><LoadingShape lines={12} /></Box>;
  return <>
    {data ? <Waiting data={data} asking={read.isPending ? file : null} refused={read.error && file ? { file, text: whyRefused(read.error) ?? `${NO_ANSWER} if it is being read.` } : null} onRead={onRead} gone={gone} onGone={() => setGone(true)} />
      : <Box title='Waiting for you'><NoServer unknown='which reports are waiting' onRetry={() => void list.refetch()} retrying={list.isFetching} /></Box>}
    <div className={next.length ? styles.twoBoxes : undefined}>
      {next.length > 0 && <Box title='What comes next'><Rows>{next.map(row => <Row key={row.title} title={row.title} note={row.note} />)}</Rows></Box>}
      {files.data ? <AddOne reports={files.data} known={known} onAdded={added => onRead(added.sha256)} />
        : <Box id='add' title='Add one yourself'><NoServer unknown='if a report can be added' onRetry={() => void files.refetch()} retrying={files.isFetching} /></Box>}
    </div>
    {up.length > 0 && <Box title='On the site now'><Rows>{up.map(one => <OnSiteRow key={one.id} id={one.id!} report={one} />)}</Rows></Box>}
  </>;
}

export default function Page() {
  return (
    <AdminPage at='/admin/data/new-reports'>
      <Suspense fallback={<Box caption='This page'><LoadingShape lines={12} /></Box>}><List /></Suspense>
    </AdminPage>
  );
}
