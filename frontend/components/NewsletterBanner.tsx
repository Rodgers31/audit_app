'use client';

import { subscribeNewsletter } from '@/lib/api/auth';
import {
  browserConsentFixture, loadNewsletterOffer, NewsletterNoticeChangedError, requestNewsletterConfirmation, submitConsentDraft,
  type NewsletterOffer,
} from '@/lib/auth/consent';
import { useLang } from '@/lib/i18n/LangProvider';
import type { Lang, TranslationKey } from '@/lib/i18n/messages';
import { consent } from '@/lib/i18n/messages/consent';
import { CheckCircle2, Info } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';

const subscribe = () => () => {};
type Result = Awaited<ReturnType<typeof subscribeNewsletter>>['status'] | 'pending' | 'confirmation_requested';
type OfferRead = { lang: Lang; offer: NewsletterOffer | null };

const legacyResults: Partial<Record<Result, {
  icon: typeof CheckCircle2; textKey: TranslationKey; color: string;
}>> = {
  subscribed: { icon: CheckCircle2, textKey: 'home.newsletter.subscribed', color: 'text-green-300' },
  resubscribed: { icon: CheckCircle2, textKey: 'home.newsletter.resubscribed', color: 'text-green-300' },
  already_subscribed: { icon: Info, textKey: 'home.newsletter.already', color: 'text-amber-300' },
};
const linkClass = 'inline-flex min-h-11 items-center text-sm underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

export default function NewsletterBanner() {
  const { lang, t } = useLang();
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
  const [error, setError] = useState<'failed' | 'signedLink' | 'newsletterNoticeChanged' | null>(null);
  const current = offerRead?.lang === lang ? offerRead : null;
  const reviewed = current?.offer?.active ? current.offer.notice : null;
  const canSubmit = fixture || current?.offer?.active === false || reviewed;
  const offerFailed = current && !current.offer;
  const consentMode = !!fixture || current?.offer?.active === true;
  const legacyResult = result && !fixture ? legacyResults[result] : undefined;
  const resultText = legacyResult ? t(legacyResult.textKey) : result && consent[result][lang];
  const notice = reviewed?.wording ?? (fixture ? consent.fixtureNotice[lang] : null);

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
      if (!fixture && (reason instanceof NewsletterNoticeChangedError || response?.status === 409)) {
        setOfferRead(null);
        setOfferRetry(retry => retry + 1);
        setError('newsletterNoticeChanged');
        return;
      }
      setError(!fixture && response?.status === 403 ? 'signedLink' : 'failed');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={id} className='mx-auto w-full max-w-xl px-4 py-4 sm:px-6'>
      <div className='rounded border border-neutral-border bg-gov-dark p-4 text-gov-cream sm:p-5'>
        <h2 id={id} className='font-display text-audit-heading font-semibold'>
          {consentMode ? consent.digest[lang] : t('home.newsletter.title')}
        </h2>
        <p className='mt-1 text-sm'>{consentMode ? consent.cadence[lang] : t('home.newsletter.body')}</p>
        {!result && (
          <form onSubmit={submit} aria-busy={busy} className='mt-3 flex min-w-0 flex-wrap items-start gap-2'>
            <input type='email' autoComplete='email' required value={email}
              readOnly={busy} pattern={fixture ? '[^@ ]+@example\\.test' : undefined}
              aria-label={consentMode ? consent.email[lang] : t('home.newsletter.email_placeholder')}
              aria-describedby={notice ? id + '-notice' : undefined}
              placeholder={t('home.newsletter.placeholder')} onChange={e => setEmail(e.target.value)}
              className='min-h-11 min-w-0 flex-[1_1_8rem] rounded border border-gov-cream/60 bg-gov-dark px-3 text-base text-gov-cream placeholder:text-gov-cream/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white' />
            <button type='submit' disabled={busy || !canSubmit}
              className='min-h-11 rounded bg-gov-cream px-3 text-sm font-semibold text-gov-dark hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-70'>
              {consentMode ? (busy ? consent.sending[lang] : consent.subscribe[lang]) :
                t(busy ? 'home.newsletter.submitting' : 'home.newsletter.subscribe')}
            </button>
          </form>
        )}
        <p ref={message} tabIndex={-1} role='status'
          className={result ? `mt-3 flex items-center gap-2 text-sm font-semibold ${legacyResult?.color ?? 'text-green-300'}` : 'sr-only'}>
          {legacyResult && <legacyResult.icon className='size-4 shrink-0' aria-hidden='true' />}
          {resultText}
        </p>
        {error && <p role='alert' className='mt-2 text-sm text-red-200'>{consent[error][lang]}</p>}
        {!fixture && !result && current?.offer?.active && !reviewed &&
          <p role='status' className='mt-2 text-sm'>{consent.noticeUnavailable[lang]}</p>}
        {!fixture && !result && offerFailed && (
          <div className='mt-2'>
            <p role='alert' className='text-sm text-red-200'>{consent.failed[lang]}</p>
            <button type='button' className={linkClass} onClick={() => {
              setOfferRead(null);
              setOfferRetry(retry => retry + 1);
            }}>{consent.tryAgain[lang]}</button>
          </div>
        )}
        {notice && <p id={id + '-notice'} className='mt-1 text-sm'>{notice}</p>}
        <Link href={reviewed?.privacy_path ?? '/privacy'} className={linkClass}>
          {reviewed?.privacy_label ?? t('home.newsletter.privacy')}
        </Link>
      </div>
    </section>
  );
}
