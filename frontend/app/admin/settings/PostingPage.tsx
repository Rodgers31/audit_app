'use client';

import { useRef, useState } from 'react';
import { LoadingShape, NoServer } from '@/components/admin/kit';
import Accounts from '@/components/admin/posting/Accounts';
import MainSwitch from '@/components/admin/posting/MainSwitch';
import styles from '@/components/admin/posting/posting.module.css';
import MetaAccounts from '@/components/admin/social/connections/MetaAccounts';
import PlatformAccounts from '@/components/admin/social/connections/PlatformAccounts';
import { Box } from '@/components/kit';
import { useAuth } from '@/lib/auth/AuthProvider';
import { usePosting } from '@/lib/hooks/usePosting';

/** Starts afresh for another admin, so a late answer to the last one is never shown to the next. */
export default function PostingPage() {
  const { user } = useAuth();
  return <PostingParts key={user?.id} />;
}

function PostingParts() {
  const { data, error, refetch, isFetching } = usePosting();
  const [more, setMore] = useState(false);
  const moreBox = useRef<HTMLDetailsElement>(null);
  if (!data) return error
    ? <Box caption='Posting'><NoServer unknown='if posting is on' onRetry={() => void refetch()} retrying={isFetching} /></Box>
    : <><Box caption='Posting'><LoadingShape lines={2} block={false} /></Box><Box title='Accounts'><LoadingShape lines={10} /></Box></>;
  return (
    <>
      <MainSwitch posting={data} />
      <Accounts posting={data} onConnect={() => { setMore(true); moreBox.current?.scrollIntoView({ block: 'start' }); moreBox.current?.querySelector('summary')?.focus(); }} />
      <details ref={moreBox} className={styles.more} open={more} onToggle={event => setMore(event.currentTarget.open)}>
        <summary>More about the connections</summary>
        {more && <><MetaAccounts /><PlatformAccounts /></>}
      </details>
    </>
  );
}
