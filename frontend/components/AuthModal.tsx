'use client';

import SignInForm from '@/components/account/SignInForm';
import { browserConsentFixture, submitConsentDraft } from '@/lib/auth/consent';
import { createSignupIntent, SignupNoticeChangedError, useSignupOffer } from '@/lib/auth/signupConsent';
import { useLang } from '@/lib/i18n/LangProvider';
import { ACCOUNT_MESSAGES as accountCopy } from '@/lib/i18n/messages/account';
import { consent } from '@/lib/i18n/messages/consent';
import { useAuth } from '@/lib/auth/AuthProvider';
import { Eye, EyeOff, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import styles from './AuthModal.module.css';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: 'login' | 'register';
  /** Where the link in the email brings the reader back to */
  next?: string;
  /** Said first, when a page sent the reader here */
  line?: string;
}

/** The sign-in panel. Nothing on the site needs it except following, alerts and saved PDFs. */
export default function AuthModal({ isOpen, onClose, initialMode = 'login', next, line }: AuthModalProps) {
  const { t, lang } = useLang();
  const [mode, setMode] = useState(initialMode);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => { if (isOpen) setMode(initialMode); }, [isOpen, initialMode]);

  useEffect(() => {
    const panel = dialog.current;
    if (!isOpen || !panel) return;
    const opener = document.activeElement;
    panel.showModal();
    return () => {
      panel.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) dialog.current?.querySelector<HTMLElement>('#auth-heading')?.focus();
  }, [isOpen, mode]);

  const closeDialog = useCallback(() => {
    dialog.current?.close();
    onClose();
  }, [onClose]);

  if (!isOpen) return null;
  return (
    <dialog ref={dialog} aria-labelledby='auth-heading' className={styles.panel}
      onCancel={event => { event.preventDefault(); closeDialog(); }}
      onClick={event => { if (event.target === dialog.current) closeDialog(); }}>
      {mode === 'register' ? (
        <SignupForm onClose={closeDialog} signIn={() => setMode('login')} />
      ) : (
        <section>
          <div className={styles.head}>
            <h2 id='auth-heading' tabIndex={-1}>{accountCopy.signInTitle[lang]}</h2>
            <button type='button' onClick={closeDialog} aria-label={t('foundation.close')} className='audit-control min-w-11 px-0'>
              <X size={20} aria-hidden='true' />
            </button>
          </div>
          <div className={styles.body}><SignInForm next={next} line={line} onSignedIn={closeDialog} onRegister={() => setMode('register')} /></div>
        </section>
      )}
    </dialog>
  );
}

function SignupForm({ onClose, signIn }: { onClose: () => void; signIn: () => void }) {
  const { register } = useAuth();
  const { lang } = useLang();
  const fixture = browserConsentFixture();
  const { offer, retry } = useSignupOffer(lang, !fixture);
  const [agreement, setAgreement] = useState<string | null>(null);
  const notice = typeof offer !== 'string' && offer.active ? offer.notice : null;
  const agreementKey = fixture ? lang : notice?.sha256;
  const agreed = agreementKey !== undefined && agreement === agreementKey;
  const unavailable = !fixture && (offer === 'failed' || (typeof offer !== 'string' && offer.active && !notice));
  const canSubmit = fixture ? agreed : typeof offer !== 'string' && (!offer.active || (!!notice && agreed));
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [received, setReceived] = useState<'draft_received' | 'confirmation_pending' | null>(null);
  const [error, setError] = useState<'rateLimited' | 'existingAccount' | 'failed' | null>(null);
  const receipt = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (received) receipt.current?.focus(); }, [received]);
  const alive = useRef(false);
  const inFlight = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !canSubmit) return;
    const fields = new FormData(event.currentTarget);
    const email = String(fields.get('email') ?? '');
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      if (fixture) {
        const result = await submitConsentDraft('signup', email, lang, agreed);
        if (alive.current) setReceived(result);
      } else {
        const password = String(fields.get('password'));
        const name = String(fields.get('name') || '') || undefined;
        const intent = notice ? await createSignupIntent(email, notice, agreed) : null;
        if (!alive.current) return;
        const result = intent ? await register(email, password, name, intent) : await register(email, password, name);
        if (!alive.current) return;
        if (result.status === 'confirmation_pending') setReceived(result.status);
        else onClose();
      }
    } catch (reason) {
      if (alive.current) {
        if (reason instanceof SignupNoticeChangedError) {
          setAgreement(null);
          retry();
          return;
        }
        const failure = reason as { message?: string; code?: string } | null;
        const reasonText = String(failure?.message ?? '') + ' ' + String(failure?.code ?? '');
        setError(/rate[ _]limit/i.test(reasonText) ? 'rateLimited' :
          /user already registered/i.test(reasonText) ? 'existingAccount' : 'failed');
      }
    } finally {
      inFlight.current = false;
      if (alive.current) setBusy(false);
    }
  }

  const field = 'mt-1 block min-h-11 w-full rounded border border-neutral-muted bg-surface-base px-3 text-base text-neutral-text';
  const legalLink = 'inline-flex min-h-11 min-w-11 items-center underline underline-offset-2';
  const terms = <a href={notice?.terms_path ?? '/terms'} target='_blank' rel='noreferrer' className={legalLink}>{notice?.terms_label ?? consent.terms[lang]}</a>;
  const privacy = <a href={notice?.privacy_path ?? '/privacy'} target='_blank' rel='noreferrer' className={legalLink}>{notice?.privacy_label ?? consent.privacy[lang]}</a>;
  return (
    <section className='min-h-full bg-surface-base p-5 text-neutral-text sm:p-8'>
      <div className='flex items-center justify-between gap-3 border-b border-neutral-border pb-3'>
        <h2 id='auth-heading' tabIndex={-1} className='font-display text-3xl font-semibold'>{consent.signup[lang]}</h2>
        <button type='button' className='audit-control min-w-11' onClick={onClose} aria-label={consent.close[lang]}><X size={18} aria-hidden='true' /></button>
      </div>
      {!received && <form onSubmit={submit} className='space-y-4 pt-4 text-sm'>
        {fixture && <p className='text-neutral-muted'>{consent.signupDraft[lang]}</p>}
        <label className='block font-medium'>{consent.email[lang]}
          <input name='email' type='email' required autoComplete='email' pattern={fixture ? '[^@ ]+@example\\.test' : undefined} className={field} />
        </label>
        <label className='block font-medium'>{consent.name[lang]}<input name='name' autoComplete='nickname' className={field} /></label>
        <div>
          <label htmlFor='signup-password' className='font-medium'>{consent.password[lang]}</label>
          <div className='relative'>
            <input id='signup-password' name='password' type={visible ? 'text' : 'password'} required minLength={8} autoComplete='new-password'
              aria-describedby='signup-password-hint' className={field + ' pr-12'} />
            <button type='button' className='absolute inset-y-0 right-0 grid w-11 place-items-center' onClick={() => setVisible(!visible)}
              aria-label={(visible ? consent.hide : consent.show)[lang]}>
              {visible ? <EyeOff size={18} aria-hidden='true' /> : <Eye size={18} aria-hidden='true' />}
            </button>
          </div>
          <p id='signup-password-hint' className='mt-1 text-neutral-muted'>{consent.passwordHint[lang]}</p>
        </div>
        {fixture || notice ? <div className='flex items-start'>
          <label htmlFor='signup-agreement' className='flex h-11 w-11 shrink-0 items-center justify-center'>
            <input id='signup-agreement' type='checkbox' required aria-labelledby='signup-wording'
              checked={agreed} onChange={event => setAgreement(event.target.checked ? agreementKey ?? null : null)} className='h-5 w-5 accent-gov-forest' />
          </label>
          <p id='signup-wording' className='pt-2'>
            <label htmlFor='signup-agreement'>{notice?.wording ?? consent.agreement[lang]} </label>
            {terms} {consent.and[lang]} {privacy}.
          </p>
        </div> : <p className='text-neutral-muted'>{consent.signupNotice[lang]} {terms} · {privacy}</p>}
        {unavailable && <p role='alert' className='text-signal-alarm'>
          {consent.failed[lang]} <button type='button' onClick={retry} className='min-h-11 underline'>{consent.tryAgain[lang]}</button>
        </p>}
        {error && <p role='alert' className='text-signal-alarm'>{consent[error][lang]}</p>}
        <button type='submit' disabled={busy || !canSubmit}
          className='min-h-11 w-full rounded bg-gov-forest px-4 font-semibold text-white disabled:opacity-60'>
          {(busy ? consent.sending : consent.signup)[lang]}
        </button>
      </form>}
      {received && <p ref={receipt} tabIndex={-1} role='status' className='mt-4'>
        {received === 'confirmation_pending' ? accountCopy.signupPending[lang] : consent.draftReceived[lang]}
      </p>}
      <button type='button' onClick={signIn} className='min-h-11 text-sm underline underline-offset-2'>{consent.signIn[lang]}</button>
    </section>
  );
}
