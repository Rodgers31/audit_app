'use client';

import { useState } from 'react';
import { useReturnFocus } from '@/lib/hooks/useReturnFocus';
import { DangerButton, Dialog } from '@/components/admin/kit';
import { Button, TextLink } from '@/components/kit';
import { fromKenya, kenyaClock, kenyaDate, weekday, yourClock } from '@/lib/admin/kenyaTime';
import type { PlannedPost } from '@/lib/api/postPlan';
import { SocialApiError } from '@/lib/api/social';
import { useChangePost } from '@/lib/hooks/usePostPlan';
import styles from './posting.module.css';

/** Sentences the server writes for the owner */
const OURS = new Set(['INVALID_SCHEDULE_TIME', 'AUTHORIZATION_EXPIRED', 'POST_NOT_READY', 'INVALID_STATE']);
const says = (error: unknown) => !(error instanceof SocialApiError) ? 'We don’t know if that worked. Look again before you try once more.'
  : error.code === 'VERSION_CONFLICT' ? 'Somebody changed this post while this was open. Close this and open it again.'
    : OURS.has(error.code) ? error.message : 'We don’t know if that worked. Look again before you try once more.';
/** 18:00 in Kenya, as the field wants it */
const field = (at: string) => new Date(new Date(at).getTime() + 3 * 3_600_000).toISOString().slice(11, 16);

/** Change when a post goes out, or take it back. Taking it back asks first. */
export default function PostDialog({ post, onClose, onDone }: { post: PlannedPost; onClose: () => void; onDone: (said: string) => void }) {
  const { move, takeBack, busy } = useChangePost();
  const [date, setDate] = useState(post.at ? kenyaDate(post.at) : ''), [time, setTime] = useState(post.at ? field(post.at) : '18:00');
  useReturnFocus();
  const [asking, setAsking] = useState(false), [error, setError] = useState<string | null>(null);
  const moment = fromKenya(date, time), same = !!moment && !!post.at && moment.getTime() === new Date(post.at).getTime();
  const past = !!moment && moment.getTime() <= Date.now(), yours = moment && yourClock(moment.toISOString());
  const go = async (what: () => Promise<string>) => { setError(null); try { onDone(await what()); } catch (e) { setError(says(e)); } };

  if (asking) return (
    <Dialog open title='Take it back?' onClose={onClose} actions={<>
      <DangerButton disabled={busy} onClick={() => void go(async () => {
        const { already } = await takeBack(post);
        return already ? `Taken back, but ${already === 1 ? 'one place' : `${already} places`} already had it, so it may still show up there.` : `Taken back. “${post.title}” won’t go out.`;
      })}>Take it back</DangerButton>
      <Button onClick={onClose}>Keep it</Button>
    </>}>
      <p>“{post.title}” won’t go out. You can copy it to a new post later.</p>
      {error && <p role='alert' className={styles.wrong}>{error}</p>}
    </Dialog>
  );
  return (
    <Dialog open title={post.title} onClose={onClose} actions={<>
      <Button kind='main' disabled={busy || !moment || past || same} onClick={() => void go(async () => {
        const { at } = await move(post, `${date}T${time}:00`);
        return `Moved. It goes out ${weekday(at)} at ${kenyaClock(at)} in Kenya${post.state === 'waiting' ? ', once posting is on' : ''}.`;
      })}>Change the time</Button>
      <DangerButton disabled={busy} onClick={() => { setError(null); setAsking(true); }}>Take it back</DangerButton>
      <Button onClick={onClose}>Close</Button>
    </>}>
      <p>{post.platforms.join(', ')}{post.state === 'waiting' && '. It waits until posting is on.'}</p>
      <div className={styles.when}>
        <label>Day<input type='date' value={date} disabled={busy} onChange={event => setDate(event.target.value)} /></label>
        <label>Time in Kenya<input type='time' value={time} disabled={busy} onChange={event => setTime(event.target.value)} /></label>
      </div>
      <p className={styles.foot}>{past ? 'That time has passed. Pick a later one.' : yours ? `${yours}.` : ''}</p>
      <p><TextLink href={`/admin/posts/${post.post_id}`}>Open the post to edit it</TextLink></p>
      {error && <p role='alert' className={styles.wrong}>{error}</p>}
    </Dialog>
  );
}
