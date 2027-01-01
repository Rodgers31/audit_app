'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { intakeLimits, sendCorrection, validateCorrection, type IntakeDraft, type IntakeField } from '@/lib/api/corrections-intake';
import { useLang } from '@/lib/i18n/LangProvider';
import { correctionsText, type CorrectionsMessage } from './messages';
import styles from './corrections.module.css';

const FIELDS = ['page', 'message', 'evidence', 'organisation', 'email'] as const;
const empty = (page: string): IntakeDraft => ({ page, message: '', evidence: '', organisation: '', email: '', reply: false, answer: false });

type SendStatus = Awaited<ReturnType<typeof sendCorrection>>;

export default function CorrectionsForm({ page }: { page: string }) {
  const { lang } = useLang();
  const t = (key: CorrectionsMessage) => correctionsText(lang, key);
  const [draft, setDraft] = useState(() => empty(page));
  const [errors, setErrors] = useState<Partial<Record<IntakeField, true>>>({});
  const [status, setStatus] = useState<SendStatus | null>(null);
  const [sending, setSending] = useState(false);
  const [focusField, setFocusField] = useState<IntakeField | null>(null);
  const inFlight = useRef(false);
  const retryNonce = useRef<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const website = useRef<HTMLInputElement>(null);
  const feedback = useRef<HTMLParagraphElement>(null);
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
    const { errors: nextErrors, submission } = validateCorrection(draft);
    setErrors(nextErrors);
    const firstError = FIELDS.find(field => nextErrors[field]);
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
      const result = await sendCorrection(submission, key, website.current?.value ?? '');
      setStatus(result);
      if (result === 'received' || result === 'duplicate') {
        retryNonce.current = null;
        setDraft(empty(page));
      }
    } catch {
      setStatus('sendFailed');
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  const field = (name: IntakeField, label: CorrectionsMessage, hint?: CorrectionsMessage) => {
    const id = 'corrections-' + name;
    const props = {
      id,
      className: styles.field,
      value: draft[name],
      required: name !== 'evidence',
      maxLength: intakeLimits[name],
      readOnly: sending,
      'aria-invalid': errors[name],
      'aria-describedby': [hint && id + '-hint', errors[name] && id + '-error'].filter(Boolean).join(' ') || undefined,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const value = event.target.value;
        setDraft(current => ({ ...current, [name]: value }));
        if (errors[name]) setErrors(current => ({ ...current, [name]: undefined }));
      },
    };
    return (
      <div className='space-y-1'>
        <label htmlFor={id} className='block text-sm font-semibold'>{t(label)}</label>
        {name === 'message' ? <textarea {...props} rows={4} />
          : <input {...props} type={name === 'email' ? 'email' : 'text'}
              inputMode={name === 'page' || name === 'evidence' ? 'url' : undefined}
              autoComplete={name === 'email' ? 'email' : name === 'organisation' ? 'organization' : 'off'} />}
        {hint && <p id={id + '-hint'} className='text-sm text-neutral-muted'>{t(hint)}</p>}
        {errors[name] && <p id={id + '-error'} className='text-sm text-signal-alarm'>{t(`${name}Error`)}</p>}
      </div>
    );
  };

  /** A box to tick, and the field it opens. */
  const choice = (name: 'reply' | 'answer', label: CorrectionsMessage, opens: ReactNode) => (
    <div className='space-y-1'>
      <label className={`${styles.checkbox} flex min-h-11 cursor-pointer items-center gap-3 rounded px-1 py-2 text-sm font-medium`}>
        <input type='checkbox' className='size-6 shrink-0 accent-[var(--signal-context)]' checked={draft[name]}
          disabled={sending} onChange={event => { const on = event.target.checked; setDraft(current => ({ ...current, [name]: on })); }} />
        {t(label)}
      </label>
      {draft[name] && opens}
    </div>
  );

  return (
    <>
      {/* Keep controls out of ordinary form submission before hydration. */}
      {!success && (
        <form ref={form} method='post' noValidate onSubmit={submit} className='space-y-4'>
          {field('page', 'page', 'pageHint')}
          {field('message', draft.reply ? 'yourReply' : 'message')}
          {field('evidence', 'evidence')}
          {choice('reply', 'reply', field('organisation', 'organisation'))}
          {choice('answer', 'answer', field('email', 'email', 'emailHint'))}
          <div hidden><input ref={website} name='website' autoComplete='off' tabIndex={-1} maxLength={256} /></div>
          <button type='submit' aria-disabled={sending} className={`audit-control ${styles.primary}`}>
            {t(sending ? 'sending' : 'send')}
          </button>
        </form>
      )}
      <p role='status' ref={feedback} tabIndex={success ? -1 : undefined}
        className={`text-sm font-medium ${status && !success ? 'mt-3 text-signal-alarm' : ''}`}>
        {status && t(status)}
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
