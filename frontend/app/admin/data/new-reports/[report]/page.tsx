'use client';

import { notFound, useParams, useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AdminPage, AdminTag, Dialog, Icon, LoadingShape, NoServer, Row, Rows } from '@/components/admin/kit';
import { Box, Button, ButtonLink, LinkButton, TextLink } from '@/components/kit';
import {
  addPage, atTime, BEING_READ, blankSaid, blanksOf, checkSaid, countyName, detailsOf, isGoing, many, period, publishedOn, statusOf, totalSaid, TOTALS, useAskToRead, useNewReport, useReading,
  useRefreshPages, whenRead, type Check, type OneReport, type Press,
} from '@/lib/admin/newReports';
import { whyRefused } from '@/lib/admin/runs';
import { Out } from '../../parts';
import { useNow } from '../../run/[source]/shared';
import { NO_ANSWER, ReportMark, ThrowAway, Wrong } from '../parts';
import styles from '../reports.module.css';
import { LookFirst, ToCheck } from './Figures';
import { usePress, type Lost } from './usePress';

const LIST = '/admin/data/new-reports';
const whose = (report: OneReport) => report.kind === 'county' ? 'counties’' : 'national';
/** A money score needs a full year, so a part of one never moves it. */
const movesScores = (report: OneReport) => report.kind === 'county' && report.part === null;

/* ── What would change ── */

function Totals({ report }: { report: OneReport }) {
  const names = TOTALS[report.kind], counties = report.kind === 'county';
  const all = <span className={`${styles.pressInside} ${styles.allCounties}`}><TextLink href={`${LIST}/${report.id}/counties`}>See all 47 counties</TextLink></span>;
  return (
    <Box flush title='What readers would see' line={counties ? 'All 47 counties together. Each county’s own figures change too.' : 'All ministries together. Each group and office changes too.'} meta={counties && <span className={styles.onWide}>{all}</span>}>
      {/* The roles are written out because a table drawn as cards loses its own. */}
      <table role='table' aria-label='What readers would see' className={styles.table}>
        <thead role='rowgroup'><tr role='row'>
          <th role='columnheader' scope='col'><span className='sr-only'>Figure</span></th><th role='columnheader' scope='col'>On the site now</th><th role='columnheader' scope='col'>In the new report</th>
        </tr></thead>
        <tbody role='rowgroup'>
          {report.totals.map(total => {
            const [old, now] = totalSaid(total);
            return (
              <tr key={total.what} role='row'>
                <th role='rowheader' scope='row'>{names[total.what] ?? total.what}</th>
                <td role='cell'><span aria-hidden='true' className={styles.onPhone}>Now</span>{old}</td>
                <td role='cell' className={styles.new}><span aria-hidden='true' className={styles.onPhone}>New</span>{now}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {counties && <div className={styles.footOnPhone}>{all}</div>}
    </Box>
  );
}

/* ── What we checked ── */

function Checks({ checks, whole }: { checks: readonly Check[]; whole: boolean }) {
  const [open, setOpen] = useState(false), id = useId();
  const blanks = checks.flatMap(one => one.ok && one.code === 'blanks_stay_blank' ? blanksOf(one) : []);
  return (
    <Box title='What we checked'>
      <div className={styles.checks}><Rows>{checks.map(one => {
        const said = checkSaid(one, whole);
        return (
          <Row key={one.code} start={<ReportMark mark={one.ok ? 'done' : 'failed'} />} title={said.title} note={said.note}>
            {!one.ok && one.link && one.page !== null && <Out href={one.link}>Open page {one.page}</Out>}
            {one.ok && one.code === 'blanks_stay_blank' && blanks.length > 0 && <LinkButton className={styles.press} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{open ? 'Hide them' : 'Which'}</LinkButton>}
          </Row>
        );
      })}</Rows></div>
      <div id={id} className={styles.fold}>{open && <div className={styles.opened}><Rows label='What the counties left out'>{blanks.map(({ county, left }) => <Row key={county} title={countyName(county)} note={left.map(blankSaid).join('. ')} />)}</Rows></div>}</div>
    </Box>
  );
}

/* ── What the ministries promised ── */

function Promised({ promises: { stay, of, which } }: { promises: NonNullable<OneReport['promises']> }) {
  const [open, setOpen] = useState(false), id = useId(), gone = of - stay;
  const rows = (stays: boolean, note: string) => which.filter(one => one.stays === stays).map(one => <Row key={`${one.group} ${one.name}`} start={<ReportMark mark={stays ? 'done' : 'not_started'} />} title={one.name} note={note} />);
  const why = stay ? `They have the same words as last time, so we could read them again.${gone ? ` The other ${gone} ${gone === 1 ? 'doesn’t' : 'don’t'} show until somebody picks ${gone === 1 ? 'it' : 'them'}` : ''}` : 'None has the same words as last time, so none shows until somebody picks it';
  return (
    <Box title='What ministries promised'>
      <Rows><Row start={<ReportMark mark={stay ? 'done' : 'late'} />} title={`${stay} of ${of} stay`} note={why}>
        {of > 0 && <LinkButton className={styles.press} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{open ? 'Hide them' : 'See which'}</LinkButton>}
      </Row></Rows>
      <div id={id} className={styles.fold}>{open && <div className={styles.opened}><Rows label='Each promise'>{rows(true, 'It stays')}{rows(false, 'It doesn’t show')}</Rows></div>}</div>
    </Box>
  );
}

/* ── The one button ── */

const LOST: Record<Press, Record<Lost['state'], string>> = {
  'put-up': {
    looking: 'We didn’t hear back. We’re asking the server what readers see.', dark: `${NO_ANSWER} if readers see it now.`,
    done: 'We didn’t hear back at first, so we asked the server. Readers see it now.', not_done: 'We didn’t hear back, so we asked the server. Readers don’t see it. You can put it on the site again.',
  },
  'put-back': {
    looking: 'We didn’t hear back. We’re asking the server what readers see.', dark: `${NO_ANSWER} if the old figures are back.`,
    done: 'We didn’t hear back at first, so we asked the server. The old figures are back.', not_done: 'We didn’t hear back, so we asked the server. Readers still see the new report. You can put the old figures back again.',
  },
};
function LostAnswer({ lost, onLook }: { lost: Lost | null; onLook: (what: Press) => void }) {
  return <div role='status'>{lost && <Box caption='What came of it'><div className={styles.decide}>
    <p>{LOST[lost.what][lost.state]}</p>
    {lost.state === 'dark' && <Button onClick={() => onLook(lost.what)}>Ask again</Button>}
  </div></Box>}</div>;
}

/** `mark` and a heading on the left, buttons on the right. */
function Decide({ title, note, mark, big = false, children }: { title: string; note: ReactNode; mark?: ReactNode; big?: boolean; children?: ReactNode }) {
  return (
    <div className={styles.decide} data-big={big || undefined}>
      <div>{mark}<div><h2>{title}</h2><div className={styles.small}>{note}</div></div></div>
      {children && <div className={styles.buttons}>{children}</div>}
    </div>
  );
}

const LATE_UP = 'Some pages still show the old figures. They change by themselves within a day', LATE_BACK = 'Some pages still show the new figures. They change by themselves within a day';
function Refresh({ id }: { id: string }) {
  const refresh = useRefreshPages(id);
  return <>
    <Button disabled={refresh.isPending} onClick={() => refresh.mutate()}>{refresh.isPending ? 'Refreshing them' : 'Refresh them now'}</Button>
    <Wrong>{refresh.error && (whyRefused(refresh.error) ?? `${NO_ANSWER} if they were refreshed.`)}</Wrong>
  </>;
}

type Pressing = ReturnType<typeof usePress> & { onAsk: (what: Press) => void };

/** One that is ready: everything to look at, then the button. */
function Ready({ report, onChanged, pressing: { busy, refused, lost, onAsk } }: { report: OneReport; onChanged: () => void; pressing: Pressing }) {
  const router = useRouter(), left = report.left_to_confirm, why = useId();
  const held = busy !== null || lost?.state === 'dark' || lost?.state === 'looking';
  return <>
    {report.put_back_at && <Box caption='The old figures are back'>
      <Decide mark={<ReportMark mark={report.pages === 'late' ? 'late' : 'done'} size={24} />} big title='The old figures are back' note={report.pages === 'late' ? LATE_BACK : 'Every page shows what it showed before. The new report is still here'}>
        {report.pages === 'late' && <Refresh id={report.id} />}
      </Decide>
    </Box>}
    <div className={styles.reportBoxes}><Totals report={report} /><Checks checks={report.checks} whole /></div>
    {report.to_confirm.length > 0 && <ToCheck report={report} onChanged={onChanged} />}
    {report.look_first.length > 0 && <LookFirst report={report} onChanged={onChanged} />}
    {report.promises && <Promised promises={report.promises} />}
    {report.kind === 'county' && <Box title='Where it will show'>
      <p className={styles.words}>{report.part === null ? 'Home, Counties, all 47 county pages, Compare, Follow the money, and new posts. They all change together, and each county’s money score with them.'
        : 'Where a page lets readers pick these months. Pages that show a full year stay as they are, and so do the money scores.'}</p>
    </Box>}
    <Box caption='Put it on the site'>
      <Decide title={left ? `${many(left, 'thing')} left to check` : 'Happy with it?'}
        note={<><span id={why}>{left ? `Say if ${left === 1 ? 'it’s' : 'each one is'} right, or leave it out. Then you can put the report on the site.` : 'You can put the old figures back at any time.'}</span><Wrong>{refused}</Wrong></>}>
        <Button kind='main' disabled={!report.can_put_up || held} aria-describedby={left ? why : undefined} onClick={() => onAsk('put-up')}>{busy === 'put-up' ? 'Putting it on the site' : 'Put it on the site'}</Button>
        <ButtonLink href={LIST}>Not yet</ButtonLink>
        {report.added_by_owner && report.put_up_at === null && report.sha256 && !held && <ThrowAway read sha256={report.sha256} onGone={() => router.push(LIST)} />}
      </Decide>
    </Box>
  </>;
}

/** One readers see. */
function Up({ report, pressing: { busy, refused, lost, onAsk } }: { report: OneReport; pressing: Pressing }) {
  const now = useNow(), late = report.pages === 'late';
  const who = report.put_up_by_you === null ? null : report.put_up_by_you ? 'You' : 'Another admin';
  const when = report.put_up_at && `${who ? `${who} put it on the site` : 'It was put on the site'} ${atTime(report.put_up_at, now)}.`;
  return <>
    <Box caption='Readers see it now'>
      <Decide mark={<ReportMark mark={late ? 'late' : 'done'} size={24} />} big title={late ? 'It’s on the site' : 'Readers see it now'}
        note={<>{late ? LATE_UP : [when, report.pages === 'refreshed' && report.pages_refreshed_at && `All the pages were refreshed by ${atTime(report.pages_refreshed_at, now).replace(/^at /, '').replace(/^on /, '')}.`].filter(Boolean).join(' ')}<Wrong>{refused}</Wrong></>}>
        {late && <Refresh id={report.id} />}
        <Out href={report.kind === 'county' ? '/counties' : '/budget'}>See it on the site</Out>
        {report.can_put_back && <Button disabled={busy !== null || lost?.state === 'dark' || lost?.state === 'looking'} onClick={() => onAsk('put-back')}>{busy === 'put-back' ? 'Putting them back' : 'Put the old figures back'}</Button>}
      </Decide>
    </Box>
    <div className={styles.reportBoxes}>
      <Box title={`The ${whose(report)} reports we hold`}>
        <Rows>{report.held.map((one, i) => <Row key={`${one.year} ${one.part}`} title={period(one).replace(/^first/, 'First')} tag={null}
          note={[one.published_on ? `Published ${one.published_on.length > 7 ? '' : 'in '}${publishedOn(one.published_on)}` : 'We don’t know the date', i > 0 && `Readers can still pick ${one.part ? 'these months' : 'this year'}`].filter(Boolean).join('. ')}><AdminTag tone='green'>On the site</AdminTag></Row>)}</Rows>
      </Box>
      <Box title='If you put the old figures back'>
        <p className={styles.words}>Every page goes back to what it showed before{movesScores(report) && ', and so do the money scores'}. The new report stays here, so you can try again.</p>
      </Box>
    </div>
  </>;
}

/** One we couldn't read all of. */
function Stuck({ report, onNewest }: { report: OneReport; onNewest: () => void }) {
  const router = useRouter(), again = useAskToRead();
  const [copied, setCopied] = useState<boolean | null>(null);
  const [mine, setMine] = useState<string | null>(null);
  const run = mine ?? (isGoing(report.reading) ? report.reading!.run : null);
  const { lost } = useReading(run, () => { setMine(null); onNewest(); });
  const problem = report.checks.find(one => !one.ok)?.detail.problem;
  return (
    <div className={styles.reportBoxes}>
      <Checks checks={report.checks} whole={false} />
      <Box title='What happens now'>
        <div className={styles.stack}>
          {/* Another file isn't something we can fix in our code. */}
          <p>We don’t put up part of a report, so the site keeps the figures it has.{problem !== 'not_a_report' && problem !== 'wrong_cover' && ' This one needs a change to our code.'}</p>
          {run ? <Row2 lost={lost} /> : <>
            {report.reading?.why && <p>{report.reading.why.text}</p>}
            <div className={styles.buttons}>
              <Button onClick={() => void Promise.resolve().then(() => navigator.clipboard.writeText(detailsOf(report))).then(() => setCopied(true), () => setCopied(false))}>{copied ? 'Copied' : 'Copy the details'}<Icon name='copy' size={16} /></Button>
              <Button disabled={again.isPending} onClick={() => again.mutate({ report: report.id }, { onSuccess: setMine })}>{again.isPending ? 'Asking GitHub' : 'Try again'}</Button>
              {report.added_by_owner && report.put_up_at === null && report.sha256 && <ThrowAway read sha256={report.sha256} onGone={() => router.push(LIST)} />}
            </div>
            <p role='status' className='sr-only'>{copied ? 'Copied' : ''}</p>
            <Wrong>{copied === false && 'Your browser didn’t let us copy it.'}</Wrong>
            <Wrong>{again.error && (whyRefused(again.error) ?? `${NO_ANSWER} if it is being read.`)}</Wrong>
          </>}
        </div>
      </Box>
    </div>
  );
}
const Row2 = ({ lost }: { lost: boolean }) => (
  <div role='status' className={styles.answered}><ReportMark mark='going' /><span>{BEING_READ}.{lost && ' We can’t reach the server, so this may have moved on.'}</span></div>
);

/* ── The questions ── */

function Questions({ report, asking, onClose, onYes, changed, onNewest, looking, unread }: {
  report: OneReport; asking: Press | null; onClose: () => void; onYes: (what: Press) => void; changed: boolean; onNewest: () => void; looking: boolean; unread: boolean;
}) {
  const scores = movesScores(report);
  return <>
    <Dialog open={asking === 'put-up' && !changed} title='Put it on the site?' onClose={onClose} actions={<>
      <Button kind='main' onClick={() => onYes('put-up')}>Put it on the site</Button><Button onClick={onClose}>Not yet</Button>
    </>}><p>Every page changes together{scores && ', and so does each county’s money score'}. You can put the old figures back at any time.</p></Dialog>
    <Dialog open={asking === 'put-back' && !changed} title='Put the old figures back?' onClose={onClose} actions={<>
      <Button kind='main' onClick={() => onYes('put-back')}>Put the old figures back</Button><Button onClick={onClose}>Keep the new ones</Button>
    </>}><p>Every page shows what it showed before this report{scores && ', and so do the money scores'}. The report stays here.</p></Dialog>
    {/* There is no way past this one but to look again. */}
    <Dialog open={changed} title='Something changed since you looked' onClose={() => undefined} actions={<Button kind='main' disabled={looking} onClick={onNewest}>Show the newest</Button>}>
      <p>The report, a note or the figures on the site changed after you opened this page. Look again before you decide.</p>
      <Wrong>{unread && !looking && `${NO_ANSWER} what changed.`}</Wrong>
    </Dialog>
  </>;
}

function headline(report: OneReport, now: number): string {
  const { publisher, published_on: on, state } = report, read = whenRead(report, now);
  if (state === 'unreadable') return `${publisher}${on ? `, ${publishedOn(on)}` : ''}. We couldn’t read all of it.`;
  const out = `${publisher}${on ? `, published ${on.length > 7 ? '' : 'in '}${publishedOn(on)}` : ''}.`;
  return state === 'ready' ? [out, read && `We read it ${read}.`, 'Readers don’t see it yet.'].filter(Boolean).join(' ') : out;
}

function Report({ report, asked: { refetch, isFetching } }: { report: OneReport; asked: ReturnType<typeof useNewReport> }) {
  const now = useNow(), top = useRef<HTMLDivElement>(null), was = useRef(report.state);
  const [asking, setAsking] = useState<Press | null>(null);
  const [changed, setChanged] = useState(false), [unread, setUnread] = useState(false);
  const onChanged = () => { setAsking(null); setUnread(false); setChanged(true); };
  const press = usePress(report, onChanged);
  const pressing = { ...press, onAsk: setAsking };
  const newest = async () => { const answer = await refetch(); setUnread(answer.isError); if (!answer.isError) setChanged(false); };
  // It went up or back: what the owner reads next is at the top of the page.
  useEffect(() => {
    if (was.current === report.state) return;
    was.current = report.state;
    window.scrollTo(0, 0);
    top.current?.focus({ preventScroll: true });
  }, [report.state]);
  return (
    <AdminPage at='/admin/data/new-reports/[report]' title={report.name} line={headline(report, now)} actions={report.state === 'ready' && <Out href={report.url}>Open the report</Out>}>
      <div ref={top} tabIndex={-1} className={styles.body}>
        <LostAnswer lost={press.lost} onLook={what => void press.lookAgain(what)} />
        {report.state === 'ready' ? <Ready report={report} onChanged={onChanged} pressing={pressing} />
          : report.state === 'up' ? <Up report={report} pressing={pressing} />
            : report.state === 'unreadable' ? <Stuck report={report} onNewest={() => void refetch()} />
              : <Box caption='This report'><Decide title={report.state === 'out' ? 'We don’t have the file yet' : 'Readers don’t see it any more'} note={report.state === 'out' ? 'You can save it in your browser and add it.' : 'Another report for the same months took its place.'}>
                <ButtonLink kind='main' href={report.state === 'out' ? addPage(report.id) : LIST}>{report.state === 'out' ? 'Add it' : 'New reports'}</ButtonLink>
              </Decide></Box>}
      </div>
      <Questions report={report} asking={asking} onClose={() => setAsking(null)} onYes={what => { setAsking(null); void press.press(what); }} changed={changed} onNewest={() => void newest()} looking={isFetching} unread={unread} />
    </AdminPage>
  );
}

export default function Page() {
  const { report: id } = useParams<{ report: string }>();
  const asked = useNewReport(id), status = statusOf(asked.error);
  if (!asked.data && (status === 404 || status === 422)) notFound();
  if (asked.data) return <Report key={id} report={asked.data} asked={asked} />;
  return (
    <AdminPage at='/admin/data/new-reports/[report]'>
      <Box caption='This page'>{asked.error ? <NoServer unknown='what is in this report' onRetry={() => void asked.refetch()} retrying={asked.isFetching} /> : <LoadingShape lines={12} />}</Box>
    </AdminPage>
  );
}
