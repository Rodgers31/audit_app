'use client';

import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { AdminTag, DangerButton, Dialog, DoneMessage, Empty, Facts, FilterChips, LoadingShape, NoServer, NoticeBar, Row, Rows, Tick, type TagTone } from '@/components/admin/kit';
import PrivacyReview from '@/components/admin/social/PrivacyReview';
import { Box, Button, ButtonLink, Field } from '@/components/kit';
import { useDataRequest, useDataRequests, useRequestStep, type Covers, type DataRequest, type Step } from '@/lib/admin/dataRequests';
import { useAdminCount, whyNot } from '@/lib/admin/people';
import { privacyApi } from '@/lib/api/socialPrivacy';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import ForThisAdmin from './ForThisAdmin';
import styles from './people.module.css';

const STEPS = [
  ['Someone asks', 'To see what we hold about them, or to be deleted'],
  ['You pick what it covers', 'Their account, their sign-up, messages they sent'],
  ['A second admin agrees', 'So no one person can delete someone’s data'],
  ['It’s done and recorded', 'The record keeps the date, not their details'],
] as const;

const TAGS: Record<DataRequest['state'], { tone: TagTone; word: string }> = {
  needs_second: { tone: 'amber', word: 'Needs a second admin' }, unfinished: { tone: 'red', word: 'Not finished' },
  to_answer: { tone: 'amber', word: 'To answer' }, done: { tone: 'green', word: 'Done' },
  answered: { tone: 'green', word: 'Answered' }, dropped: { tone: 'grey', word: 'Dropped' },
};
const KIND = { delete: 'Delete their data', see: 'See their data' } as const;
const COVERS: Record<Covers, string> = { account: 'Their account', sign_up: 'Their sign-up', messages: 'Messages they sent' };

const day = (date: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(date));
/** A date with no time is the same day everywhere. */
const plainDay = (date: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
const today = () => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const DONE: Record<Step['step'], string> = {
  add: 'The request is on the list.', agree: 'Done. Their data is deleted.', finish: 'Done. Their data is deleted.',
  copy: 'Saved on this computer. Send it to the person who asked, then mark the request as answered.',
  answered: 'The request is answered.', dropped: 'The request is dropped.',
};
const DIDNT_WORK = 'That didn’t work, and we can’t tell how far it got. Look at the request again.';

/** Requests Facebook sends us itself. They have their own steps, so they have their own box. */
function useFacebookRequests() {
  const { isAdmin } = useAdmin();
  const { user } = useAuth();
  return useQuery({
    queryKey: ['admin', 'social', user?.id, 'privacy', 1], enabled: isAdmin && !!user?.id, gcTime: 0, retry: false, refetchOnWindowFocus: false,
    queryFn: ({ signal }) => privacyApi.queue(1, signal),
  });
}

export default function Privacy() {
  return <ForThisAdmin><Requests /></ForThisAdmin>;
}

function Requests() {
  const admins = useAdminCount();
  const requests = useDataRequests();
  const facebook = useFacebookRequests();
  const step = useRequestStep();
  const [adding, setAdding] = useState(false);
  const [opened, setOpened] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const take = async (next: Step) => {
    try {
      await step.mutateAsync(next);
      setAdding(false);
      setOpened(null);
      setDone(DONE[next.step]);
    } catch { /* said in the box that asked */ }
  };
  const close = () => { if (!step.isPending) { setAdding(false); setOpened(null); } };
  const start = (open: () => void) => { step.reset(); setDone(null); open(); };
  const add = <Button onClick={() => start(() => setAdding(true))}>Add a request that came by email</Button>;
  const rows = requests.data?.requests;
  const fromFacebook = facebook.data?.total;

  return <>
    {done && <DoneMessage>{done}</DoneMessage>}
    {admins.data === 1 && <NoticeBar lead='You’re the only admin, so a request to delete can’t be finished.'
      action={<ButtonLink href='/admin/settings/people'>Add an admin</ButtonLink>}>Add a second one first.</NoticeBar>}
    <div className={styles.two}>
      <Box title='Requests' foot={rows?.length || (fromFacebook !== 0 && !facebook.isPending) ? add : undefined}>
        {requests.isError ? <NoServer unknown='who has asked' onRetry={() => requests.refetch()} retrying={requests.isFetching} />
          : !rows || facebook.isPending ? <LoadingShape lines={3} />
            : rows.length ? <Rows label='Requests'>{rows.map(one => (
              <Row key={one.id} title={KIND[one.kind]} tag={<AdminTag tone={TAGS[one.state].tone}>{TAGS[one.state].word}</AdminTag>}
                note={<span className={styles.address}>{[one.hidden_address, one.finished_at ? `${TAGS[one.state].word} ${day(one.finished_at)}` : one.asked_on && `Asked ${plainDay(one.asked_on)}`].filter(Boolean).join('. ')}</span>}>
                <Button onClick={() => start(() => setOpened(one.id))}>Open<span className='sr-only'> the request{one.hidden_address && ` from ${one.hidden_address}`}</span></Button>
              </Row>
            ))}</Rows>
              : fromFacebook === 0 ? <Empty heading='No one has asked' action={add}>When someone asks to see or delete their data, it shows up here.</Empty>
                : <p>No one has asked by email.</p>}
        {facebook.isError && <div role='alert' className={styles.form}>
          <p>We can’t tell right now whether anyone asked through Facebook.</p>
          <div><Button disabled={facebook.isFetching} onClick={() => facebook.refetch()}>Try again</Button></div>
        </div>}
      </Box>
      <Box title='What happens to a request'>
        <ol className={styles.steps}>{STEPS.map(([title, note]) => <li key={title}><b>{title}</b><span>{note}</span></li>)}</ol>
      </Box>
    </div>
    {!!fromFacebook && <Box title='Requests from Facebook'><PrivacyReview /></Box>}
    {adding && <AddRequest messages={requests.data?.messages ?? null} busy={step.isPending} error={step.error} onAdd={request => take({ step: 'add', request })} onClose={close} />}
    {opened && <OneRequest id={opened} busy={step.isPending} error={step.error} onStep={take} onClose={close} />}
  </>;
}

function AddRequest({ messages, busy, error, onAdd, onClose }: {
  /** Can we hold any yet? `null` while we can’t tell. */
  messages: boolean | null; busy: boolean; error: unknown; onAdd: (request: { email: string; kind: DataRequest['kind']; covers: Covers[]; asked_on: string }) => void; onClose: () => void;
}) {
  const [email, setEmail] = useState('');
  const [kind, setKind] = useState<DataRequest['kind']>('delete');
  const [picked, setCovers] = useState<Covers[]>(['account', 'sign_up', 'messages']);
  const covers = picked.filter(part => part !== 'messages' || messages);
  const [askedOn, setAskedOn] = useState(today);
  const ready = email.includes('@') && covers.length > 0 && askedOn && askedOn <= today() && !busy;
  const add = (event?: FormEvent) => { event?.preventDefault(); if (ready) onAdd({ email: email.trim(), kind, covers, asked_on: askedOn }); };
  const pick = (part: Covers) => (on: boolean) => setCovers(now => on ? [...now, part] : now.filter(one => one !== part));
  return (
    <Dialog open title='Add a request that came by email' onClose={onClose}
      actions={<><Button kind='main' disabled={!ready} onClick={() => add()}>Add it</Button><Button disabled={busy} onClick={onClose}>Not now</Button></>}>
      <form onSubmit={add} className={styles.form}>
        <Field label='Their email' type='email' autoComplete='off' hint='We find what we hold by it. It isn’t kept with the request.' value={email} onChange={event => setEmail(event.target.value)} />
        <fieldset><legend>What they asked for</legend>
          <FilterChips label='What they asked for' value={kind} onChange={setKind} items={[{ value: 'delete', label: KIND.delete }, { value: 'see', label: KIND.see }]} />
        </fieldset>
        <fieldset><legend>What it covers</legend>
          <Tick checked={covers.includes('account')} onChange={pick('account')}>{COVERS.account}</Tick>
          <Tick checked={covers.includes('sign_up')} onChange={pick('sign_up')} note='For the newsletter'>{COVERS.sign_up}</Tick>
          <Tick checked={covers.includes('messages')} disabled={!messages} onChange={pick('messages')}
            note={messages ? 'With “Report a mistake”' : messages === null ? 'We can’t tell right now if there are any' : 'Nobody can send us messages on the site yet'}>{COVERS.messages}</Tick>
        </fieldset>
        <Field label='The day they asked' type='date' max={today()} value={askedOn} onChange={event => setAskedOn(event.target.value)} />
        {!!error && <p role='alert' className={styles.wrong}>{whyNot(error, 'The request couldn’t be added. Try again.')}</p>}
      </form>
    </Dialog>
  );
}

function OneRequest({ id, busy, error, onStep, onClose }: {
  id: string; busy: boolean; error: unknown; onStep: (step: Step) => void; onClose: () => void;
}) {
  const { data: one, isError, isFetching, refetch } = useDataRequest(id);
  const close = <Button disabled={busy} onClick={onClose}>Close</Button>;
  if (!one) return (
    <Dialog open title='The request' onClose={onClose} actions={close}>
      {isError ? <NoServer unknown='what this request says' onRetry={() => refetch()} retrying={isFetching} /> : <LoadingShape lines={3} block={false} />}
    </Dialog>
  );
  const does = (step: 'agree' | 'finish' | 'copy' | 'answered' | 'dropped') => ({ disabled: busy, onClick: () => onStep({ step, id }) });
  const drop = <Button {...does('dropped')}>Drop the request</Button>;
  const actions = {
    needs_second: <>{!one.added_by_you && <DangerButton {...does('agree')}>Agree and delete</DangerButton>}{drop}</>,
    unfinished: <DangerButton {...does('finish')}>Finish deleting</DangerButton>,
    to_answer: <><Button kind='main' {...does('copy')}>Download what we hold</Button><Button {...does('answered')}>Mark as answered</Button>{drop}</>,
    done: null, answered: null, dropped: null,
  }[one.state];
  const words = {
    needs_second: one.added_by_you ? 'You added this request, so another admin has to agree. Nothing is deleted until then.'
      : 'If you agree, this is deleted right away. It can’t be undone.',
    unfinished: 'Two admins agreed, but deleting stopped before the end. Finishing it deletes the rest. It can’t be undone.',
    to_answer: 'Download what we hold, send it to them, then mark the request as answered.',
    done: null, answered: null, dropped: null,
  }[one.state];
  return (
    <Dialog open title={KIND[one.kind]} onClose={onClose} actions={<>{actions}{close}</>}>
      <div className={styles.form}>
        <div className={styles.gap}><Facts items={[
          ...(one.address ? [{ label: 'Who', value: one.address }] : []),
          { label: 'What it covers', value: one.covers.map((part, i) => i ? COVERS[part].toLowerCase() : COVERS[part]).join(', ') },
          ...(one.asked_on ? [{ label: 'Asked', value: plainDay(one.asked_on) }] : []),
          { label: 'Added', value: day(one.added_at) },
          ...(one.finished_at ? [{ label: TAGS[one.state].word, value: day(one.finished_at) }] : []),
        ]} /></div>
        {words && <p>{words}</p>}
        {!!error && <p role='alert' className={styles.wrong}>{whyNot(error, DIDNT_WORK)}</p>}
      </div>
    </Dialog>
  );
}
