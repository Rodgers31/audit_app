'use client';

import { subscribeNewsletter } from '@/lib/api/auth';
import {
  browserConsentFixture, loadNewsletterOffer, requestNewsletterConfirmation, submitConsentDraft,
  type NewsletterOffer,
} from '@/lib/auth/consent';
import { useLang } from '@/lib/i18n/LangProvider';
import type { Lang } from '@/lib/i18n/messages';
import { consent } from '@/lib/i18n/messages/consent';
import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';

const subscribe = () => () => {};
type Result = Awaited<ReturnType<typeof subscribeNewsletter>>['status'] | 'pending' | 'confirmation_requested';
type OfferRead = { lang: Lang; offer: NewsletterOffer | null };

export default function NewsletterBanner() {
  const { lang } = useLang();
  const id = useId();
  const fixture = useSyncExternalStore(subscribe, browserConsentFixture, () => null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [result, setResult] = useState<Result | null>(null);
  const [offerRead, setOfferRead] = useState<OfferRead | null>(null);
  const [offerRetry, setOfferRetry] = useState(0);
  const message = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (result) message.current?.focus(); }, [result]);
  const [error, setError] = useState<'failed' | 'signedLink' | null>(null);
  const current = offerRead?.lang === lang ? offerRead : null;
  const reviewed = current?.offer?.active ? current.offer.notice : null;
  const canSubmit = fixture || current?.offer?.active === false || reviewed;
  const offerFailed = current && !current.offer;

  useEffect(() => {
    if (browserConsentFixture()) return;
    const abort = new AbortController();
    void loadNewsletterOffer(lang, abort.signal).then(
      offer => { if (!abort.signal.aborted) setOfferRead({ lang, offer }); },
      () => { if (!abort.signal.aborted) setOfferRead({ lang, offer: null }); },
    );
    return () => abort.abort();
  }, [lang, offerRetry]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !canSubmit) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      if (fixture) {
        setResult(await submitConsentDraft('newsletter', email, lang));
      } else if (reviewed) {
        setResult(await requestNewsletterConfirmation(email, reviewed));
      } else {
        setResult((await subscribeNewsletter(email)).status);
      }
      setEmail('');
    } catch (reason) {
      const response = (reason as { response?: { status?: number } } | null)?.response;
      setError(!fixture && response?.status === 403 ? 'signedLink' : 'failed');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={id} className='mx-auto max-w-xl rounded border border-neutral-border bg-surface-base px-4 py-3 text-neutral-text sm:px-6'>
      <h2 id={id} className='font-display text-2xl font-semibold'>{consent.digest[lang]}</h2>
      <p className='text-sm text-neutral-muted'>{consent.cadence[lang]}</p>
      {!result && (
        <form onSubmit={submit} className='mt-2'>
          <label htmlFor={id + '-email'} className='text-sm font-medium'>{consent.email[lang]}</label>
          <div className='mt-1 flex flex-wrap gap-2'>
            <input id={id + '-email'} type='email' autoComplete='email' required value={email}
              readOnly={busy} pattern={fixture ? '[^@ ]+@example\\.test' : undefined}
              aria-describedby={id + '-notice'} onChange={e => setEmail(e.target.value)}
              className='min-h-11 min-w-0 flex-[1_1_10rem] rounded border border-neutral-muted bg-surface-base px-3 text-base' />
            <button type='submit' disabled={busy || !canSubmit}
              className='min-h-11 rounded bg-gov-forest px-4 text-sm font-semibold text-white disabled:opacity-60'>
              {busy ? consent.sending[lang] : consent.subscribe[lang]}
            </button>
          </div>
        </form>
      )}
      <p id={id + '-notice'} className='mt-1 text-sm text-neutral-muted'>
        {reviewed?.wording ?? (fixture ? consent.fixtureNotice : consent.notice)[lang]}{' '}
        <a href={reviewed?.privacy_path ?? '/privacy'} className='inline-flex min-h-11 items-center underline underline-offset-2'>
          {reviewed?.privacy_label ?? consent.privacy[lang]}
        </a>
      </p>
      <p ref={message} tabIndex={-1} role='status' className='text-sm font-semibold'>{result && consent[result][lang]}</p>
      {error && <p role='alert' className='text-sm text-signal-alarm'>{consent[error][lang]}</p>}
      {!fixture && !result && current?.offer?.active && !reviewed &&
        <p role='status' className='text-sm'>{consent.noticeUnavailable[lang]}</p>}
      {!fixture && !result && offerFailed && (
        <div>
          <p role='alert' className='text-sm text-signal-alarm'>{consent.failed[lang]}</p>
          <button type='button' className='min-h-11 underline underline-offset-2' onClick={() => {
            setOfferRead(null);
            setOfferRetry(retry => retry + 1);
          }}>{consent.tryAgain[lang]}</button>
        </div>
      )}
    </section>
  );
}
