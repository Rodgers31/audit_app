import { SocialApiError, SocialIssue, toSocialError } from '@/lib/api/social';
import { plainError } from '@/components/admin/posts/words';
import { socialIssueKey } from './socialIssue';
import styles from './social.module.css';

export function SocialErrorBanner({ error, onRetry, id, context = 'post', fieldLinks, onFieldSelect }: { error: unknown; onRetry?: () => void; id?: string; context?: 'post' | 'controls' | 'schedule'; fieldLinks?: Record<string, string>; onFieldSelect?: (issue: SocialIssue) => void }) {
  const e: SocialApiError = toSocialError(error);
  const fieldTarget = (issue: SocialIssue) => { const key = socialIssueKey(issue); return fieldLinks && Object.hasOwn(fieldLinks, key) ? fieldLinks[key] : undefined; };
  return <div className={`${styles.notice} ${styles.error}`} role='alert' id={id} tabIndex={-1}>
    <p><strong>{plainError(e)}</strong></p>
    {!!(e.fieldErrors.length + e.targetErrors.length) && <ul>{[...e.fieldErrors, ...e.targetErrors].map((issue, index) => <li key={index}>{fieldTarget(issue) ? <a href={'#' + fieldTarget(issue)} onClick={event => { if (onFieldSelect && issue.field) { event.preventDefault(); onFieldSelect(issue); return; } const field = document.getElementById(fieldTarget(issue)!); if (field) { event.preventDefault(); field.focus(); field.scrollIntoView?.({block:'center'}); } }}>{issue.message}</a> : <>{issue.message}</>}</li>)}</ul>}
    {e.code === 'VERSION_CONFLICT' && context === 'post' && <p>What you wrote is still here.</p>}
    {e.requestId && <p className={styles.muted}>If you ask for help, give this number: {e.requestId}</p>}
    {onRetry && <button type='button' className={styles.button} onClick={onRetry}>Try again</button>}
  </div>;
}
