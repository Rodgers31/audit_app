'use client';

import { useState } from 'react';
import { DoneMessage, Switch } from '@/components/admin/kit';
import { Button } from '@/components/kit';
import type { Posting } from '@/lib/api/posting';
import { SocialApiError } from '@/lib/api/social';
import { dayMonth } from '@/lib/admin/kenyaTime';
import { usePosting, useTurnPosting } from '@/lib/hooks/usePosting';
import TurnOnDialog, { type Send } from './TurnOnDialog';
import { heading, posts } from './words';
import styles from './posting.module.css';

const SAYS: Record<string, string> = {
  LIST_CHANGED: 'The posts that wait changed while this was open. Here is the new list: look again.',
  VERSION_CONFLICT: 'The posting settings changed while this was open. Look again.',
  INVALID_STATE: 'Somebody turned posting on while this was open.',
};
const OURS = new Set(['POST_NOT_READY', 'RIGHT_AWAY_NOT_CONFIRMED', 'WARNINGS_NOT_ACKNOWLEDGED', 'WAITING_POSTS_UNAVAILABLE']);
function say(error: unknown) {
  if (!(error instanceof SocialApiError)) return 'We don’t know if that worked. Look again before you try once more.';
  return SAYS[error.code] ?? (OURS.has(error.code) ? error.message : 'We don’t know if that worked. Look again before you try once more.');
}

/** The one big switch. Turning it on asks first; turning it off stops everything at once. */
export default function MainSwitch({ posting }: { posting: Posting }) {
  const { turn, busy } = useTurnPosting(), { refetch } = usePosting();
  const [asking, setAsking] = useState(false), [done, setDone] = useState<string | null>(null), [error, setError] = useState<string | null>(null);
  const { on, since, sender } = posting;
  const left = on ? posting.waiting_total : 0;

  const go = async (what: 'on' | 'off' | 'send', body: object, after: (answer: { queued: string[]; held_back: string[] }) => string) => {
    setError(null); setDone(null);
    try { const answer = await turn(what, body); setAsking(false); setDone(after(answer)); }
    catch (e) { setError(say(e)); await refetch(); }
  };
  const change = (next: boolean) => {
    if (next) { setError(null); setDone(null); setAsking(true); return; }
    void go('off', {}, ({ held_back: held }) => `Posting is off.${held.length ? ` ${posts(held.length)} that had been scheduled ${held.length === 1 ? 'is' : 'are'} waiting again.` : ''}`);
  };
  const yes = (chosen: Send[]) => void go(on ? 'send' : 'on',
    { expected_controls_version: posting.controls_version, list_token: posting.list_token, posts: chosen },
    ({ queued }) => `${on ? '' : 'Posting is on. '}${queued.length ? `${posts(queued.length)} will go out.` : 'Nothing goes out now.'}`);

  return (
    <>
      <section className={styles.main} aria-label='Posting'>
        <div>
          <h2>{heading(posting)}</h2>
          <p>{on
            ? <>{since && `On since ${dayMonth(since)}. `}{sender === 'stopped' ? 'Nothing goes out until somebody starts it. ' : ''}Turning it off stops everything at once, even posts already scheduled.</>
            : <>{since && `Off since ${dayMonth(since)}. `}Approved posts wait. Turning it off again stops everything at once, even posts already scheduled.</>}</p>
          {!on && posting.started.length > 0 && <p>{posting.started.length === 1 ? '1 post had' : `${posting.started.length} posts had`} already started before it was turned off, and may still go out: {posting.started.map(post => post.title).join(', ')}.</p>}
          {left > 0 && <div className={styles.left}><span>{posts(left, 'approved')} {left === 1 ? 'was' : 'were'} left out, and still {left === 1 ? 'waits' : 'wait'}.</span><Button onClick={() => setAsking(true)}>Choose what to send</Button></div>}
          {error && !asking && <p role='alert' className={styles.wrong}>{error}</p>}
        </div>
        <Switch on={on} onChange={change} label='Posting' busy={busy} />
      </section>
      {asking && <TurnOnDialog posting={posting} busy={busy} error={error} onClose={() => setAsking(false)} onYes={yes} />}
      {done && <DoneMessage>{done}</DoneMessage>}
    </>
  );
}
