import { DocumentTarget, SocialContent } from '@/lib/api/social';
import { useState } from 'react';
import { resolveContent } from './socialDocument';
import SocialMedia from './SocialMedia';
import styles from './social.module.css';
import type { ComposerFieldProps } from './useComposerErrors';

const NAMES = { text: 'Words', link: 'Link', hashtags: 'Hashtags', media: 'Pictures' } as const;
export default function SocialOverrides({ target, master, onChange, contextKey, onMediaBusyChange, fieldIssueProps }: { target: DocumentTarget; master: SocialContent; onChange: (target: DocumentTarget) => void; contextKey?: string; onMediaBusyChange?: (busy: boolean) => void; fieldIssueProps?: (field: keyof SocialContent) => ComposerFieldProps }) {
  const resolved = resolveContent(master, target);
  const [rawHashtags, setRawHashtags] = useState<{ account: string; value: string }>();
  const hashtagText = rawHashtags?.account === target.account_id && JSON.stringify(rawHashtags.value.split(/\s+/).filter(Boolean)) === JSON.stringify(resolved.hashtags) ? rawHashtags.value : resolved.hashtags.join(' ');
  function reset(field: keyof SocialContent) { const overrides = { ...target.overrides }; delete overrides[field]; if (field === 'hashtags') setRawHashtags(undefined); onChange({ ...target, overrides }); }
  function replace<K extends keyof SocialContent>(field: K, value: SocialContent[K]) { onChange({ ...target, overrides: { ...target.overrides, [field]: { mode: 'replace', value } } }); }
  return <section className={styles.fields} aria-label='What is different on this account'>
    <p className={styles.muted}>This account gets the same as the others until you change something here.</p>
    {(['text', 'link', 'hashtags', 'media'] as const).map(field => <div className={styles.override} key={field}>
      <div className={styles.overrideHead}><strong>{NAMES[field]}: {target.overrides[field] ? 'its own' : 'the same'}</strong>{target.overrides[field] ? <button type='button' className={styles.button} onClick={() => reset(field)}>Use the same {NAMES[field].toLowerCase()}</button> : <button type='button' className={styles.button} onClick={() => replace(field, resolved[field])}>Use different {NAMES[field].toLowerCase()}</button>}</div>
      {target.overrides[field] && field === 'text' && <label>Words on this account<textarea {...fieldIssueProps?.('text')} rows={5} value={resolved.text} onChange={e => replace('text', e.target.value)} /></label>}
      {target.overrides[field] && field === 'link' && <label>Link on this account<input {...fieldIssueProps?.('link')} type='url' value={resolved.link ?? ''} onChange={e => replace('link', e.target.value || null)} /><span className={styles.muted}>Empty means no link here.</span></label>}
      {target.overrides[field] && field === 'hashtags' && <label>Hashtags on this account<input {...fieldIssueProps?.('hashtags')} value={hashtagText} onChange={e => { setRawHashtags({ account: target.account_id, value: e.target.value }); replace('hashtags', e.target.value.split(/\s+/).filter(Boolean)); }} /><span className={styles.muted}>Empty means no hashtags here.</span></label>}
      {target.overrides[field] && field === 'media' && <section tabIndex={-1} {...fieldIssueProps?.('media')}><SocialMedia key={target.account_id} label='Account' contextKey={`${contextKey ?? 'editor'}:account:${target.account_id}`} onBusyChange={onMediaBusyChange} media={resolved.media} onChange={value => replace('media', value)} /></section>}
    </div>)}
  </section>;
}
