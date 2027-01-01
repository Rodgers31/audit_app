'use client';

import { useState } from 'react';
import { AdminTag, LoadingShape, NoServer, Row, Rows, type TagTone } from '@/components/admin/kit';
import { Box, LinkButton } from '@/components/kit';
import { useOpenAddress, useSignUps, type SignUp } from '@/lib/admin/newsletter';
import ForThisAdmin from './ForThisAdmin';
import styles from './people.module.css';

const TAGS: Record<SignUp['state'], { tone: TagTone; word: string }> = {
  not_confirmed: { tone: 'amber', word: 'Not confirmed' }, confirmed: { tone: 'green', word: 'Confirmed' }, left: { tone: 'grey', word: 'Left' },
};
const day = (at: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(at));

/** Under the page's title. Keeps its line while the count loads, so nothing below it moves. */
export function HowManySignedUp() {
  const { data } = useSignUps();
  return <>{data && !data.sign_ups_open ? `${data.total} ${data.total === 1 ? 'person' : 'people'} signed up before the sign-up box came off.` : '\u00a0'}</>;
}

export default function Newsletter() {
  return <ForThisAdmin><SignUps /></ForThisAdmin>;
}

function SignUps() {
  const signUps = useSignUps();
  const { data } = signUps;
  return (
    <div className={styles.two}>
      <Box title='Sign-ups' foot={data?.total ? <span>Addresses stay hidden until you open one.{data.total > data.newest.length && ` These are the newest ${data.newest.length} of ${data.total}.`}</span> : undefined}>
        {signUps.isError ? <NoServer unknown='who signed up' onRetry={() => signUps.refetch()} retrying={signUps.isFetching} />
          : !data ? <LoadingShape lines={3} />
            : data.total === 0 ? <p>No one signed up.</p>
              : <Rows label='Sign-ups'>{data.newest.map(one => <OneSignUp key={one.id} one={one} />)}</Rows>}
      </Box>
      {data && !data.sign_ups_open && <Box title='The sign-up box is off'>
        <p>Nobody new can sign up, so we don’t collect emails we don’t use.</p>
        <p className={styles.quiet}>When you want a newsletter, it starts as a monthly one: filled in from what changed on the site, and you approve it like a post.</p>
      </Box>}
    </div>
  );
}

function OneSignUp({ one }: { one: SignUp }) {
  const open = useOpenAddress();
  const [shown, setShown] = useState<string | null>(null);
  const note = one.state === 'left' ? 'Left the list' : one.signed_up_at && `Signed up ${day(one.signed_up_at)}`;
  return (
    <Row title={shown ? <span className={styles.address}>{shown}</span>
      : <LinkButton className={styles.address} disabled={open.isPending} onClick={() => open.mutate(one.id, { onSuccess: setShown })}>
        <span className='sr-only'>Show the address </span>{one.hidden_address}</LinkButton>}
      note={open.isError ? <span role='alert' className={styles.wrong}>It couldn’t be opened. Try again.</span> : note}>
      <AdminTag tone={TAGS[one.state].tone}>{TAGS[one.state].word}</AdminTag>
    </Row>
  );
}
