'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Dialog, StateMark } from '@/components/admin/kit';
import { Button, TextLink } from '@/components/kit';
import { shortDay } from '@/lib/admin/kenyaTime';
import type { Place, PostedPost as Post } from '@/lib/api/postPlan';
import { SocialApiError } from '@/lib/api/social';
import { useChangePost } from '@/lib/hooks/usePostPlan';
import PostThumb from './PostThumb';
import { together } from './words';
import styles from './posting.module.css';

const number = new Intl.NumberFormat('en-GB');
/** What people did, in the order it is drawn. An Instagram post can't carry a link, so nobody can come over from one. */
const counts = (place: Place): [number | null, string][] => [[place.saw, 'saw it'], [place.liked, 'liked it'], place.platform === 'instagram' ? [place.shared, 'shared it'] : [place.came_over, 'came over']];
const either = (words: string[]) => words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} or ${words.at(-1)}`;

function WentOut({ place }: { place: Place }) {
  const all = counts(place), known = all.filter(([value]) => value !== null), unknown = all.filter(([value]) => value === null).map(([, words]) => words);
  return (
    <div className={styles.place}>
      <h4>{place.url ? <TextLink href={place.url} newTab>{place.name}</TextLink> : place.name}</h4>
      {known.map(([value, words]) => <span key={words} className={styles.count}><b>{number.format(value!)}</b> {words}</span>)}
      {unknown.length > 0 && <span className={styles.unknown}>We can’t tell yet how many {either(unknown)}.</span>}
      {place.counted_at && <span className={styles.counted}>Counted {shortDay(place.counted_at)}</span>}
    </div>
  );
}

function NotOut({ place, others, title, onDone }: { place: Place; others: readonly Place[]; title: string; onDone: (said: string) => void }) {
  const { tryAgain, busy } = useChangePost();
  const [asking, setAsking] = useState(false), [error, setError] = useState<string | null>(null);
  const fine = others.filter(other => other.state === 'out').map(other => other.name);
  const go = async () => {
    setError(null);
    try { await tryAgain(place.target_id); setAsking(false); onDone(`Trying ${place.name} again.`); }
    catch (e) { setError(e instanceof SocialApiError && e.code === 'PUBLISHING_PAUSED' ? 'Posting was turned off, so nothing was sent.' : 'We don’t know if that worked. Look again before you try once more.'); }
  };
  return (
    <div className={styles.notOut}>
      <StateMark mark='failed' size={18} label='' />
      <div><h4>{place.name}: it didn’t go out</h4><p>{place.why} {fine.length > 0 && `${together(fine)} ${fine.length === 1 ? 'isn’t' : 'aren’t'} affected.`} {!place.can_retry && place.why_not}</p></div>
      {place.can_retry && <Button onClick={() => setAsking(true)}>Try again<span className='sr-only'> on {place.name}</span></Button>}
      {asking && <Dialog open title={`Try ${place.name} again?`} onClose={() => setAsking(false)} actions={<><Button kind='main' disabled={busy} onClick={() => void go()}>Try again</Button><Button onClick={() => setAsking(false)}>Not now</Button></>}>
        <p>“{title}” goes out to {place.name} right away.</p>{error && <p role='alert' className={styles.wrong}>{error}</p>}
      </Dialog>}
    </div>
  );
}

const SAYS: Partial<Record<Place['state'], (name: string) => [string, string]>> = {
  unsure: name => [`${name}: we can’t tell yet if it went out`, `Look on ${name} before you post it again.`],
  on_its_way: name => [`${name}: on its way`, 'It hasn’t gone out yet.'],
  stopped: name => [`${name}: taken back`, 'It didn’t go out there.'],
};

/** One post that went out, and what people did with it in each place */
export default function PostedPost({ post, onDone }: { post: Post; onDone: (said: string) => void }) {
  return (
    <li className={styles.posted}>
      <PostThumb assetId={post.asset_id} figure={post.figure} size={136} />
      <div>
        <div className={styles.postedTop}><h3><Link href={`/admin/posts/${post.post_id}`}>{post.title}</Link></h3><span>{shortDay(post.at)}</span></div>
        {post.places.map(place => {
          if (place.state === 'out') return <WentOut key={place.target_id} place={place} />;
          if (place.state === 'not_out') return <NotOut key={place.target_id} place={place} others={post.places} title={post.title} onDone={onDone} />;
          const [title, line] = SAYS[place.state]!(place.name);
          return <div key={place.target_id} className={styles.notOut}><StateMark mark={place.state === 'unsure' ? 'late' : 'not_started'} size={18} label='' /><div><h4>{title}</h4><p>{line}</p></div></div>;
        })}
      </div>
    </li>
  );
}
