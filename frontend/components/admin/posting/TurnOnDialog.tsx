'use client';

import { useState } from 'react';
import { Dialog, Tick } from '@/components/admin/kit';
import { Button } from '@/components/kit';
import type { Posting, WaitingPost } from '@/lib/api/posting';
import { useReturnFocus } from '@/lib/hooks/useReturnFocus';
import { goesOut, posts, whatGoesOut } from './words';
import styles from './posting.module.css';

/** A post whose own time has passed is never ticked for the owner: it would go out late, by surprise. */
const late = (post: WaitingPost) => post.right_away && post.planned_for !== null;
const ready = (post: WaitingPost) => !post.problem;

/** Asks before anything goes out, and shows exactly what would. Only the ticked posts are sent. */
export default function TurnOnDialog({ posting, busy, error, onClose, onYes }: {
  posting: Posting; busy: boolean; error: string | null; onClose: () => void;
  onYes: (chosen: { post_id: string; right_away: boolean }[]) => void;
}) {
  useReturnFocus();
  const { waiting, waiting_total: total, started, sender, on } = posting;
  const [ticked, setTicked] = useState(() => new Set(waiting.filter(post => ready(post) && !late(post)).map(post => post.post_id)));
  // Somebody else may have changed the list while this was open: a post nobody has seen here starts unticked.
  const chosen = waiting.filter(post => ready(post) && ticked.has(post.post_id));
  const lines = whatGoesOut(chosen);
  const listed = waiting.length > 1 || waiting.some(post => !ready(post) || late(post));
  const sends = chosen.map(({ post_id, right_away }) => ({ post_id, right_away }));
  return (
    <Dialog open title={on ? 'Send the posts that wait?' : 'Turn posting on?'} onClose={onClose} actions={<>
      <Button kind='main' disabled={busy || (on && !chosen.length)} onClick={() => onYes(sends)}>{on ? 'Send them' : 'Turn it on'}</Button>
      <Button onClick={onClose}>Not now</Button>
    </>}>
      {lines.length ? lines.map(line => <p key={line}>{line}</p>)
        : <p>{waiting.length ? 'Nothing goes out now. The posts you leave out keep waiting.' : 'No approved posts are waiting, so nothing goes out now.'}</p>}
      {listed && <div className={styles.choose}>{waiting.map(post =>
        <Tick key={post.post_id} checked={ready(post) && ticked.has(post.post_id)} disabled={!ready(post) || busy}
          note={post.problem ?? `${goesOut(post)}. ${post.platforms.join(', ')}`}
          onChange={yes => setTicked(before => { const next = new Set(before); if (yes) next.add(post.post_id); else next.delete(post.post_id); return next; })}>{post.title}</Tick>)}</div>}
      {total > waiting.length && <p>{posts(total - waiting.length, 'more approved')} {total - waiting.length === 1 ? 'keeps' : 'keep'} waiting. Send these first.</p>}
      {!on && started.length > 0 && <p>{started.length === 1 ? 'This one had' : 'These had'} already started before posting was turned off, and may still go out: {started.map(post => post.title).join(', ')}.</p>}
      {sender !== 'running' && <p>{sender === 'stopped' ? 'The part that sends posts isn’t running, so nothing goes out until somebody starts it.' : 'We can’t tell if the part that sends posts is running.'} A post that is more than an hour late is not sent.</p>}
      {error && <p role='alert' className={styles.wrong}>{error}</p>}
    </Dialog>
  );
}
