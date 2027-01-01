'use client';

import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { DoneMessage, Icon, LoadingShape, NoServer, NoticeBar, Row, Rows } from '@/components/admin/kit';
import Calendar, { noDay, PostRow } from '@/components/admin/posting/Calendar';
import PostDialog from '@/components/admin/posting/PostDialog';
import styles from '@/components/admin/posting/posting.module.css';
import { posts as howMany } from '@/components/admin/posting/words';
import { Box, ButtonLink } from '@/components/kit';
import { kenyaDate } from '@/lib/admin/kenyaTime';
import type { PlannedPost } from '@/lib/api/postPlan';
import { usePostMonth, useReportsToWatch } from '@/lib/hooks/usePostPlan';

const beside = (month: string, by: number) => { const [year, number] = month.split('-').map(Number); return new Date(Date.UTC(year, number - 1 + by, 1)).toISOString().slice(0, 7); };
const named = (month: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options }).format(new Date(`${month}-01T00:00:00Z`));

function Waiting({ on, waiting }: { on: boolean; waiting: number }) {
  if (!waiting) return null;
  const many = howMany(waiting, 'approved');
  return on
    ? <NoticeBar lead={`${many} ${waiting === 1 ? 'was' : 'were'} left out when posting was turned on.`} action={<ButtonLink href='/admin/settings'>Choose what to send</ButtonLink>}>{waiting === 1 ? 'It still waits.' : 'They still wait.'}</NoticeBar>
    : <NoticeBar lead='Posting is off.' action={<ButtonLink href='/admin/settings'>Turn posting on</ButtonLink>}>{many} {waiting === 1 ? 'waits' : 'wait'} until you turn it on.</NoticeBar>;
}

function Reports() {
  const { data, error, refetch, isFetching } = useReportsToWatch();
  return (
    <Box title='Reports to watch for' line='A new report is a good day to post.'>
      {data ? <Rows>{data.map(report => <Row key={report.key} title={report.title} note={`${report.publisher}. ${report.every}`} />)}</Rows>
        : error ? <NoServer unknown='which reports come next' onRetry={() => void refetch()} retrying={isFetching} /> : <div className={styles.reportsRoom}><LoadingShape lines={6} block={false} /></div>}
    </Box>
  );
}

export default function ScheduledPage() {
  const today = kenyaDate(new Date()), asked = useSearchParams().get('month') ?? '';
  const month = /^20\d\d-(0[1-9]|1[0-2])$/.test(asked) ? asked : today.slice(0, 7);
  const { data, error, refetch, isFetching } = usePostMonth(month);
  const [open, setOpen] = useState<PlannedPost | null>(null), [done, setDone] = useState<string | null>(null);
  const show = (post: PlannedPost) => { setDone(null); setOpen(post); };
  const turn = (by: number) => { const next = beside(month, by); return { href: `/admin/posts/scheduled?month=${next}`, short: named(next, { month: 'short' }), full: named(next, { month: 'long', year: 'numeric' }) }; };
  const before = turn(-1), after = turn(1);
  return (
    <>
      {data && <Waiting on={data.on} waiting={data.waiting} />}
      <div className={styles.plan} data-wait={!data && !error ? '' : undefined}>
        <div>
          {data && data.right_away.length > 0 && (
            <Box title='No day yet' line={data.on ? 'These wait until you choose to send them.' : 'These go out as soon as posting is on.'} flush>
              <ul className={styles.postRows}>{data.right_away.map(post => <PostRow key={post.post_id} post={post} onOpen={show} when={noDay(post)} />)}</ul>
            </Box>
          )}
          <Box title={named(month, { month: 'long', year: 'numeric' })} line='Times are in Kenya.' flush meta={
            <nav aria-label='Month' className={styles.turn}>
              <ButtonLink href={before.href}><Icon name='prev' size={16} /><span aria-hidden='true'>{before.short}</span><span className='sr-only'>{before.full}</span></ButtonLink>
              <ButtonLink href={after.href}><span aria-hidden='true'>{after.short}</span><span className='sr-only'>{after.full}</span><Icon name='next' size={16} /></ButtonLink>
            </nav>}>
            {!data && error ? <div className={styles.padded}><NoServer unknown='what is scheduled' onRetry={() => void refetch()} retrying={isFetching} /></div>
              : <Calendar month={month} posts={data?.posts} today={today} onOpen={show} />}
            {data?.more && <p className={styles.padded}>This month has more posts than fit here.</p>}
          </Box>
          {done && <DoneMessage>{done}</DoneMessage>}
        </div>
        <div>
          <Reports />
          <Box title='Move or stop a post'><p>Open any post to change its time, edit it, or take it back before it goes out.</p></Box>
        </div>
      </div>
      {open && <PostDialog key={open.post_id} post={open} onClose={() => setOpen(null)} onDone={said => { setOpen(null); setDone(said); }} />}
    </>
  );
}
