'use client';

import dynamic from 'next/dynamic';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button, ButtonLink } from '@/components/kit';
import ShareLink from '@/components/county/ShareLink';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useWatchlist } from '@/lib/auth/WatchlistProvider';
import { compareHref, countyIdOf } from '@/lib/counties/figures';
import { resolveCountyMetadataRoute } from '../countyMetadata';
import styles from './County.module.css';
import { useCountySay, type TabProps } from './shared';

const CountyFollowEmail = dynamic(() => import('@/components/county/CountyFollowEmail'), { ssr: false });
const signIn = () => window.dispatchEvent(new CustomEvent('open-auth-modal'));

/** The same county may have been followed from an older address, such as /counties/047. */
const sameCounty = (saved: string, id: string) => countyIdOf(resolveCountyMetadataRoute(saved)?.name ?? '') === id;

function Follow({ id, name }: TabProps) {
  const say = useCountySay();
  const { id: route } = useParams<{ id: string }>();
  const { isAuthenticated } = useAuth();
  const { items, add, remove } = useWatchlist();
  const [busy, setBusy] = useState(false);
  const saved = items.find(item => item.item_type === 'county' && sameCounty(item.item_id, id));

  async function toggle() {
    if (!isAuthenticated) return signIn();
    setBusy(true);
    try {
      if (saved) await remove(saved.id);
      else await add({ item_type: 'county', item_id: route, label: name });
    } catch { /* Already followed in another tab. The list is read again on the next visit. */ } finally {
      setBusy(false);
    }
  }
  return <>
    <Button onClick={toggle} disabled={busy} aria-pressed={!!saved}>{say(saved ? 'following' : 'follow')}</Button>
    {isAuthenticated && saved && <div className={styles.email}><CountyFollowEmail key={saved.item_id} countyId={saved.item_id} open /></div>}
  </>;
}

function SavePdf({ title }: { title: string }) {
  const say = useCountySay();
  const { isAuthenticated } = useAuth();
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    if (!printing) return;
    const before = document.title;
    document.title = title;
    document.body.classList.add('pdf-export-active');
    let done: number | undefined;
    const frame = requestAnimationFrame(() => {
      window.print();
      // The print window blocks the page in most browsers. This runs once it has closed.
      done = window.setTimeout(() => setPrinting(false), 500);
    });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(done);
      document.body.classList.remove('pdf-export-active');
      document.title = before;
    };
  }, [printing, title]);

  return <div className={styles.pdf}><Button disabled={printing} onClick={() => isAuthenticated ? setPrinting(true) : signIn()}>{say('save')}</Button></div>;
}

export default function Actions({ id, name }: TabProps) {
  const say = useCountySay();
  return <>
    <Follow id={id} name={name} />
    <ButtonLink href={compareHref([id])}>{say('compare')}</ButtonLink>
    <ShareLink />
    <SavePdf title={`${say('title', { county: name })} | AuditGava`} />
  </>;
}
