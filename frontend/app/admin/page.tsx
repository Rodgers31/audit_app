'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { AdminPage, Facts, Icon, LoadingShape, NightBars, NightSlip, NoServer, Row, RowNumber, Rows, StateMark } from '@/components/admin/kit';
import { Box, Button, ButtonLink, TextLink } from '@/components/kit';
import { useAuth } from '@/lib/auth/AuthProvider';
import { askHealth, errorsLine, githubLine, healthKey, number, serverLine, useHealth, websiteLine, type Health, type Told } from '@/lib/admin/health';
import { nightDate, useNights, zoneName } from '@/lib/admin/nights';
import { GITHUB_BILLING, monthsOf, nightAnswer, outOf, postsLine, serverUnread, today, type Answer } from '@/lib/admin/overview';
import { addPage, todaysReport, useNewReports, type NewReports } from '@/lib/admin/newReports';
import { useReports } from '@/lib/admin/reports';
import { useWaiting } from '@/lib/admin/waiting';
import type { Night, Waiting } from '@/components/admin/kit/types';
import styles from './today.module.css';

const wholeNight = (night: Night) => `/admin/data/nights/${night.night}`;
const MARKS = { good: 'done', bad: 'failed', unsure: 'not_started' } as const;

function LastNight({ answer, nights, onAgain, looking }: { answer: Answer; nights: Night[]; onAgain: () => void; looking: boolean }) {
  // The green button is for something to do, so a good morning has none.
  const buttons: Record<Answer['buttons'][number], (main: boolean) => ReactNode> = {
    billing: main => <ButtonLink key='billing' kind={main ? 'main' : 'other'} href={GITHUB_BILLING}>Open GitHub billing<Icon name='out' size={15} /></ButtonLink>,
    night: main => <ButtonLink key='night' kind={main && answer.slip.stamp.tone !== 'good' ? 'main' : 'other'} href={wholeNight(nights[0])}>See the whole night</ButtonLink>,
    report: () => <ButtonLink key='report' href={addPage()}>Add a report</ButtonLink>,
    again: () => <Button key='again' onClick={onAgain} disabled={looking}>Check again</Button>,
  };
  return (
    <>
      <div className={styles.night}>
        <NightSlip title={answer.slip.title} lines={answer.slip.lines} total={answer.slip.total} stamp={answer.slip.stamp} />
        <div className={styles.says}>
          <dl>{answer.says.map(part => <div key={part.label}><dt>{part.label}</dt><dd>{part.text}</dd></div>)}</dl>
          <div className={styles.buttons}>{answer.buttons.map((button, i) => buttons[button](i === 0))}</div>
        </div>
      </div>
      <div className={styles.strip}>
        <div><h3>Sources loaded each night, of {outOf(nights)}</h3><span>{monthsOf(nights)}</span></div>
        <NightBars nights={nights} href={wholeNight} />
      </div>
    </>
  );
}

function NewReportRow({ count, reports }: { count: number | null; reports?: NewReports }) {
  const line = count ? reports && todaysReport(reports) : null;
  return (
    <Row start={<RowNumber value={count} tone={count === 0 ? 'quiet' : undefined} />} title={count === 1 ? 'New report' : 'New reports'}
      note={count === null ? 'We can’t tell right now' : line?.note ?? (count ? `Readers don’t see ${count === 1 ? 'it' : 'them'} yet` : 'None are waiting')}>
      <ButtonLink kind={line?.button.main ? 'main' : 'other'} href={line?.button.href ?? '/admin/data/new-reports'}>{line?.button.label ?? 'Look'}<span className='sr-only'>{line ? ', new report' : ' at the new reports'}</span></ButtonLink>
    </Row>
  );
}

function WaitingForYou({ waiting, reports }: { waiting: Waiting; reports?: NewReports }) {
  const { posts_to_check: posts, findings_held_back: held, mistakes, github } = waiting;
  const quiet = (count: number | null | undefined) => count === 0 ? 'quiet' as const : undefined;
  const unknown = 'We can’t tell right now';
  return (
    <Rows label='Waiting for you'>
      {github?.state === 'locked' && <Row start={<RowNumber value={1} tone='wrong' />} title='GitHub bill to fix' note='It is stopping the nightly load'>
        <ButtonLink href={GITHUB_BILLING}>Open<span className='sr-only'> GitHub billing</span></ButtonLink>
      </Row>}
      <NewReportRow count={waiting.new_reports?.count ?? null} reports={reports} />
      <Row start={<RowNumber value={posts?.count ?? null} tone={quiet(posts?.count)} />} title='Posts to check'
        note={!posts ? unknown : posts.oldest_at ? `${posts.count === 1 ? 'It has' : 'The oldest has'} waited since ${nightDate(posts.oldest_at)}` : 'None are waiting'}>
        <ButtonLink href='/admin/posts'>Check<span className='sr-only'> the posts</span></ButtonLink>
      </Row>
      <Row start={<RowNumber value={held?.count ?? null} tone={quiet(held?.count)} />} title='Findings held back'
        note={!held ? unknown : held.count ? `${held.count === 1 ? 'It isn’t' : 'They aren’t'} on the site` : 'Every finding is on the site'}>
        <ButtonLink href='/admin/data/needs-a-look'>Look<span className='sr-only'> at the findings</span></ButtonLink>
      </Row>
      <Row start={<RowNumber value={mistakes && !mistakes.on ? 0 : mistakes?.count ?? null} tone={mistakes && (!mistakes.on || !mistakes.count) ? 'quiet' : undefined} />} title='Mistakes reported'
        note={!mistakes ? unknown : !mistakes.on ? 'Readers can’t report any yet. It is switched off' : mistakes.count === null ? unknown : mistakes.count ? 'Readers wrote to us about these' : 'None are waiting'}>
        <ButtonLink href='/admin/readers'>Open<span className='sr-only'> the readers’ page</span></ButtonLink>
      </Row>
    </Rows>
  );
}

function SiteCell({ name, told }: { name: string; told: Told }) {
  return (
    <div>
      <dt><StateMark mark={MARKS[told.tone]} size={14} label='' />{name}</dt>
      <dd><b data-tone={told.tone}>{told.value}</b><span>{told.note}</span></dd>
    </div>
  );
}

const Steps = ({ waiting, posts }: { waiting?: Waiting; posts: NonNullable<Health['posts']> }) => {
  const check = waiting?.posts_to_check?.count ?? null;
  return (
    <ol className={styles.steps}>
      {([['To check', check], ['Scheduled', posts.scheduled], ['Posted', posts.posted]] as const).map(([label, count]) =>
        <li key={label} data-waits={label === 'To check' && count ? '' : undefined}><b>{count ?? '–'}{count === null && <span className='sr-only'>We can’t tell right now</span>}</b>{label}</li>)}
    </ol>
  );
};

export default function TodayPage() {
  const nights = useNights(), waiting = useWaiting(), health = useHealth();
  const client = useQueryClient();
  const { user } = useAuth();
  const [looking, setLooking] = useState(false);
  // Only after a night that ended and missed something. Any other morning has no use for it.
  const reports = useReports(['partly', 'failed'].includes(nights.data?.nights[0]?.state ?? ''));
  // Which one to name, and only when one waits. The number is the same one the tab and the morning email have.
  const newReports = useNewReports(!!waiting.data?.new_reports?.count);
  const now = new Date();

  /** One press asks for everything, so a server that is back fills every box. */
  async function again() {
    setLooking(true);
    const ask = askHealth(true).then(found => client.setQueryData(healthKey(user?.id), found), () => undefined);
    await Promise.allSettled([nights.refetch(), waiting.refetch().then(({ data }) => data?.new_reports?.count ? newReports.refetch() : undefined), ask]);
    setLooking(false);
  }

  // The line under the title needs both, so it is written once and nothing below it moves.
  const settled = (nights.data || nights.isError) && (health.data || health.isError) && (waiting.data || waiting.isError) && !reports.isLoading && !newReports.isLoading;
  const answer = settled && nights.data?.nights.length ? nightAnswer({ nights: nights.data, health: health.data, waiting: waiting.data, reports: reports.data, newReports: newReports.data, now }) : null;
  const unread = settled && !answer;
  const title = answer ? answer.title : unread ? serverUnread.title : null;
  const line = settled ? [`${today(now)}.`, answer?.line].filter(Boolean).join(' ') : undefined;
  const noHealth = (unknown: string) => <NoServer unknown={unknown} onRetry={() => void again()} retrying={looking} />;

  return (
    <AdminPage at='/admin' title={title} line={line}>
      <div className={styles.grid}>
        <Box title={answer?.box ?? 'Last night’s load'} meta={zoneName()}>
          {answer ? <LastNight answer={answer} nights={nights.data!.nights} onAgain={() => void again()} looking={looking} />
            : unread ? <NoServer unknown={serverUnread.unknown} onRetry={() => void again()} retrying={looking} />
              : <div className={styles.nightShape}><LoadingShape lines={6} /></div>}
        </Box>
        <div className={styles.side}>
          <Box title='Waiting for you'>
            {waiting.data && !newReports.isLoading ? <WaitingForYou waiting={waiting.data} reports={newReports.data} />
              : waiting.isError ? <NoServer unknown='what is waiting' onRetry={() => void again()} retrying={looking} />
                : <div className={styles.waitingShape}><LoadingShape lines={4} /></div>}
          </Box>
          <Box title='Is the site OK?' meta={<TextLink href='/admin/health'>See more</TextLink>}>
            {health.data ? <dl className={styles.site}>
              <SiteCell name='Website' told={websiteLine(health.data, true)} />
              <SiteCell name='Server' told={serverLine(true)} />
              <SiteCell name='GitHub' told={githubLine(health.data, true)} />
              <SiteCell name='Error log' told={errorsLine(health.data, true)} />
            </dl> : health.isError ? noHealth('if the site is OK') : <div className={styles.siteShape}><LoadingShape lines={4} block={false} /></div>}
          </Box>
        </div>
        <Box title='Posts'>
          {health.data?.posts ? <>
            <Steps waiting={waiting.data} posts={health.data.posts} />
            <p className={styles.quiet}>{postsLine(health.data.posts)}</p>
            <div className={styles.buttons}>
              <ButtonLink href='/admin/posts/new'>Write a post</ButtonLink>
              {health.data.posts.platforms.some(place => !place.on) && <ButtonLink href='/admin/settings'>Turn posting on</ButtonLink>}
            </div>
          </> : health.data || health.isError ? noHealth('about the posts') : <div className={styles.postsShape}><LoadingShape lines={2} /></div>}
        </Box>
        <Box title='Readers' foot={<TextLink href='/admin/readers/newsletter'>See the list</TextLink>}>
          {health.data?.readers ? <Facts items={[
            { label: 'Newsletter sign-ups', value: number.format(health.data.readers.sign_ups) },
            { label: 'Confirmed their email', value: number.format(health.data.readers.confirmed) },
            { label: 'Newsletters sent', value: number.format(health.data.readers.newsletters_sent) },
          ]} /> : health.data || health.isError ? noHealth('who signed up') : <div className={styles.readersShape}><LoadingShape lines={3} block={false} /></div>}
        </Box>
      </div>
    </AdminPage>
  );
}
