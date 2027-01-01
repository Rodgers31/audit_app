'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AdminTag, DangerButton, Dialog, DoneMessage, LoadingShape, NoServer, Row, Rows } from '@/components/admin/kit';
import { Box, Button, Field, LinkButton, SearchField } from '@/components/kit';
import { PEOPLE_PER_PAGE, isAdmin, useAdminCount, useChangePerson, usePeople, usePerson, whyNot, type Change } from '@/lib/admin/people';
import { validUserId, type UserSummary } from '@/lib/admin/users';
import { useAuth } from '@/lib/auth/AuthProvider';
import ForThisAdmin from './ForThisAdmin';
import styles from './people.module.css';

const since = (at: string | null) => at && `Since ${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(at))}`;
const FEW = 5;

const UNWRITTEN = ' It couldn’t be written to the history.';
const said = (change: Change): string => {
  if (change.what === 'add') return `${change.email.trim()} is an admin now.`;
  const name = change.person.email ?? 'That person';
  if (change.what === 'link') return `We sent a link to ${name}.`;
  if (change.what === 'delete') return `${name}’s account is deleted.`;
  return change.admin ? `${name} is an admin now.` : `${name} isn’t an admin any more.`;
};

export default function People() {
  return <ForThisAdmin><Everyone /></ForThisAdmin>;
}

function Everyone() {
  const { user } = useAuth();
  const reader = user?.id.toLowerCase() ?? '';
  const router = useRouter();
  const asked = useSearchParams()?.get('person') ?? null;
  const picked = asked && validUserId(asked) ? asked.toLowerCase() : reader;
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [asking, setAsking] = useState<Change | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const everyone = usePeople('', 1);
  const list = usePeople(q.trim(), page);
  const admins = useAdminCount();
  const change = useChangePerson();
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const same = (person: UserSummary) => person.id.toLowerCase() === picked;
  const listed = [...everyone.data?.users ?? [], ...list.data?.users ?? []].find(same);
  const other = usePerson(everyone.data && !listed ? picked : null);
  const person = listed ?? other.data;

  const you = (one: UserSummary) => one.id.toLowerCase() === reader;
  const pick = (one: UserSummary) => {
    setDone(null);
    router.replace(you(one) ? '/admin/settings/people' : `/admin/settings/people?person=${one.id}`, { scroll: false });
    // On a phone their box is further down.
    document.getElementById('person-title')?.focus();
  };
  const ask = (next: Change) => { change.reset(); setDone(null); setAsking(next); };
  const go = async (next: Change) => {
    try {
      const { recorded } = await change.mutateAsync(next);
      if (!here.current) return;
      setAsking(null);
      setDone(said(next) + (recorded ? '' : UNWRITTEN));
      if (next.what === 'delete') router.replace('/admin/settings/people', { scroll: false });
    } catch { /* said in the box that asked */ }
  };

  const total = everyone.data?.total;
  const rows = [...list.data?.users ?? []].sort((a, b) => Number(you(b)) - Number(you(a)));
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / PEOPLE_PER_PAGE)) : 1;

  return <>
    {done && <DoneMessage>{done}</DoneMessage>}
    <div className={styles.two}>
      <div className={styles.left}>
        <Box title='People'
          line={total === undefined ? 'Anyone can sign up; only admins see these pages.' : `${total} ${total === 1 ? 'account' : 'accounts'}. Anyone can sign up; only admins see these pages.`}
          foot={<>
            <Button onClick={() => ask({ what: 'add', email: '' })}>Add an admin</Button>
            {(pages > 1 || page > 1) && <div className={styles.pages}>
              <LinkButton disabled={page === 1} onClick={() => setPage(page - 1)}>Back</LinkButton>
              <span>{page} of {Math.max(page, pages)}</span>
              <LinkButton disabled={!list.data?.has_more} onClick={() => setPage(page + 1)}>Next</LinkButton>
            </div>}
          </>}>
          {total !== undefined && total > FEW && <SearchField label='Find a person by email' value={q} onChange={value => { setQ(value); setPage(1); }} />}
          {list.isError ? <NoServer unknown='who has an account' onRetry={() => list.refetch()} retrying={list.isFetching} />
            : !list.data ? <LoadingShape lines={2} block={false} />
              : rows.length === 0 ? <p>{q.trim() ? 'No one has an email like that.' : 'No one is on this page.'}</p>
                : <Rows label='People'>{rows.map(one => {
                  const name = you(one) ? 'You' : one.display_name || one.email || 'No email';
                  const note = [name !== one.email && one.email, since(one.created_at)].filter(Boolean).join('. ');
                  return <Row key={one.id} note={<span className={styles.address}>{note}</span>}
                    title={rows.length > 1 || !same(one) ? <LinkButton className={styles.address} aria-current={same(one) || undefined} onClick={() => pick(one)}>{name}</LinkButton> : name}>
                    {isAdmin(one) && <AdminTag tone='black'>Admin</AdminTag>}
                  </Row>;
                })}</Rows>}
        </Box>
        <Box title='Why add a second admin?'>
          <p>Deleting a person’s data needs two people to agree. And if you lose your password, someone else can let you back in.</p>
        </Box>
      </div>

      <Box id='person' title={picked === reader ? 'Your account' : person?.display_name || person?.email || 'Their account'} line='Pick a person to see theirs.'>
        {person ? <ThePerson person={person} you={you(person)} onlyAdmin={admins.data === 1} onAsk={ask} />
          : other.isError || (everyone.isError && !listed) ? <NoServer unknown='what this person can do' onRetry={() => { everyone.refetch(); if (other.isError) other.refetch(); }} retrying={everyone.isFetching || other.isFetching} />
            : <LoadingShape lines={3} />}
      </Box>
    </div>
    <Ask asking={asking} busy={change.isPending} error={change.error} onGo={go} onClose={() => { if (!change.isPending) setAsking(null); }} />
  </>;
}

/** What can be done to one person. A control that is off says why beside it. */
function ThePerson({ person, you, onlyAdmin, onAsk }: { person: UserSummary; you: boolean; onlyAdmin: boolean; onAsk: (change: Change) => void }) {
  const admin = isAdmin(person);
  const why = !you ? null : onlyAdmin ? 'You’re the only admin, so this can’t change' : 'Another admin can change yours';
  return (
    <Rows label='What you can do'>
      <Row title='What they can do' note={<span id='why-change'>{admin ? 'Everything in the admin' : 'Use the site. They can’t open the admin'}{why && `. ${why}`}</span>}>
        <Button disabled={you} aria-describedby='why-change' onClick={() => onAsk({ what: 'role', person, admin: !admin })}>Change</Button>
      </Row>
      <Row title='Password' note={<span id='why-link'>{person.email ? 'We email them a link to set a new one' : 'This account has no email to send a link to'}</span>}>
        <Button disabled={!person.email} aria-describedby='why-link' onClick={() => onAsk({ what: 'link', person })}>Send the link</Button>
      </Row>
      <Row title='Delete the account' note={<span id='why-delete'>You type their email to confirm. You can’t delete the last admin{you && !onlyAdmin && '. Another admin can delete yours'}</span>}>
        <DangerButton disabled={you || !person.email} aria-describedby='why-delete' onClick={() => onAsk({ what: 'delete', person })}>Delete</DangerButton>
      </Row>
    </Rows>
  );
}

/** Asks before anything happens to a person. */
function Ask({ asking, busy, error, onGo, onClose }: {
  asking: Change | null; busy: boolean; error: unknown; onGo: (change: Change) => void; onClose: () => void;
}) {
  const [typed, setTyped] = useState('');
  const close = () => { setTyped(''); onClose(); };
  const go = (next: Change) => { onGo(next); };
  const wrong = error ? whyNot(error, 'That didn’t work, and we can’t tell why. Look at the list before you try again.') : undefined;
  const problem = wrong && <p role='alert' className={styles.wrong}>{wrong}</p>;
  const out = <Button disabled={busy} onClick={close}>Not now</Button>;
  const what = asking?.what;
  const [last, setLast] = useState(what);
  // What was typed for one question is never there for the next.
  if (what !== last) { setLast(what); setTyped(''); }

  if (asking?.what === 'add') {
    const add = (event?: FormEvent) => { event?.preventDefault(); if (typed.trim() && !busy) go({ what: 'add', email: typed }); };
    return (
      <Dialog open title='Add an admin' onClose={close} actions={<><Button kind='main' disabled={busy || !typed.trim()} onClick={() => add()}>Add them</Button>{out}</>}>
        <form onSubmit={add} className={styles.form}>
          <p>They need to sign up first. This lets their account do everything in the admin.</p>
          <Field label='Their email' type='email' autoComplete='off' value={typed} error={wrong} onChange={event => setTyped(event.target.value)} />
        </form>
      </Dialog>
    );
  }
  if (!asking) return <Dialog open={false} title='' actions={null} onClose={close} />;
  const { person } = asking, name = <b className={styles.address}>{person.email ?? person.display_name ?? 'This person'}</b>;
  if (asking.what === 'role') return (
    <Dialog open title={asking.admin ? 'Make them an admin?' : 'Take the admin role away?'} onClose={close}
      actions={<><Button kind='main' disabled={busy} onClick={() => go(asking)}>{asking.admin ? 'Make them an admin' : 'Take it away'}</Button>{out}</>}>
      <p>{name} {asking.admin ? 'will be able to do everything in the admin.' : 'keeps their account but can’t open the admin any more.'}</p>{problem}
    </Dialog>
  );
  if (asking.what === 'link') return (
    <Dialog open title='Send the link?' onClose={close} actions={<><Button kind='main' disabled={busy} onClick={() => go(asking)}>Send the link</Button>{out}</>}>
      <p>We email {name} a link to set a new password.</p>{problem}
    </Dialog>
  );
  return (
    <Dialog open title='Delete this account?' onClose={close} actions={<>
      <DangerButton disabled={busy || typed.trim().toLowerCase() !== person.email?.toLowerCase()} onClick={() => go(asking)}>Delete</DangerButton>{out}</>}>
      <div className={styles.form}>
        <p>This deletes {name} and what they saved. It can’t be undone.</p>
        <Field label='Type their email to confirm' type='email' autoComplete='off' value={typed} onChange={event => setTyped(event.target.value)} />
        {problem}
      </div>
    </Dialog>
  );
}
