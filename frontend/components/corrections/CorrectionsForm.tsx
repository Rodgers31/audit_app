'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { correctionPrefill } from '@/lib/corrections/contracts';
import type { CorrectionsTransport } from '@/lib/api/corrections';
import { intakeLimits, sendCorrection, validateCorrection, type IntakeDraft, type IntakeField } from '@/lib/api/corrections-intake';
import { useLang } from '@/lib/i18n/LangProvider';
import { correctionsText, type CorrectionsMessage } from './messages';
import styles from './corrections.module.css';

const fields = ['name', 'email', 'organisation', 'page', 'message', 'evidence'] as const;
const required = new Set<IntakeField>(['name', 'email', 'page', 'message']);
const emptyDraft = { name: '', email: '', organisation: '', page: '', message: '', evidence: '', reply: false };

type SendStatus = Awaited<ReturnType<typeof sendCorrection>>;

export default function CorrectionsForm({ target, transport }: {
  target: ReturnType<typeof correctionPrefill>;
  transport: CorrectionsTransport;
}) {
  const { lang } = useLang();
  const t = (key: CorrectionsMessage) => correctionsText(lang, key);
  const [draft, setDraft] = useState<IntakeDraft>({ ...emptyDraft, page: target.page });
  const [errors, setErrors] = useState<Partial<Record<IntakeField, true>>>({});
  const [status, setStatus] = useState<SendStatus | null>(null);
  const [sending, setSending] = useState(false);
  const [focusField, setFocusField] = useState<IntakeField | null>(null);
  const inFlight = useRef(false);
  const retryNonce = useRef<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const website = useRef<HTMLInputElement>(null);
  const feedback = useRef<HTMLParagraphElement>(null);
  const feedbackText = transport === 'live' && status === 'received' ? 'liveReceived'
    : transport === 'live' && status === 'duplicate' ? 'liveDuplicate' : status;
  const success = status === 'received' || status === 'duplicate';

  useEffect(() => {
    if (!focusField) return;
    form.current?.querySelector<HTMLElement>('#corrections-' + focusField)?.focus();
    setFocusField(null);
  }, [focusField]);

  useEffect(() => {
    if (success) feedback.current?.focus();
  }, [success]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || success) return;
    setStatus(null);
    const { errors: nextErrors, submission } = validateCorrection(draft, target.page, target.finding);
    setErrors(nextErrors);
    const firstError = fields.find(field => nextErrors[field]);
    if (firstError) {
      setFocusField(firstError);
      return;
    }

    inFlight.current = true;
    setSending(true);
    try {
      // Bind retries to the same normalized payload even when a user edits
      // and then restores it. The random nonce lives only in this form.
      retryNonce.current ??= crypto.randomUUID();
      const bytes = new TextEncoder().encode(retryNonce.current + JSON.stringify(submission));
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      const result = await sendCorrection(transport, submission, key, website.current?.value ?? '');
      setStatus(result);
      if (result === 'received' || result === 'duplicate') {
        retryNonce.current = null;
        setDraft({ ...emptyDraft, page: target.page });
      }
    } catch {
      setStatus('sendFailed');
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  const currentTarget = correctionPrefill(draft.page, target.finding);
  const finding = currentTarget.page === target.page ? currentTarget.finding : null;
  return (
    <>
      {/* Keep controls out of ordinary form submission before hydration. */}
      {!success && (
        <form ref={form} method='post' noValidate onSubmit={submit} className='space-y-4'>
          {fields.map(field => {
            const id = 'corrections-' + field;
            const description = [
              field === 'page' && id + '-hint',
              field === 'page' && finding !== null && id + '-finding',
              errors[field] && id + '-error',
            ].filter(Boolean).join(' ');
            const props = {
              id,
              className: styles.field,
              value: draft[field],
              required: required.has(field),
              maxLength: intakeLimits[field],
              readOnly: sending,
              'aria-invalid': errors[field],
              'aria-describedby': description || undefined,
              onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
                setDraft(current => ({ ...current, [field]: event.target.value }));
                if (errors[field]) setErrors(current => ({ ...current, [field]: undefined }));
              },
            };
            return (
              <div key={field} className='space-y-1'>
                <label htmlFor={id} className='block text-sm font-semibold'>{t(field)}</label>
                {field === 'message' ? <textarea {...props} rows={4} />
                  : <input {...props} type={field === 'email' ? 'email' : 'text'}
                      inputMode={field === 'page' || field === 'evidence' ? 'url' : undefined}
                      autoComplete={field === 'page' || field === 'evidence' ? 'off'
                        : field === 'organisation' ? 'organization' : field} />}
                {field === 'page' && (
                  <>
                    <p id={id + '-hint'} className='text-sm text-neutral-muted'>{t('pageHint')}</p>
                    {finding !== null && <p id={id + '-finding'} className='text-sm font-semibold'>{t('finding')} #{finding}</p>}
                  </>
                )}
                {errors[field] && <p id={id + '-error'} className='text-sm text-signal-alarm'>{t(`${field}Error`)}</p>}
              </div>
            );
          })}
          <div hidden><input ref={website} name='website' autoComplete='off' tabIndex={-1} maxLength={256} /></div>
          <label className={`${styles.checkbox} flex min-h-11 cursor-pointer items-center gap-3 rounded px-1 py-2 text-sm font-medium`}>
            <input type='checkbox' className='size-6 shrink-0 accent-[var(--signal-context)]' checked={draft.reply}
              disabled={sending} onChange={event => setDraft(current => ({ ...current, reply: event.target.checked }))} />
            {t('reply')}
          </label>
          <button type='submit' aria-disabled={sending} className={`audit-control ${styles.primary}`}>
            {t(sending ? 'sending' : 'send')}
          </button>
        </form>
      )}
      <p role='status' ref={feedback} tabIndex={success ? -1 : undefined}
        className={`text-sm font-medium ${status && !success ? 'mt-3 text-signal-alarm' : ''}`}>
        {feedbackText && t(feedbackText)}
      </p>
      {success && (
        <button type='button' className='audit-control mt-3' onClick={() => {
          setStatus(null);
          // The form is mounted again after the feedback is removed.
          requestAnimationFrame(() => form.current?.querySelector('input')?.focus());
        }}>{t('more')}</button>
      )}
    </>
  );
}
