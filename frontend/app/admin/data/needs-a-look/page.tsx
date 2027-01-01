'use client';

import { useEffect, useRef, useState } from 'react';
import { AdminPage, Empty, LoadingShape, NoServer, Row, RowNumber, Rows } from '@/components/admin/kit';
import { Box, Button } from '@/components/kit';
import { useNeedsLook, useUnreadFiles, type FileGroup, type HeldBack, type NeedsLook, type Part } from '@/lib/admin/sources';
import { Out, Pager, UNKNOWN } from '../parts';
import styles from '../data.module.css';

const number = (value: number) => value.toLocaleString('en-GB');
const month = (moment: string) => new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(moment));

/** "9,539 findings are on the site. 2 are held back." A part we can't read is left out, and never a 0. */
function countsLine({ on_the_site: shown, held_back: held }: NeedsLook): string {
  return [
    shown !== null && `${number(shown)} finding${shown === 1 ? ' is' : 's are'} on the site.`,
    held && (held.total ? `${number(held.total)} ${held.total === 1 ? 'is' : 'are'} held back.` : 'None are held back.'),
  ].filter(Boolean).join(' ') || UNKNOWN;
}

function HeldBackBox({ part, onPage }: { part: Part<HeldBack> | null; onPage: (page: number) => void }) {
  return (
    <Box title='Findings held back'>
      {!part ? `${UNKNOWN}.` : !part.total ? <Empty>No finding is held back.</Empty> : <>
        <ul className={styles.heldBack}>
          {part.items.map(({ id, place, year, reason, words, url }) => (
            <li key={id}>
              <h3>{place}, {year}</h3>
              <p>{reason.text}</p>
              {/* Codes are not the report's words, so they get no quote marks. */}
              {words && <blockquote>{reason.code === 'finding_text_unreadable_cid' ? words : `“${words}”`}</blockquote>}
              {url && <Out href={url}>Open the report</Out>}
            </li>
          ))}
        </ul>
        <Pager part={part} what='Findings held back' onPage={onPage} />
      </>}
    </Box>
  );
}

function added({ first_added: first, last_added: last }: FileGroup): string | undefined {
  if (!first || !last) return undefined;
  return month(first) === month(last) ? `Added ${month(first)}` : `Added ${month(first)} to ${month(last)}`;
}

function FilesBox({ files, open, onOpen }: { files: NeedsLook['files']; open: boolean; onOpen: () => void }) {
  return (
    <Box title='Old files we couldn’t read' meta={files && <strong className={styles.total}>{number(files.total)}</strong>}>
      {!files ? `${UNKNOWN}.` : !files.total ? <Empty>We could read every file.</Empty> : <>
        <Rows>
          {files.groups.map(group => <Row key={group.publisher} title={group.publisher} note={added(group)} start={<RowNumber value={group.count} />} />)}
        </Rows>
        {files.used_by_findings === 0 && <p className={styles.note}>No finding on the site uses any of them.</p>}
        <div><Button aria-expanded={open} onClick={onOpen}>{open ? 'Hide them' : `See all ${number(files.total)}`}</Button></div>
      </>}
    </Box>
  );
}

function AllFiles() {
  const [page, setPage] = useState(1);
  const { data, error, isFetching, refetch } = useUnreadFiles(page);
  const list = useRef<HTMLDivElement>(null);
  // The list opens under the button, so show it, and say so to a screen reader.
  useEffect(() => { list.current?.querySelector('h2')?.focus(); }, []);
  return (
    <div ref={list}>
      <Box title='All the files we couldn’t read' line='Newest first.'>
        {data ? <>
          <ul className={styles.files}>
            {data.items.map(file => (
              <li key={file.id}>
                {file.url ? <a href={file.url} target='_blank' rel='noopener noreferrer'>{file.title}<span className='sr-only'>, opens in a new tab</span></a> : <span>{file.title}</span>}
                <span>{file.publisher}{file.added && `, added ${month(file.added)}`}</span>
              </li>
            ))}
          </ul>
          <Pager part={data} what='The files' onPage={setPage} />
        </> : error ? <NoServer unknown='which files these are' onRetry={() => void refetch()} retrying={isFetching} /> : <LoadingShape lines={12} />}
      </Box>
    </div>
  );
}

export default function Page() {
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const { data, error, isFetching, refetch } = useNeedsLook(page);
  return (
    <AdminPage at='/admin/data/needs-a-look' line={data ? countsLine(data) : '\u00a0'}>
      {data ? <>
        <div className={styles.twoEvenBoxes}>
          <HeldBackBox part={data.held_back} onPage={setPage} />
          <FilesBox files={data.files} open={open} onOpen={() => setOpen(!open)} />
        </div>
        {open && <AllFiles />}
      </> : (
        <Box key='waiting' caption='This page'>
          {error ? <NoServer unknown='what needs a look' onRetry={() => void refetch()} retrying={isFetching} /> : <LoadingShape lines={9} />}
        </Box>
      )}
    </AdminPage>
  );
}
