'use client';

import Link from 'next/link';
import { AdminPage, LoadingShape, MarkKey, NoServer, StateMark, markOf, marksOf } from '@/components/admin/kit';
import { Box, ButtonLink } from '@/components/kit';
import { nightDate, nightDay, useNights } from '@/lib/admin/nights';
import { addPage, canBeAdded, useNewReports, type NewReports } from '@/lib/admin/newReports';
import { useRunPlace, WHOLE_LOAD } from '@/lib/admin/runs';
import { inOrder, missed, oneSite, publisherOf, saidOf, useSources, usualTime, type Held } from '@/lib/admin/sources';
import { sourceLabel } from '@/lib/admin/sourceLabels';
import type { Night } from '@/components/admin/kit';
import { UNKNOWN } from './parts';
import styles from './data.module.css';

/** "19 of 37 misses came from one site." Worked out from the nights, and only when one site is behind most of them. */
function OneSite({ nights, reports }: { nights: readonly Night[]; reports: NewReports | undefined }) {
  const found = oneSite(nights);
  if (!found) return null;
  // Only when a newer report than ours is out there. Adding the one we hold again would do nothing.
  const canAdd = nights.some(night => night.sources.some(row => missed(row) && publisherOf(row.source) === found.publisher && canBeAdded(reports, row.source)));
  return (
    <Box caption='Where the misses came from'>
      <div className={styles.misses}>
        <strong>{found.from} of {found.of}</strong>
        <div>
          <p><b>misses since {nightDate(nights.at(-1)!.due_at)} came from one site, the {found.publisher}’s.</b></p>
          {found.slowAndHuman ? <p>It is often slow, or asks visitors to prove they are human. Our computer never gets past that.{canAdd && ' You can: open the report in your browser, save it, and add it here.'}</p>
            : canAdd && <p>You can open the report in your browser, save it, and add it here.</p>}
        </div>
        {canAdd && <ButtonLink kind='main' href={addPage()}>Add a report</ButtonLink>}
      </div>
    </Box>
  );
}

function Newest({ held, waiting }: { held: Held | undefined; waiting: boolean }) {
  if (waiting) return null;
  return <>{!held || held.held === null ? UNKNOWN : held.report?.words ?? 'We hold no report yet'}</>;
}

/** Every source by every night. On a phone each source is a card with its own marks. */
function Nights({ nights }: { nights: readonly Night[] }) {
  const { data: held, isPending } = useSources();
  const oldestFirst = [...nights].reverse();
  const rows = inOrder(nights[0].sources);
  // The roles are written out because a table drawn as cards loses its own.
  return (
    <table role='table' aria-label={`The last ${nights.length} nights`} className={styles.nights}>
      <thead role='rowgroup'>
        <tr role='row'>
          <th role='columnheader' scope='col'>Source</th>
          <th role='columnheader' scope='col'>Newest report we hold</th>
          {oldestFirst.map(night => (
            <th key={night.night} role='columnheader' scope='col'>
              <Link href={`/admin/data/nights/${night.night}`} aria-label={`The night of ${nightDate(night.due_at)}`}>{nightDay(night.due_at)}</Link>
            </th>
          ))}
        </tr>
      </thead>
      <tbody role='rowgroup'>
        {rows.map(({ source }) => (
          <tr key={source} role='row'>
            <th role='rowheader' scope='row'>
              <Link href={`/admin/data/sources/${source}`}>{sourceLabel(source)}</Link>
              <span>{publisherOf(source)}</span>
            </th>
            <td role='cell'><Newest held={held?.[source]} waiting={isPending} /></td>
            {oldestFirst.map(night => {
              const row = night.sources.find(one => one.source === source);
              return (
                <td key={night.night} role='cell'>
                  {/* The dates above lead to the same nights, so the keyboard skips 210 more stops. */}
                  <Link href={`/admin/data/nights/${night.night}`} prefetch={false} tabIndex={-1} aria-label={`${sourceLabel(source)}, ${nightDate(night.due_at)}: ${saidOf(row)}`}>
                    {row?.state ? <StateMark mark={markOf(row.state)} size={18} label='' /> : <i className={styles.noMark} />}
                  </Link>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function Page() {
  const { data, error, isFetching, refetch } = useNights();
  const nights = data?.nights;
  // Its answer decides how tall the first box is, so the page is drawn once it is known, or can't be.
  const reports = useNewReports();
  const { data: load, isPending } = useRunPlace(WHOLE_LOAD);
  return (
    <AdminPage at='/admin/data' actions={load?.can_run ? <ButtonLink href='/admin/data/run/all'>Run the load now</ButtonLink> : isPending && <span className={styles.room} />} line={nights?.length ? `${nights[0].sources_total} sources, read every night at ${usualTime(nights)}. This is what loaded and what didn’t.` : undefined}>
      {nights?.length && !reports.isLoading ? <>
        <OneSite nights={nights} reports={reports.data} />
        <Box key='nights' flush title={`The last ${nights.length} nights`} line='Pick a source or a night to see what happened.' meta={<div className={styles.keyAbove}><MarkKey marks={marksOf(nights.flatMap(night => night.sources))} /></div>}>
          <Nights nights={nights} />
          <div className={styles.keyBelow}><MarkKey marks={marksOf(nights.flatMap(night => night.sources))} /></div>
        </Box>
      </> : (
        <Box key='waiting' caption='This page'>
          {error ? <NoServer unknown='how the nights went' onRetry={() => void refetch()} retrying={isFetching} /> : <LoadingShape lines={12} />}
        </Box>
      )}
    </AdminPage>
  );
}
