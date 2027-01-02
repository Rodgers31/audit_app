'use client';

import { SocialAccount, SocialHistoricalTarget } from '@/lib/api/social';
import { useSocialHistory } from '@/lib/hooks/useSocial';
import { useState } from 'react';
import { SocialErrorBanner } from './SocialNotice';
import { shortKenya } from '@/components/admin/posts/times';
import { STATE } from './SocialResults';
import { httpsUrl, platformLabels } from './socialDocument';
import styles from './social.module.css';

export default function SocialDeliveryHistory({ postId, preview, count, accounts }: { postId: string; preview: SocialHistoricalTarget[]; count: number; accounts: SocialAccount[] }) {
  const [inspected, setInspected] = useState(false);
  const [page, setPage] = useState(1);
  const history = useSocialHistory(postId, page, inspected);
  const targets = inspected ? history.data?.targets ?? [] : preview;
  const total = inspected ? history.data?.total ?? count : count;
  return <section aria-label='Earlier times' className={styles.fields}>
    <div><h3>Earlier times</h3><p className={styles.muted}>{total} in all. Each one was approved on its own, with the words it had then.</p></div>
    {history.error && <SocialErrorBanner error={history.error} onRetry={() => history.refetch()} />}
    {inspected && history.isPending && <p role='status'>Loading…</p>}
    {targets.map(target => {
      const url = target.state === 'published' ? httpsUrl(target.remote_url) : undefined;
      return <article key={target.id} className={styles.result} aria-label={`${platformLabels[target.platform]} earlier result`}>
        <div className={styles.resultHeader}><strong>{platformLabels[target.platform]} · {accounts.find(a => a.id === target.account_id)?.display_name ?? target.account_id}</strong><span className={styles.badge}>{STATE[target.state]}</span></div>
        <p className={styles.muted}>Approved {shortKenya(target.approved_at)}{target.approved_by ? '' : ', by an automatic rule'}</p>
        {target.scheduled_for && <p className={styles.muted}>It was due {shortKenya(target.scheduled_for)}</p>}
        <p className={styles.muted}>Last change {shortKenya(target.updated_at)}</p>
        {target.cancel_requested_at && <p className={styles.muted}>Stopped {shortKenya(target.cancel_requested_at)}</p>}
        {target.revoked_at && <p className={styles.muted}>Replaced {shortKenya(target.revoked_at)}</p>}
        {target.safe_error_message && <p>{target.safe_error_message}</p>}
        {target.published_at && <p className={styles.muted}>Went out {shortKenya(target.published_at)}</p>}
        {url && <a href={url} target='_blank' rel='noopener noreferrer'>View the earlier {platformLabels[target.platform]} post</a>}
        {['outcome_unknown', 'reconciling'].includes(target.state) && <p className={styles.notice}>It may have gone out. We have to find out first.</p>}
      </article>;
    })}
    {!inspected && count > 20 && <button type='button' className={styles.button} onClick={() => setInspected(true)}>See all of them</button>}
    {inspected && history.data && <div className={styles.pagination}>
      <button type='button' className={styles.button} disabled={page === 1 || history.isFetching} onClick={() => setPage(page - 1)}>Newer</button>
      <span className={styles.muted}>Page {page} of {Math.max(1, Math.ceil(total / 20))}</span>
      <button type='button' className={styles.button} disabled={!history.data.has_more || history.isFetching} onClick={() => setPage(page + 1)}>Older</button>
      <button type='button' className={styles.button} disabled={history.isFetching} onClick={() => history.refetch()}>Load again</button>
    </div>}
  </section>;
}
