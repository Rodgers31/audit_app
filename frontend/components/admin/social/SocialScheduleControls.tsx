'use client';
import { decodePost, ScheduleEditInput, SocialApiError, SocialPost, SocialSystemStatus } from '@/lib/api/social';
import { useSocialMutation } from '@/lib/hooks/useSocial';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { SocialErrorBanner } from './SocialNotice';
import useDeliveryWorkerReadiness from './useDeliveryWorkerReadiness';
import { kenyaFirst } from '@/components/admin/posts/times';
import { resolveCivilTime } from './socialDocument';
import styles from './social.module.css';

export default function SocialScheduleControls({ post, system, disabled, onUpdated }: { post: SocialPost; system?: SocialSystemStatus; disabled: boolean; onUpdated: (post: SocialPost) => void }) {
  const publication = post.publication!;
  const mutation = useSocialMutation();
  const workerIssue = useDeliveryWorkerReadiness(system?.worker);
  const workerDescriptionId = useId();
  const [reason, setReason] = useState('');
  const [localTime, setLocalTime] = useState(publication.requested_local_time?.slice(0, 16) ?? '');
  const [timezone, setTimezone] = useState(publication.schedule_timezone ?? 'Africa/Nairobi');
  const [offsetChoice, setOffsetChoice] = useState('');
  const [acknowledged, setAcknowledged] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const running = useRef(false);
  const previousPublication = useRef({ id: publication.id, version: publication.version });
  useEffect(() => {
    if (previousPublication.current.id === publication.id && previousPublication.current.version === publication.version) return;
    previousPublication.current = { id: publication.id, version: publication.version };
    setLocalTime(publication.requested_local_time?.slice(0, 16) ?? '');
    setTimezone(publication.schedule_timezone ?? 'Africa/Nairobi');
    setOffsetChoice('');
    setAcknowledged([]);
  }, [publication.id, publication.version, publication.requested_local_time, publication.schedule_timezone]);
  const civil = useMemo(() => resolveCivilTime(localTime, timezone), [localTime, timezone]);
  const selected = civil.candidates.length === 1 ? civil.candidates[0] : civil.candidates.find(c => c.offset === offsetChoice);
  const blocked = disabled || mutation.isPending || post.editorial_state !== 'approved' || !!publication.cancel_requested_at || system?.publishing_enabled !== true || !reason.trim() || !post.targets.some(t => ['ready', 'queued'].includes(t.state)) || post.targets.some(t => ['claimed', 'dispatching', 'processing', 'reconciling'].includes(t.state));
  const warnings = mutation.error?.code === 'WARNINGS_NOT_ACKNOWLEDGED' ? mutation.error.fieldErrors : [];
  async function change(scheduled: boolean) {
    if (blocked || running.current || (!scheduled && workerIssue) || scheduled && !selected) return;
    running.current = true; setMessage('');
    const requestedAt = Date.now(), requestedLocal = localTime.length === 16 ? `${localTime}:00` : localTime;
    const body: ScheduleEditInput = { expected_version: post.version, publication_id: publication.id, expected_publication_version: publication.version, reason, acknowledged_warning_codes: acknowledged };
    const request = scheduled ? { ...body, schedule: { local_time: requestedLocal, timezone, utc_offset: selected!.offset } } : body;
    try {
      const result = await mutation.run(`/posts/${encodeURIComponent(post.id)}/${scheduled ? 'reschedule' : 'publish-now'}`, request, value => {
        const next = decodePost(value), changed = next.publication;
        const due = Date.parse(changed?.scheduled_for ?? '');
        const stable = next.id === post.id && next.version === post.version + 1 && next.revision_id === post.revision_id && next.editorial_state === post.editorial_state && JSON.stringify(next.document) === JSON.stringify(post.document) && JSON.stringify(next.references) === JSON.stringify(post.references) && changed && changed.id === publication.id && changed.revision_id === publication.revision_id && changed.version === publication.version + 1 && changed.approved_at === publication.approved_at && changed.approved_by === publication.approved_by && changed.cancel_requested_at === publication.cancel_requested_at;
        const exactTime = Number.isFinite(due) && (scheduled ? due === Date.parse(selected!.utc) && changed?.schedule_timezone === timezone && changed?.requested_local_time === requestedLocal : due >= requestedAt - 5_000 && due <= Date.now() + 5_000 && changed?.schedule_timezone === 'UTC');
        let moved = 0;
        const stableTargets = next.targets.length === post.targets.length && new Set(next.targets.map(t => t.id)).size === post.targets.length && post.targets.every(old => {
          const target = next.targets.find(t => t.id === old.id);
          if (!target || target.account_id !== old.account_id || target.platform !== old.platform) return false;
          if (JSON.stringify(target) === JSON.stringify(old)) return true;
          if (!['ready', 'queued'].includes(old.state) || old.published_at !== null || old.remote_url !== null || target.state !== 'queued' || target.published_at !== old.published_at || target.remote_url !== old.remote_url || target.safe_error_message !== old.safe_error_message || Date.parse(target.next_action_at ?? '') !== due) return false;
          moved++; return true;
        });
        if (!stable || !exactTime || !stableTargets || (moved === 0 && !post.targets.some(t => ['ready', 'queued'].includes(t.state) && Date.parse(t.next_action_at ?? '') === due))) throw new SocialApiError('INVALID_RESPONSE', 'The schedule response did not confirm the unchanged authorization, exact due time and independent destinations. Refresh before continuing; the original command key was preserved.');
        return next;
      }, { postId: post.id });
      onUpdated(result); setAcknowledged([]);
      setMessage(scheduled ? 'Moved.' : 'It is going out now. What happened shows below.');
    } catch { /* The typed error and exact command key remain available. */ }
    finally { running.current = false; }
  }
  return <section className={styles.schedule} aria-label='Change its time'>
    <h3>Change its time</h3>
    <p>{publication.scheduled_for ? kenyaFirst(publication.scheduled_for) : 'It has no time yet'}</p>
    <p className={styles.muted}>Only what hasn’t started to go out can move.</p>
    {publication.cancel_requested_at && <p className={styles.notice}>It was stopped. Anything already on its way still shows below until we know.</p>}
    <label>Why change it?<input value={reason} disabled={disabled || mutation.isPending} onChange={e => setReason(e.target.value)} /></label>
    <div className={styles.twoFields}><label>New day and time<input type='datetime-local' value={localTime} disabled={disabled || mutation.isPending} onChange={e => { setLocalTime(e.target.value); setOffsetChoice(''); }} /></label><label>Time zone for it<input value={timezone} disabled={disabled || mutation.isPending} onChange={e => { setTimezone(e.target.value); setOffsetChoice(''); }} /></label></div>
    {civil.error && <p className={styles.notice}>{civil.error}</p>}
    {civil.candidates.length > 1 && <label>The clocks change, so this hour comes twice<select value={offsetChoice} onChange={e => setOffsetChoice(e.target.value)}><option value=''>Pick one</option>{civil.candidates.map(c => <option key={c.offset} value={c.offset}>{kenyaFirst(c.utc)}</option>)}</select></label>}
    {selected && <p className={styles.muted}>{kenyaFirst(selected.utc)}</p>}
    {warnings.map(w => <label key={`${w.code}:${w.field}`} className={styles.reviewCheck}><input type='checkbox' checked={acknowledged.includes(w.code)} onChange={e => setAcknowledged(e.target.checked ? [...acknowledged, w.code] : acknowledged.filter(c => c !== w.code))} />{w.message}</label>)}
    {workerIssue && <p className={styles.muted} id={workerDescriptionId}>{workerIssue}</p>}
    <div className={styles.actions}><button type='button' className={styles.button} disabled={blocked || !selected || Date.parse(selected.utc) <= Date.now()} onClick={() => change(true)}>Move it</button><button type='button' className={styles.button} disabled={blocked || !!workerIssue} aria-describedby={workerIssue ? workerDescriptionId : undefined} onClick={() => change(false)}>Send it now instead</button></div>
    {mutation.error && <SocialErrorBanner error={mutation.error} context='schedule' />}
    {message && <p role='status' className={styles.success}>{message}</p>}
  </section>;
}
