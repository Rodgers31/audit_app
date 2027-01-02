'use client';

import { useState } from 'react';
import { AdminTag, Dialog, Empty, FilterChips, LoadingShape, NoServer, NoticeBar } from '@/components/admin/kit';
import ForThisAdmin from '@/components/admin/people/ForThisAdmin';
import { Box, Button, ButtonLink } from '@/components/kit';
import { day, PAGE_SIZE, SAID_BY, useMistakes, VERDICTS, type MistakeRow, type Setup } from '@/lib/admin/mistakes';
import styles from './readers.module.css';

/** `website` is the website's own setting: the server can't know it. */
export default function Mistakes({ website }: { website: boolean }) {
  return <ForThisAdmin><Reported website={website} /></ForThisAdmin>;
}

function Reported({ website }: { website: boolean }) {
  const [show, setShow] = useState<'new' | 'done'>('new');
  const [offset, setOffset] = useState(0);
  const [asking, setAsking] = useState(false);
  const list = useMistakes(show === 'done', offset);
  const { data } = list;
  const loading = !data || list.isPlaceholderData;
  // The website knows its own setting before the server answers.
  const open = website && data ? data.setup.tables && data.setup.server : website ? null : false;
  const pick = (next: 'new' | 'done') => { setShow(next); setOffset(0); };
  const more = !list.isError && <Button onClick={() => setAsking(true)}>{open ? 'See what is missing' : 'Turn it on'}</Button>;
  return <>
    {open === false && <NoticeBar lead='“Report a mistake” is switched off.' action={more} />}
    {open && !data?.setup.email && <NoticeBar lead='No answer can go out by email yet.' action={more}>The server has no email settings.</NoticeBar>}
    <div className={styles.list} data-loading={loading || undefined}>
      <Box title='Reported mistakes' meta={<FilterChips label='Which ones' value={show} onChange={pick} items={[{ value: 'new', label: 'New' }, { value: 'done', label: 'Done' }]} />}
        foot={!loading && data.total !== null && data.total > PAGE_SIZE ? <div className={styles.pages}>
          <Button disabled={!offset} onClick={() => setOffset(offset - PAGE_SIZE)}>Newer</Button>
          <Button disabled={offset + PAGE_SIZE >= data.total} onClick={() => setOffset(offset + PAGE_SIZE)}>Older</Button>
          <span>{offset + 1} to {Math.min(offset + PAGE_SIZE, data.total)} of {data.total}</span>
        </div> : undefined}>
        {list.isError ? <NoServer unknown='what readers reported' onRetry={() => void list.refetch()} retrying={list.isFetching} />
          : loading ? <LoadingShape lines={6} />
            : data.mistakes.length ? <ul className={styles.rows} aria-label='Reported mistakes'>{data.mistakes.map(one => <OneRow key={one.id} one={one} keptDays={data.setup.kept_days} />)}</ul>
              : show === 'done' ? <Empty heading='Nothing is done yet'>What you have answered or published shows up here.</Empty>
                : open ? <Empty>No mistakes are waiting.</Empty>
                  : <Empty heading='No one has reported anything'>When it is on, what readers report shows up here.</Empty>}
      </Box>
      <Box title='How it works'>
        <ol className={styles.steps}>
          <li>A reader uses “Report a mistake” on any page.</li>
          <li>You check it against the report.</li>
          <li>If they’re right, you fix it and say so on the site.</li>
        </ol>
      </Box>
    </div>
    {data && <WhatItNeeds open={asking} on={!!open} setup={data.setup} website={website} onClose={() => setAsking(false)} />}
  </>;
}

function OneRow({ one, keptDays }: { one: MistakeRow; keptDays: number }) {
  const { state } = one;
  return (
    <li>
      <div>
        <h3>{one.title} <AdminTag tone={state === 'new' ? 'amber' : state === 'they_right' ? 'green' : 'grey'}>{state === 'new' ? 'New' : VERDICTS[state]}</AdminTag></h3>
        <p className={styles.said}>{one.message === null ? `Their words were deleted after ${keptDays} days.` : `“${one.message}”`}</p>
        <p className={styles.by}>{SAID_BY[one.sender]}, {day(one.received_at)}{one.started && '. Saved for later'}</p>
      </div>
      <ButtonLink kind={state === 'new' ? 'main' : 'other'} href={`/admin/readers/mistakes/${one.id}`}>
        {state === 'new' ? 'Check it' : 'Open'}<span className='sr-only'>: {one.title}</span>
      </ButtonLink>
    </li>
  );
}

/** It can't be switched on from here: two of the settings are read when the server starts and when the website is built. */
function WhatItNeeds({ open, on, setup, website, onClose }: { open: boolean; on: boolean; setup: Setup; website: boolean; onClose: () => void }) {
  const needs = [
    { there: setup.tables, what: 'The tables', how: 'The new version of the server has to be out, and its database step run.' },
    { there: setup.email, what: 'The email settings', how: <>On the server: <code>SMTP_HOST</code> and the settings beside it. Without them nobody gets an answer.</> },
    { there: setup.server, what: 'The server’s setting', how: <>On the server: <code>AUDITGAVA_CORRECTIONS_ENABLED=true</code>. Then restart it.</> },
    { there: website, what: 'The website’s setting', how: <>On Vercel: <code>AUDITGAVA_CORRECTIONS_ENABLED=true</code> and <code>NEXT_PUBLIC_AUDITGAVA_CORRECTIONS_ENABLED=true</code>. Then put the website out again.</> },
  ];
  const missing = needs.filter(need => !need.there).length;
  return (
    <Dialog open={open} title={on ? 'What is missing' : 'Turn on “Report a mistake”'} onClose={onClose} actions={<Button kind='main' onClick={onClose}>Close</Button>}>
      <p>This page can’t switch it on by itself. It needs these four things, in this order. {missing === 4 ? 'None of them is there yet.' : `${missing} ${missing === 1 ? 'is' : 'are'} missing.`}</p>
      <ol className={styles.needs}>
        {needs.map(need => <li key={need.what}>
          <span><b>{need.what}</b>{!need.there && <small>{need.how}</small>}</span>
          <AdminTag tone={need.there ? 'green' : 'amber'}>{need.there ? 'Ready' : 'Missing'}</AdminTag>
        </li>)}
      </ol>
    </Dialog>
  );
}
