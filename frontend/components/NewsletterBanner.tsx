'use client';

import { subscribeNewsletter } from '@/lib/api/auth';
import { useLang } from '@/lib/i18n/LangProvider';
import type { TranslationKey } from '@/lib/i18n/messages';
import { CheckCircle2, Info } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';

type Status =
  | 'idle'
  | 'submitting'
  | 'subscribed'
  | 'resubscribed'
  | 'already_subscribed'
  | 'error';

const STATUS_MESSAGES: Record<
  string,
  { icon: typeof CheckCircle2; textKey: TranslationKey; color: string }
> = {
  subscribed: {
    icon: CheckCircle2,
    textKey: 'home.newsletter.subscribed',
    color: 'text-green-300',
  },
  resubscribed: {
    icon: CheckCircle2,
    textKey: 'home.newsletter.resubscribed',
    color: 'text-green-300',
  },
  already_subscribed: {
    icon: Info,
    textKey: 'home.newsletter.already',
    color: 'text-amber-300',
  },
};

/**
 * Newsletter email capture banner.
 * No auth required — anyone can subscribe.
 * Drop into any page (dashboard footer, learn page, etc.)
 */
export default function NewsletterBanner() {
  const { t } = useLang();
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!email) return;
      setStatus('submitting');
      setErrorMsg('');
      try {
        const result = await subscribeNewsletter(email);
        setStatus(result.status);
        if (result.status === 'subscribed') setEmail('');
      } catch (err: any) {
        setStatus('error');
        setErrorMsg(err?.message || t('home.newsletter.generic_error'));
      }
    },
    [email, t]
  );

  const statusInfo = STATUS_MESSAGES[status];
  const result = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (statusInfo) result.current?.focus();
  }, [statusInfo]);

  return (
    <section aria-labelledby='newsletter-title' className='mx-auto w-full max-w-xl px-4 py-4 sm:px-6'>
      <div className='rounded border border-neutral-border bg-gov-dark p-4 text-gov-cream sm:p-5'>
        <h2 id='newsletter-title' className='font-display text-audit-heading font-semibold'>
          {t('home.newsletter.title')}
        </h2>
        <p className='mt-1 text-sm'>{t('home.newsletter.body')}</p>

        {statusInfo ? (
          <p ref={result} role='status' tabIndex={-1} className={`mt-3 flex items-center gap-2 text-sm font-semibold ${statusInfo.color}`}>
            <statusInfo.icon className='size-4 shrink-0' aria-hidden='true' />
            {t(statusInfo.textKey)}
          </p>
        ) : (
          <form onSubmit={handleSubmit} aria-busy={status === 'submitting'}
            className='mt-3 flex min-w-0 flex-wrap items-start gap-2'>
            <input
              type='email'
              aria-label={t('home.newsletter.email_placeholder')}
              autoComplete='email'
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t('home.newsletter.placeholder')}
              className='min-h-11 min-w-0 flex-[1_1_8rem] rounded border border-gov-cream/60 bg-gov-dark px-3 text-base text-gov-cream placeholder:text-gov-cream/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white'
            />
            <button type='submit' disabled={status === 'submitting'}
              className='min-h-11 rounded bg-gov-cream px-3 text-sm font-semibold text-gov-dark hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-70'>
              {t(status === 'submitting' ? 'home.newsletter.submitting' : 'home.newsletter.subscribe')}
            </button>
          </form>
        )}

        {status === 'error' && errorMsg && (
          <p role='alert' className='mt-2 text-sm text-red-200'>{errorMsg}</p>
        )}
        <Link href='/privacy' className='inline-flex min-h-11 items-center text-sm underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white'>
          {t('home.newsletter.privacy')}
        </Link>
      </div>
    </section>
  );
}
