'use client';

import { Button, Field, LinkButton } from '@/components/kit/parts';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useLang } from '@/lib/i18n/LangProvider';
import { ACCOUNT_MESSAGES as copy } from '@/lib/i18n/messages/account';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import styles from './SignInForm.module.css';

type Way = 'link' | 'password' | 'reset';
type Problem = 'signInLinkError' | 'signInTooMany' | 'signInWrong' | 'signInError' | 'resetError';

/** An email address and one button. The password way stays for people who have one. */
export default function SignInForm({ next, line, onSignedIn, onRegister }: {
  /** Said first, when a page sent the reader here */
  line?: string;
  next?: string; onSignedIn?: () => void; onRegister: () => void;
}) {
  const { sendSignInLink, login, resetPassword } = useAuth();
  const { lang } = useLang();
  const [way, setWay] = useState<Way>('link');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<'link' | 'reset' | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const receipt = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (sent) receipt.current?.focus(); }, [sent]);

  function change(to: Way) { setWay(to); setProblem(null); setSent(null); }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      if (way === 'password') {
        await login(email, password);
        onSignedIn?.();
      } else {
        if (way === 'link') await sendSignInLink(email, next);
        else await resetPassword(email);
        setSent(way);
      }
    } catch (reason) {
      const failure = reason as { message?: string; code?: string } | null;
      const words = `${failure?.message ?? ''} ${failure?.code ?? ''}`;
      setProblem(/rate[ _]limit/i.test(words) ? 'signInTooMany'
        : way === 'link' ? 'signInLinkError' : way === 'reset' ? 'resetError'
          : /invalid login credentials/i.test(words) ? 'signInWrong' : 'signInError');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.form}>
      {line && <p><b>{line}</b></p>}
      <p>{copy.signInFree[lang]}</p>
      {sent ? (
        <p ref={receipt} tabIndex={-1} role='status' className={styles.receipt}>
          {sent === 'link' ? copy.signInLinkSent[lang].replace('{email}', () => email) : copy.resetSent[lang]}
        </p>
      ) : (
        <form onSubmit={submit} className={styles.form}>
          <Field label={copy.email[lang]} type='email' required autoComplete='email' placeholder={copy.signInPlaceholder[lang]}
            value={email} onChange={event => setEmail(event.target.value)} />
          {way === 'password' && <Field label={copy.signInPassword[lang]} type='password' required minLength={8} autoComplete='current-password'
            value={password} onChange={event => setPassword(event.target.value)} />}
          {problem && <p role='alert' className={styles.problem}>{copy[problem][lang]}</p>}
          <Button type='submit' kind='main' wide disabled={busy}>
            {way === 'link' ? copy.signInLink[lang] : way === 'password' ? copy.signIn[lang] : copy.reset[lang]}
          </Button>
          {way === 'link' && <p className={styles.quiet}>{copy.signInNoPassword[lang]}</p>}
        </form>
      )}
      <div className={styles.others}>
        {way === 'link' && <LinkButton onClick={() => change('password')}>{copy.signInUsePassword[lang]}</LinkButton>}
        {way === 'password' && <LinkButton onClick={() => change('reset')}>{copy.signInForgot[lang]}</LinkButton>}
        {way !== 'link' && <LinkButton onClick={() => change('link')}>{copy.signInUseLink[lang]}</LinkButton>}
        <LinkButton onClick={onRegister}>{copy.signInCreate[lang]}</LinkButton>
      </div>
    </div>
  );
}
