'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AdminPage, DangerButton, Dialog, DoneMessage, Empty, LoadingShape, NoServer, Row, RowNumber, Rows } from '@/components/admin/kit';
import { Box, Button, Field } from '@/components/kit';
import {
  useDecision, useDeletedFindings, useNeedsLook, useUnreadFiles, whyRefused,
  type Decision, type FileGroup, type HeldBack, type NeedsLook, type Part,
} from '@/lib/admin/sources';
import { Out, Pager, UNKNOWN } from '../parts';
import styles from '../data.module.css';

const number = (value: number) => value.toLocaleString('en-GB');
const month = (moment: string) => new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(moment));

/** What the admin is being asked. Nothing happens before they answer. */
type Asking = { what: 'page' | 'delete'; finding: HeldBack } | { what: 'clear'; ids: number[] };

/** "9,539 findings are on the site. 2 are held back until you decide." A part we can't read is left out, and never a 0. */
function countsLine({ on_the_site: shown, held_back: held }: NeedsLook): string {
  return [
    shown !== null && `${number(shown)} finding${shown === 1 ? ' is' : 's are'} on the site.`,
    held && (held.total ? `${number(held.total)} ${held.total === 1 ? 'is' : 'are'} held back until you decide.` : 'None are held back.'),
  ].filter(Boolean).join(' ') || UNKNOWN;
}

function HeldBackBox({ part, deleted, deletedOpen, onPage, onAsk, onDeleted }: {
  part: Part<HeldBack> | null; deleted: number | null; deletedOpen: boolean;
  onPage: (page: number) => void; onAsk: (asking: Asking) => void; onDeleted: () => void;
}) {
  return (
    <Box title='Findings held back'
      foot={deleted ? <Button aria-expanded={deletedOpen} onClick={onDeleted}>{deletedOpen ? 'Hide the deleted ones' : `See ${number(deleted)} deleted`}</Button> : undefined}>
      {!part ? `${UNKNOWN}.` : !part.total ? <Empty>No finding is held back.</Empty> : <>
        <ul className={styles.heldBack}>
          {part.items.map(finding => {
            const { id, place, year, reason, words, url } = finding;
            const which = <span className='sr-only'>: {place}, {year}</span>;
            return <li key={id}>
              <h3>{place}, {year}</h3>
              <p>{reason.text}</p>
              {/* Codes are not the report's words, so they get no quote marks. */}
              {words && <blockquote>{reason.code === 'finding_text_unreadable_cid' ? words : `“${words}”`}</blockquote>}
              <div className={styles.buttons}>
                {url && <Out href={url}>Open the report</Out>}
                {reason.code === 'no_page_reference' && <Button onClick={() => onAsk({ what: 'page', finding })}>Add the page{which}</Button>}
                <DangerButton onClick={() => onAsk({ what: 'delete', finding })}>Delete it{which}</DangerButton>
              </div>
            </li>;
          })}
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

function FilesBox({ files, open, onOpen, onAsk }: { files: NeedsLook['files']; open: boolean; onOpen: () => void; onAsk: (asking: Asking) => void }) {
  return (
    <Box title='Old files we couldn’t read' meta={files && <strong className={styles.total}>{number(files.total)}</strong>}>
      {!files ? `${UNKNOWN}.` : !files.total ? <Empty>No file is waiting for a look.</Empty> : <>
        <Rows>
          {files.groups.map(group => <Row key={group.publisher} title={group.publisher} note={added(group)} start={<RowNumber value={group.count} />} />)}
        </Rows>
        {files.used_by_findings === 0 && <p className={styles.note}>No finding on the site uses any of them. You can clear them from the list.</p>}
        <div className={styles.buttons}>
          <Button aria-expanded={open} onClick={onOpen}>{open ? 'Hide them' : `See all ${number(files.total)}`}</Button>
          {files.used_by_findings === 0 && <Button onClick={() => onAsk({ what: 'clear', ids: files.ids })}>Clear the list</Button>}
        </div>
      </>}
    </Box>
  );
}

function AllFiles() {
  const [page, setPage] = useState(1);
  const { data, error, isFetching, refetch } = useUnreadFiles(page);
  const list = useShown();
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

/** Opens under its button, so show it, and say so to a screen reader. */
function useShown() {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { list.current?.querySelector('h2')?.focus(); }, []);
  return list;
}

function Deleted({ busy, onBringBack }: { busy: boolean; onBringBack: (id: number) => void }) {
  const [page, setPage] = useState(1);
  const { data, error, isFetching, refetch } = useDeletedFindings(page);
  const list = useShown();
  return (
    <div ref={list}>
      <Box title='Deleted findings' line='They never show on the site. Newest first.'>
        {data ? <>
          <ul className={styles.heldBack}>
            {data.items.map(({ id, place, year, words }) => (
              <li key={id}>
                <h3>{place}, {year}</h3>
                {words && <blockquote>{words.startsWith('(cid:') ? words : `“${words}”`}</blockquote>}
                <Button disabled={busy} onClick={() => onBringBack(id)}>Bring it back<span className='sr-only'>: {place}, {year}</span></Button>
              </li>
            ))}
          </ul>
          <Pager part={data} what='Deleted findings' onPage={setPage} />
        </> : error ? <NoServer unknown='which findings were deleted' onRetry={() => void refetch()} retrying={isFetching} /> : <LoadingShape lines={4} />}
      </Box>
    </div>
  );
}

/** Asks, and stays open with the reason when the answer is no. */
function Ask({ asking, busy, error, onDecide, onClose }: { asking: Asking; busy: boolean; error: unknown; onDecide: (next: Decision) => void; onClose: () => void }) {
  const [page, setPage] = useState('');
  // The keyboard goes back to the button that asked, if it is still there.
  const [from] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => () => { if (from?.isConnected) from.focus({ preventScroll: true }); }, [from]);
  const wrong = error ? <p role='alert' className={styles.refused}>{whyRefused(error)}</p> : null;
  const out = (words: string) => <Button disabled={busy} onClick={onClose}>{words}</Button>;
  if (asking.what === 'clear') return (
    <Dialog open title='Clear the list?' onClose={onClose}
      actions={<><Button kind='main' disabled={busy} onClick={() => onDecide(asking)}>Clear the list</Button>{out('Not now')}</>}>
      <p>{asking.ids.length === 1 ? '1 file leaves' : `${number(asking.ids.length)} files leave`} this list. We keep the files. One that fails later shows up here as new.</p>
      {wrong}
    </Dialog>
  );
  const { id, place, year } = asking.finding;
  if (asking.what === 'delete') return (
    <Dialog open title='Delete this finding?' onClose={onClose}
      actions={<><DangerButton disabled={busy} onClick={() => onDecide({ what: 'delete', id })}>Delete it</DangerButton>{out('Keep it')}</>}>
      <p>{place}, {year}. It leaves this list and never shows on the site. You can bring it back.</p>
      {wrong}
    </Dialog>
  );
  const typed = /^[1-9]\d{0,3}$/.test(page.trim()) ? Number(page) : null;
  const add = (event?: FormEvent) => { event?.preventDefault(); if (typed && !busy) onDecide({ what: 'page', id, page: typed }); };
  return (
    <Dialog open title='Add the page' onClose={onClose}
      actions={<><Button kind='main' disabled={!typed || busy} onClick={() => add()}>{busy ? 'Checking the report' : 'Add it'}</Button>{out('Not now')}</>}>
      <form onSubmit={add} className={styles.ask}>
        <p>{place}, {year}. We check that the finding’s words are on that page. If they are, it goes on the site.</p>
        <Field label='Page number' hint='Count from the first page of the PDF, as your PDF reader does.' inputMode='numeric' autoComplete='off' maxLength={4}
          value={page} onChange={event => setPage(event.target.value)} />
        {wrong}
      </form>
    </Dialog>
  );
}

const DONE: Record<Decision['what'], string> = {
  page: 'It’s on the site. Some pages take up to a day to show it.', delete: 'Deleted. It never shows on the site.',
  'bring-back': 'It’s back on the list.', clear: 'The list is cleared.',
};

export default function Page() {
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<'files' | 'deleted' | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [done, setDone] = useState<Decision | null>(null);
  const { data, error, isFetching, refetch } = useNeedsLook(page);
  const decision = useDecision();
  const held = data?.held_back;
  // The last one on this page was decided, so there is nothing here to show.
  useEffect(() => { if (held && held.total > 0 && !held.items.length && page > 1) setPage(1); }, [held, page]);

  // The buttons can be far down a phone's page, and this stands at the top of it.
  const said = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!done) return;
    said.current?.scrollIntoView?.({ block: 'center' });
    said.current?.focus({ preventScroll: true });
  }, [done]);

  const decide = async (next: Decision) => {
    if (decision.isPending) return;
    setDone(null);
    try {
      await decision.mutateAsync(next);
      setDone(next);
      setAsking(null);
      if (next.what === 'clear') setOpen(null);
    } catch { /* said where it was asked */ }
  };
  const ask = (next: Asking) => { decision.reset(); setDone(null); setAsking(next); };
  const toggle = (which: 'files' | 'deleted') => setOpen(open === which ? null : which);

  return (
    <AdminPage at='/admin/data/needs-a-look' line={<span className={styles.counts}>{data ? countsLine(data) : '\u00a0'}</span>}>
      {done && <div ref={said} tabIndex={-1}><DoneMessage undoing={decision.isPending} onUndo={done.what === 'delete' ? () => void decide({ what: 'bring-back', id: done.id }) : undefined}>{DONE[done.what]}</DoneMessage></div>}
      {/* Bringing one back has no box of its own to say this in. */}
      {!asking && decision.isError && <p role='alert' className={styles.refused}>{whyRefused(decision.error)}</p>}
      {data ? <>
        <div className={styles.twoEvenBoxes}>
          <HeldBackBox part={data.held_back} deleted={data.deleted} deletedOpen={open === 'deleted'} onPage={setPage} onAsk={ask} onDeleted={() => toggle('deleted')} />
          <FilesBox files={data.files} open={open === 'files'} onOpen={() => toggle('files')} onAsk={ask} />
        </div>
        {open === 'files' && <AllFiles />}
        {open === 'deleted' && !!data.deleted && <Deleted busy={decision.isPending} onBringBack={id => void decide({ what: 'bring-back', id })} />}
      </> : (
        <Box key='waiting' caption='This page'>
          {error ? <NoServer unknown='what needs a look' onRetry={() => void refetch()} retrying={isFetching} /> : <LoadingShape lines={9} />}
        </Box>
      )}
      {asking && <Ask asking={asking} busy={decision.isPending} error={decision.error} onDecide={next => void decide(next)}
        onClose={() => { if (!decision.isPending) { setAsking(null); decision.reset(); } }} />}
    </AdminPage>
  );
}
