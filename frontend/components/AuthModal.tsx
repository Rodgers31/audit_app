'use client';

import { browserConsentFixture, submitConsentDraft } from '@/lib/auth/consent';
import { createSignupIntent, SignupNoticeChangedError, useSignupOffer } from '@/lib/auth/signupConsent';
import { useLang } from '@/lib/i18n/LangProvider';
import { ACCOUNT_MESSAGES as accountCopy } from '@/lib/i18n/messages/account';
import { consent } from '@/lib/i18n/messages/consent';
import { useAuth } from '@/lib/auth/AuthProvider';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';

type Mode = 'login' | 'register' | 'forgot';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: 'login' | 'register';
}

export default function AuthModal({ isOpen, onClose, initialMode = 'login' }: AuthModalProps) {
  const { login, resetPassword } = useAuth();
  const { t } = useLang();
  const reduceMotion = useReducedMotion();
  const sheetTransition = { duration: reduceMotion ? 0 : 0.22 };
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [errorHint, setErrorHint] = useState<'login-failed' | 'generic' | null>(null);

  // Reset form when modal opens/closes
  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setEmail('');
      setPassword('');
      setError('');
      setShowPassword(false);
      setResetSent(false);
      setErrorHint(null);
    }
  }, [isOpen, initialMode]);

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

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setError('');
      setIsSubmitting(true);

      try {
        if (mode === 'forgot') {
          await resetPassword(email);
          setResetSent(true);
        } else {
          await login(email, password);
          closeDialog();
        }
      } catch (err: any) {
        const raw = err?.message || err?.code || '';
        const code = err?.code || '';
        const combined = `${raw} ${code}`.toLowerCase();

        if (combined.includes('rate_limit') || combined.includes('rate limit')) {
          setError('Too many attempts — please wait a few minutes before trying again.');
          setErrorHint('generic');
        } else if (mode === 'login' && combined.includes('invalid login credentials')) {
          setError(
            "The email or password you entered is incorrect. If you don't have an account yet, create one below."
          );
          setErrorHint('login-failed');
        } else {
          const msg =
            raw ||
            (mode === 'login'
              ? 'Something went wrong. Please try again.'
              : 'Could not send reset email. Please try again.');
          setError(typeof msg === 'string' ? msg : JSON.stringify(msg));
          setErrorHint('generic');
        }
      } finally {
        setIsSubmitting(false);
      }
    },
    [mode, email, password, login, resetPassword, closeDialog]
  );

  if (!isOpen) return null;
  return (
    <motion.dialog ref={dialog} aria-labelledby='auth-heading' onCancel={event => { event.preventDefault(); closeDialog(); }}
      onClick={event => { if (event.target === dialog.current) closeDialog(); }}
      initial={reduceMotion ? false : { opacity: 0, x: 60 }}
      animate={{ opacity: 1, x: 0 }} transition={sheetTransition}
      className='fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-dvh w-full max-w-md overflow-y-auto border-0 p-0 backdrop:bg-black/50'>
      {mode === 'register' ? (
        <SignupForm onClose={closeDialog} signIn={() => { setMode('login'); setError(''); }} />
      ) : (
            <div className='min-h-full bg-gov-dark p-8 flex flex-col'>
              {/* Close */}
              <button
                type='button' onClick={closeDialog} aria-label={t('foundation.close')}
                className='inline-flex min-h-11 min-w-11 items-center justify-center self-end rounded border border-white/25 text-white transition-colors hover:bg-white/10'>
                <X className='w-5 h-5' aria-hidden='true' />
              </button>

              {/* Header */}
              <div className='mt-8 mb-10'>
                <h2 id='auth-heading' tabIndex={-1} className='text-2xl font-bold text-white'>
                  {mode === 'login'
                    ? 'Welcome back'
                    : 'Reset your password'}
                </h2>
                <p className='text-white/60 mt-2 text-sm'>
                  {mode === 'login'
                    ? 'Sign in to access your watchlist, alerts, and saved data.'
                    : "Enter your email and we'll send you a secure link to reset your password."}
                </p>
              </div>

              {/* ── Forgot-password success state ── */}
              {mode === 'forgot' && resetSent ? (
                <motion.div
                  initial={reduceMotion ? false : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={sheetTransition}
                  className='flex-1 flex flex-col'>
                  <div className='bg-gov-sage/15 border border-gov-sage/30 rounded-2xl p-6 text-center'>
                    <CheckCircle2 className='w-12 h-12 mx-auto text-gov-sage mb-4' />
                    <h3 className='text-lg font-bold text-white mb-2'>Check your inbox</h3>
                    <p className='text-white/70 text-sm leading-relaxed mb-1'>
                      We&apos;ve sent a password reset link to:
                    </p>
                    <p className='text-gov-gold font-medium text-sm mb-4'>{email}</p>
                    <p className='text-white/50 text-xs leading-relaxed'>
                      Click the link in the email to choose a new password. The link expires in 1
                      hour. If you don&apos;t see it, check your spam or junk folder.
                    </p>
                  </div>

                  <button
                    type='button'
                    onClick={() => {
                      setMode('login');
                      setError('');
                      setResetSent(false);
                    }}
                    className='mt-6 flex items-center justify-center gap-2 text-white/60 hover:text-white text-sm transition-colors'>
                    <ArrowLeft className='w-4 h-4' />
                    Back to sign in
                  </button>
                </motion.div>
              ) : (
                /* ── Form ── */
                <form onSubmit={handleSubmit} className='flex-1 flex flex-col space-y-5'>
                  {/* Email */}
                  <div>
                    <label className='block text-xs font-semibold uppercase tracking-wider text-white/50 mb-1.5'>
                      Email
                    </label>
                    <div className='relative'>
                      <Mail className='absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40' />
                      <input
                        type='email'
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder='your@email.com'
                        className='w-full pl-10 pr-4 py-3 rounded-xl bg-white/10 border border-white/15 text-white placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-gov-sage/60 focus:border-transparent transition-[border-color,box-shadow]'
                        autoComplete='email'
                      />
                    </div>
                  </div>

                  {/* Password (hidden in forgot mode) */}
                  <AnimatePresence mode='popLayout'>
                    {mode !== 'forgot' && (
                      <motion.div
                        initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: reduceMotion ? 0 : 0.2 }}>
                        <label className='block text-xs font-semibold uppercase tracking-wider text-white/50 mb-1.5'>
                          Password
                        </label>
                        <div className='relative'>
                          <input
                            type={showPassword ? 'text' : 'password'}
                            required
                            minLength={8}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder='••••••••'
                            className='w-full pl-4 pr-12 py-3 rounded-xl bg-white/10 border border-white/15 text-white placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-gov-sage/60 focus:border-transparent transition-[border-color,box-shadow]'
                            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                          />
                          <button
                            type='button'
                            onClick={() => setShowPassword(!showPassword)}
                            className='absolute right-3 top-1/2 -translate-y-1/2 text-white/40 hover:text-white/70 transition-colors'>
                            {showPassword ? (
                              <EyeOff className='w-4 h-4' />
                            ) : (
                              <Eye className='w-4 h-4' />
                            )}
                          </button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Forgot password link (login mode only) */}
                  {mode === 'login' && (
                    <div className='flex justify-end -mt-2'>
                      <button
                        type='button'
                        onClick={() => {
                          setMode('forgot');
                          setError('');
                        }}
                        className='text-xs text-white/40 hover:text-gov-gold transition-colors'>
                        Forgot your password?
                      </button>
                    </div>
                  )}

                  {/* Error */}
                  <AnimatePresence>
                    {error && (
                      <motion.div
                        initial={reduceMotion ? false : { opacity: 0, y: -8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={sheetTransition}
                        className='rounded-xl bg-gov-copper/20 border border-gov-copper/30 overflow-hidden'>
                        <div className='flex items-start gap-2 p-3 text-gov-copper text-sm'>
                          <AlertCircle className='w-4 h-4 mt-0.5 flex-shrink-0' />
                          <span>{error}</span>
                        </div>
                        {errorHint === 'login-failed' && mode === 'login' && (
                          <div className='px-3 pb-3 space-y-2'>
                            <p className='text-white/40 text-xs'>
                              Have an account? Your password may be wrong. New here? Sign up in
                              seconds.
                            </p>
                            <div className='flex gap-2'>
                              <button
                                type='button'
                                onClick={() => {
                                  setMode('forgot');
                                  setError('');
                                  setErrorHint(null);
                                }}
                                className='flex-1 py-2 text-xs font-semibold rounded-lg bg-white/10 text-white/70 hover:bg-white/15 transition-colors'>
                                Reset password
                              </button>
                              <button
                                type='button'
                                onClick={() => {
                                  setMode('register');
                                  setError('');
                                  setErrorHint(null);
                                }}
                                className='flex-1 py-2 text-xs font-semibold rounded-lg bg-gov-sage/20 text-gov-sage hover:bg-gov-sage/30 transition-colors'>
                                Create account
                              </button>
                            </div>
                          </div>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Submit */}
                  <button
                    type='submit'
                    disabled={isSubmitting}
                    className='flex items-center justify-center gap-2 w-full py-3.5 rounded-xl bg-gov-sage text-white font-semibold hover:bg-gov-sage/90 motion-safe:active:scale-[0.98] focus:outline-none focus:ring-2 focus:ring-gov-sage/60 focus:ring-offset-2 focus:ring-offset-gov-dark transition-[background-color,box-shadow,opacity,transform] disabled:opacity-60 disabled:cursor-not-allowed shadow-lg'>
                    {isSubmitting ? (
                      <Loader2 className='w-5 h-5 animate-spin' />
                    ) : (
                      <>
                        {mode === 'login'
                          ? 'Sign In'
                          : 'Send Reset Link'}
                        <ArrowRight className='w-4 h-4' />
                      </>
                    )}
                  </button>

                  {/* Toggle mode */}
                  <div className='text-center space-y-2 pt-2'>
                    {mode === 'forgot' ? (
                      <button
                        type='button'
                        onClick={() => {
                          setMode('login');
                          setError('');
                        }}
                        className='flex items-center justify-center gap-2 mx-auto text-white/50 hover:text-white text-sm transition-colors'>
                        <ArrowLeft className='w-4 h-4' />
                        Back to sign in
                      </button>
                    ) : (
                      <p className='text-white/50 text-sm'>
                        Don&apos;t have an account?{' '}
                        <button
                          type='button'
                          onClick={() => {
                            setMode('register');
                            setError('');
                          }}
                          className='text-gov-sage hover:text-gov-gold underline underline-offset-2 font-medium transition-colors'>
                          Sign up
                        </button>
                      </p>
                    )}
                  </div>
                </form>
              )}

              {/* Footer */}
              <div className='mt-10 pt-6 border-t border-white/10'>
                <p className='text-white/30 text-xs text-center'>
                  This app is free and open. Accounts unlock watchlists, alerts, and PDF exports.
                </p>
              </div>
            </div>
      )}
    </motion.dialog>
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
            {terms} {consent.and[lang]} {privacy}{fixture ? '.' : ''}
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
