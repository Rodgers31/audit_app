'use client';

import { decodePost, SocialAccount, SocialApiError, SocialTarget } from '@/lib/api/social';
import { useSocialMutation } from '@/lib/hooks/useSocial';
import { useState } from 'react';
import { SocialErrorBanner } from './SocialNotice';
import { shortKenya } from '@/components/admin/posts/times';
import { httpsUrl, platformLabels } from './socialDocument';
import styles from './social.module.css';

/** What came of a post on one account, in words. */
export const STATE: Record<SocialTarget['state'], string> = {
  ready: 'Waiting', queued: 'Waiting its turn', claimed: 'Starting', dispatching: 'Being sent', processing: 'The platform is working on it', retry_wait: 'Will be tried again',
  reconciling: 'Finding out if it went out', blocked: 'Held back', published: 'Posted', failed: 'Failed', outcome_unknown: 'We can’t tell if it went out', cancelled: 'Stopped',
};
export default function SocialResults({ targets, accounts, postId, readOnly = false }: { readOnly?: boolean; targets: SocialTarget[]; accounts: SocialAccount[]; postId: string }) {
  const mutation = useSocialMutation();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  async function retry(id: string) {
    setMessage('');
    try {
      await mutation.run(`/targets/${encodeURIComponent(id)}/retry`, { reason: reasons[id] }, value => {
        const result = decodePost(value);
        if (result.id !== postId) throw new SocialApiError('INVALID_RESPONSE', 'The retry response belongs to another post. Refresh this post before continuing; the original command key is preserved.');
        return result;
      }, { postId });
      setMessage('Trying again. What happened shows here.');
    } catch { /* The typed mutation banner retains the failure. */ }
  }
  return <section aria-label='What happened on each account' className={styles.fields}>
        {mutation.error && <SocialErrorBanner error={mutation.error} />}
    {message && <p className={styles.success} role='status'>{message}</p>}
    {!targets.length && <p className={styles.empty}>Nothing has gone out yet.</p>}
    {targets.map(target => {
      const account = accounts.find(a => a.id === target.account_id);
      const url = target.state === 'published' ? httpsUrl(target.remote_url) : undefined;
      const ambiguous = ['outcome_unknown', 'reconciling'].includes(target.state);
      return <article key={target.id} className={styles.result} aria-label={`${platformLabels[target.platform]} result`}>
        <div className={styles.resultHeader}><strong>{platformLabels[target.platform]} · {account?.display_name ?? 'an account that’s gone'}</strong><span className={styles.badge}>{STATE[target.state]}</span></div>
        {target.safe_error_message && <p>{target.safe_error_message}</p>}
        {target.next_action_at && <p className={styles.muted}>Next step {shortKenya(target.next_action_at)}</p>}
        {target.published_at && <p className={styles.muted}>Went out {shortKenya(target.published_at)}</p>}
        {url ? <a href={url} target='_blank' rel='noopener noreferrer'>View {platformLabels[target.platform]} post</a> : target.state === 'published' && <p className={styles.muted}>It went out, but we have no link to it.</p>}
        {ambiguous && <p className={styles.notice}>It may have gone out. We have to find out first, so it can’t be sent again yet.</p>}
        {!readOnly && target.state === 'failed' && <div className={styles.fields}><label htmlFor={`retry-${target.id}`}>Why try again on {platformLabels[target.platform]}<input id={`retry-${target.id}`} value={reasons[target.id] ?? ''} onChange={e => setReasons({ ...reasons, [target.id]: e.target.value })} /></label><button className={styles.button} type='button' disabled={mutation.isPending || !reasons[target.id]?.trim()} onClick={() => retry(target.id)}>Try again on {platformLabels[target.platform]}</button><p className={styles.muted}>We check that it is safe first. The other accounts stay as they are.</p></div>}
      </article>;
    })}
  </section>;
}
