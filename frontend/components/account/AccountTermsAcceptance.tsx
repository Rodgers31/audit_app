'use client';

import { accountTermsNotice, useSignupOffer, type SignupNotice } from '@/lib/auth/signupConsent';
import { useLang } from '@/lib/i18n/LangProvider';
import { consent } from '@/lib/i18n/messages/consent';
import { useEffect, useRef, useState, type FormEvent } from 'react';

const accept = {
  en: 'Record my agreement',
  sw: 'Hifadhi makubaliano yangu',
  plain: 'Save my agreement',
};

const saved = {
  en: 'Agreement recorded.',
  sw: 'Makubaliano yamehifadhiwa.',
  plain: 'Your agreement is saved.',
};

export default function AccountTermsAcceptance({ accountId }: { accountId: string }) {
  const { lang } = useLang();
  const { offer } = useSignupOffer(lang, true, 'account');
  const notice = typeof offer !== 'string' && offer.active ? offer.notice : null;
  return notice && <AgreementForm key={notice.sha256} accountId={accountId} notice={notice} />;
}

function AgreementForm({ accountId, notice }: { accountId: string; notice: SignupNotice }) {
  const lang = notice.language;
  const [recordedVersion, setRecordedVersion] = useState<string | null | undefined>(undefined);
  const [agreed, setAgreed] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void accountTermsNotice(accountId, controller.signal).then(version => {
      if (!controller.signal.aborted) setRecordedVersion(version);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => {
      controller.abort();
      request.current?.abort();
    };
  }, [accountId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!agreed || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setFailed(false);
    setSubmitted(true);
    try {
      const version = await accountTermsNotice(accountId, controller.signal, notice);
      if (!controller.signal.aborted) setRecordedVersion(version);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setSubmitted(false);
    }
  }

  if (recordedVersion === notice.version && !agreed) return null;
  return (
    <section className='space-y-3 py-4' aria-labelledby='account-terms'>
      <h2 id='account-terms' className='font-display text-audit-heading font-semibold'>{notice.terms_label}</h2>
      {recordedVersion === notice.version ? <p role='status'>{saved[lang]}</p> : (
        <form className='space-y-3' onSubmit={submit}>
          <p id='account-terms-wording'>{notice.wording}{' '}
            <a href={notice.terms_path} target='_blank' rel='noreferrer' className='underline'>{notice.terms_label}</a>
            {' '}{consent.and[lang]}{' '}
            <a href={notice.privacy_path} target='_blank' rel='noreferrer' className='underline'>{notice.privacy_label}</a>.
          </p>
          <label className='flex min-h-11 items-center gap-2'>
            <input type='checkbox' required checked={agreed} aria-describedby='account-terms-wording'
              onChange={event => setAgreed(event.target.checked)} />
            {accept[lang]}
          </label>
          {failed && <p role='alert' className='text-signal-alarm'>{consent.failed[lang]}</p>}
          <button type='submit' className='audit-control'
            disabled={!agreed || submitted || (recordedVersion === undefined && !failed)}>
            {(submitted ? consent.sending : accept)[lang]}
          </button>
        </form>
      )}
    </section>
  );
}
