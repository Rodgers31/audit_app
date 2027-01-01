'use client';

import { useEffect, useState } from 'react';
import { AdminTag, FilterChips, LoadingShape, NoServer } from '@/components/admin/kit';
import { Button, SearchField, SourceLine } from '@/components/kit';
import { sourceOf, useFigures, type Figure, type FigureGroup } from './posts';
import styles from './posts.module.css';

const GROUPS = [
  { value: 'newest', label: 'Newest' }, { value: 'counties', label: 'Counties' }, { value: 'audits', label: 'Audits' },
  { value: 'debt', label: 'Debt' }, { value: 'budget', label: 'Budget' },
] as const;
type Group = (typeof GROUPS)[number]['value'];
const SHOWN = 4;

/** Every figure on the site that a post can start from: type a place, or pick a subject. */
export default function FigurePicker({ picked, onPick }: { picked: Figure | null; onPick: (figure: Figure) => void }) {
  const [group, setGroup] = useState<Group>('newest');
  const [typed, setTyped] = useState(''), [q, setQ] = useState('');
  const [page, setPage] = useState(1), [all, setAll] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => { setQ(typed.trim()); setPage(1); }, 250);
    return () => clearTimeout(timer);
  }, [typed]);
  const { data, error, refetch, isFetching } = useFigures(group === 'newest' ? null : group as FigureGroup, q, page);
  const found = data ? all || page > 1 ? data.figures : data.figures.slice(0, SHOWN) : [];
  // The one in use is always in sight, whatever the list shows.
  const rows = picked ? [picked, ...found.filter(figure => figure.key !== picked.key)] : found;
  return (
    <div className={styles.picker}>
      <SearchField label='Type a county, a ministry or a word' value={typed} onChange={setTyped} maxLength={80} />
      <FilterChips label='Which figures' items={GROUPS} value={group} onChange={next => { setGroup(next); setPage(1); setAll(false); }} />
      {!data && !error && <LoadingShape label='Loading the figures' lines={8} block={false} />}
      {error && !data && <NoServer unknown='which figures are on the site' onRetry={() => void refetch()} retrying={isFetching} />}
      {data && <>
        {data.unread.includes('audit_findings') && <p role='status' className={styles.why}>We can’t read the audit findings right now, so they aren’t in this list.</p>}
        {rows.length ? (
          <ul aria-label='Figures' aria-busy={isFetching || undefined} className={styles.figures}>
            {rows.map(figure => (
              <li key={figure.key} data-picked={figure.key === picked?.key || undefined}>
                <div><b>{figure.sentence.replace(/\.$/, '')}</b><SourceLine {...sourceOf({ figure, sources: [] })!} /></div>
                {figure.key === picked?.key ? <AdminTag tone='green'>Picked</AdminTag>
                  : <Button onClick={() => onPick(figure)}>Use it<span className='sr-only'>: {figure.sentence}</span></Button>}
              </li>
            ))}
          </ul>
        ) : null}
        {!found.length && <p role='status'>No figure on the site matches that.</p>}
        {(all || page > 1) && data.pages > 1 ? (
          <div className={styles.pages}>
            <Button disabled={page === 1 || isFetching} onClick={() => setPage(page - 1)}>Previous</Button>
            <span>Page {data.page} of {data.pages}</span>
            <Button disabled={page >= data.pages || isFetching} onClick={() => setPage(page + 1)}>Next</Button>
          </div>
        ) : !all && data.total > SHOWN && <div><Button onClick={() => setAll(true)}>Show more</Button></div>}
      </>}
    </div>
  );
}
