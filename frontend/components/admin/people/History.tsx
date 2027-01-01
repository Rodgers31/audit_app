'use client';

import { useEffect, useState } from 'react';
import { saveTable } from '@/app/audits/saveCsv';
import { Dialog, Facts, FilterChips, LoadingShape, NoServer } from '@/components/admin/kit';
import { Box, Button, ButtonLink } from '@/components/kit';
import { COLUMNS, asTable, byDay, dayOf, doer, sentence, useHistory, type Group, type HistoryEntry } from '@/lib/admin/history';
import { clock, zoneName } from '@/lib/admin/nights';
import ForThisAdmin from './ForThisAdmin';
import styles from './people.module.css';

const FILTERS: readonly { value: Group; label: string }[] = [
  { value: 'everything', label: 'Everything' }, { value: 'posts', label: 'Posts' }, { value: 'data', label: 'Data' },
  { value: 'people', label: 'People' }, { value: 'settings', label: 'Settings' },
];

export default function History() {
  return <ForThisAdmin><WhoChangedWhat /></ForThisAdmin>;
}

function WhoChangedWhat() {
  const [group, setGroup] = useState<Group>('everything');
  const [open, setOpen] = useState<HistoryEntry | null>(null);
  // The reader's own zone is only known in their browser.
  const [zone, setZone] = useState('');
  useEffect(() => setZone(zoneName()), []);
  const history = useHistory(group);
  const entries = history.data?.pages.flatMap(page => page.entries) ?? [];
  const olderFailed = history.isFetchNextPageError;

  return <>
    <Box title='Who changed what' line={`Newest first.${zone && ` Times are ${zone}.`}`}
      foot={entries.length > 0 && <>
        <Button onClick={() => saveTable(`history-${group}`, COLUMNS, asTable(entries))}>Download the list</Button>
        {history.hasNextPage && <Button disabled={history.isFetchingNextPage} onClick={() => history.fetchNextPage()}>Show older</Button>}
        {olderFailed && <span role='alert'>The older ones didn’t load. Try again.</span>}
      </>}>
      <FilterChips label='What to show' items={FILTERS} value={group} onChange={setGroup} />
      <div className={styles.days} aria-busy={history.isFetching && !history.isPending}>
        {history.isError && !entries.length ? <div className={styles.gap}><NoServer unknown='who changed what' onRetry={() => history.refetch()} retrying={history.isFetching} /></div>
          : history.isPending ? <div className={styles.gap}><LoadingShape lines={6} block={false} /></div>
            : !entries.length ? <p className={styles.gap}>Nothing has been written down here yet.</p>
              : byDay(entries).map(({ day, entries }) => (
                <section key={day} aria-label={day}>
                  <h3>{day}</h3>
                  <ol>{entries.map(entry => (
                    <li key={entry.key} className={styles.entry}>
                      <time dateTime={entry.at}>{clock(entry.at)}</time>
                      <b>{doer(entry)}</b>
                      <span>{sentence(entry)}</span>
                      <button type='button' className={styles.open} onClick={() => setOpen(entry)}>Open<span className='sr-only'>: {sentence(entry)}, {clock(entry.at)}</span></button>
                    </li>
                  ))}</ol>
                </section>
              ))}
      </div>
    </Box>
    <TheEntry entry={open} zone={zone} onClose={() => setOpen(null)} />
  </>;
}

const ROLE = { admin: 'Admin', citizen: 'Reader' } as Record<string, string>;
const roleWords = (roles: string[] | null) => roles && (roles.map(role => ROLE[role] ?? 'Another role').join(', ') || 'None');

function TheEntry({ entry, zone, onClose }: { entry: HistoryEntry | null; zone: string; onClose: () => void }) {
  if (!entry) return <Dialog open={false} title='' actions={null} onClose={onClose} />;
  const facts = [
    { label: 'When', value: `${dayOf(entry.at)}, ${clock(entry.at)}${zone && ` ${zone}`}` },
    { label: 'Who', value: entry.who === 'admin' && entry.who_address ? `Another admin, ${entry.who_address}` : doer(entry) },
    { label: 'About', value: entry.about },
    { label: 'Before', value: roleWords(entry.roles_before) },
    { label: 'After', value: roleWords(entry.roles_after) },
    { label: 'Reason', value: entry.reason },
  ].filter(fact => fact.value);
  const where = entry.post_id ? { href: `/admin/posts/${entry.post_id}`, label: 'See the post' }
    : entry.person_id ? { href: `/admin/settings/people?person=${entry.person_id}`, label: 'See the person' }
      : entry.request_id ? { href: '/admin/settings/privacy', label: 'See the requests' } : null;
  return (
    <Dialog open title={sentence(entry)} onClose={onClose} actions={<>{where && <ButtonLink kind='main' href={where.href}>{where.label}</ButtonLink>}<Button onClick={onClose}>Close</Button></>}>
      <div className={styles.gap}><Facts items={facts} /></div>
    </Dialog>
  );
}
