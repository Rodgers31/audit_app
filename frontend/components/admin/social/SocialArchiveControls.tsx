'use client';

import { decodePost, SocialApiError, SocialPost } from '@/lib/api/social';
import { useSocialMutation } from '@/lib/hooks/useSocial';
import { useRef, useState } from 'react';
import { SocialErrorBanner } from './SocialNotice';
import { dayOf } from '@/components/admin/posts/posts';
import { draftFingerprint } from './socialDocument';
import styles from './social.module.css';

export default function SocialArchiveControls({ post, disabled, onUpdated, onBusyChange }: { onBusyChange: (active: boolean) => void; post: SocialPost; disabled: boolean; onUpdated: (post: SocialPost) => void }) {
  const mutation = useSocialMutation();
  const running = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const archived = post.editorial_state === 'archived';
  const eligible = post.archive?.eligible === true && !archived;
  async function archive() {
    if (running.current || disabled || !eligible) return;
    running.current = true; onBusyChange(true);
    try {
      const result = await mutation.run(`/posts/${encodeURIComponent(post.id)}/archive`, { expected_version: post.version }, value => {
        const detail = decodePost(value);
        if (detail.id !== post.id || detail.version !== post.version + 1 || detail.editorial_state !== 'archived' || !detail.archive?.archived_at || detail.archive.eligible || detail.revision_id !== post.revision_id || draftFingerprint(detail) !== draftFingerprint(post)) throw new SocialApiError('INVALID_RESPONSE', 'The archive receipt did not confirm retained content and the next archived version. Refresh the revision; the original command key is preserved.');
        return detail;
      }, { postId: post.id });
      onUpdated(result); setConfirming(false);
    } catch { /* Typed error remains visible; retries retain the command key. */ }
    finally { running.current = false; onBusyChange(false); }
  }
  return <section className={styles.fields} aria-label='Put it away'>
    <h3>{archived ? 'Put away' : 'Put it away'}</h3>
    <p className={styles.muted}>{post.archive?.message ?? 'Load the post again to see if it can be put away.'}</p>
    {archived && post.archive?.archived_at && <p role='status'>Put away on {dayOf(post.archive.archived_at)}. It is under old drafts, in Put away.</p>}
    {mutation.error && <SocialErrorBanner error={mutation.error} onRetry={eligible && !disabled ? archive : undefined} />}
    {!archived && <><button type='button' className={styles.button} disabled={disabled || mutation.isPending || !eligible} aria-expanded={confirming} onClick={() => setConfirming(!confirming)}>Put it away</button>
      {disabled && <p className={styles.muted}>Save your changes first.</p>}
      {confirming && <div className={styles.schedule}><p>It can’t be changed after this, only read and copied to a new post. It doesn’t stop anything that is going out, and it deletes nothing.</p><button type='button' className={styles.button} disabled={disabled || mutation.isPending || !eligible} onClick={archive}>Yes, put it away</button><button type='button' className={styles.button} disabled={mutation.isPending} onClick={() => setConfirming(false)}>Keep it here</button></div>}
    </>}
  </section>;
}
