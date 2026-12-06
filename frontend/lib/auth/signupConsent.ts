import { getApiBase } from '@/lib/api/base';
import type { Lang } from '@/lib/i18n/messages';
import { createClient } from '@/lib/supabase/client';
import { useEffect, useState } from 'react';

export type SignupNotice = {
  version: string;
  language: Lang;
  wording: string;
  terms_version: string;
  terms_label: string;
  terms_path: string;
  privacy_version: string;
  privacy_label: string;
  privacy_path: string;
  sha256: string;
};

type SignupOffer =
  | { active: false }
  | { active: true; notice: SignupNotice | null };

type OfferState = SignupOffer | 'loading' | 'failed';
type OfferPurpose = 'signup' | 'account';

const version = /^[A-Za-z0-9._-]{1,80}$/;
const digest = /^[a-f0-9]{64}$/;
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const request = {
  cache: 'no-store', redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer',
} as const;

function endpoint(path: string) {
  return `${getApiBase()}/api/${process.env.NEXT_PUBLIC_API_VERSION || 'v1'}/${path}`;
}

function isSignupNotice(notice: Record<string, unknown>, lang: Lang): notice is SignupNotice {
  return notice?.language === lang &&
    text(notice.version) && version.test(notice.version) &&
    text(notice.wording) &&
    text(notice.terms_version) && version.test(notice.terms_version) &&
    text(notice.terms_label) &&
    text(notice.terms_path) && /^\/terms\/[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(notice.terms_path) &&
    text(notice.privacy_version) && version.test(notice.privacy_version) &&
    text(notice.privacy_label) &&
    text(notice.privacy_path) && /^\/privacy\/[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(notice.privacy_path) &&
    text(notice.sha256) && digest.test(notice.sha256);
}

async function loadSignupOffer(lang: Lang, purpose: OfferPurpose, signal: AbortSignal): Promise<SignupOffer> {
  const response = await fetch(endpoint(`signup/consent-notice?language=${lang}&purpose=${purpose}`), { ...request, signal });
  if (response.status === 404) return { active: false };
  if (!response.ok) throw new Error('Registration notice unavailable');
  const offer = await response.json();
  if (offer?.active === false && offer.notice === null) return { active: false };
  if (offer?.active === true && (offer.notice === null || isSignupNotice(offer.notice, lang))) {
    return { active: true, notice: offer.notice };
  }
  throw new Error('Invalid registration notice');
}

export function useSignupOffer(lang: Lang, enabled: boolean, purpose: OfferPurpose = 'signup') {
  const [result, setResult] = useState<{ lang: Lang; purpose: OfferPurpose; attempt: number; offer: OfferState }>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void loadSignupOffer(lang, purpose, controller.signal).then(offer => {
      if (!controller.signal.aborted) setResult({ lang, purpose, attempt, offer });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ lang, purpose, attempt, offer: 'failed' });
    });
    return () => controller.abort();
  }, [attempt, enabled, lang, purpose]);
  const offer = result?.lang === lang && result.purpose === purpose && result.attempt === attempt ? result.offer : 'loading';
  return { offer, retry: () => retry(previous => previous + 1) };
}

function agreement(notice: SignupNotice, accepted: boolean) {
  return {
    accepted, notice_version: notice.version, notice_language: notice.language, notice_sha256: notice.sha256,
  };
}

export class SignupNoticeChangedError extends Error {}

export async function createSignupIntent(email: string, notice: SignupNotice, accepted: boolean) {
  const response = await fetch(endpoint('signup/consent-intent'), {
    ...request, method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, ...agreement(notice, accepted) }),
  });
  if (response.status === 409) throw new SignupNoticeChangedError('Registration notice has changed');
  if (response.status === 429) throw new Error('rate limit');
  if (!response.ok) throw new Error('Registration agreement unavailable');
  const result = await response.json();
  if (typeof result?.token !== 'string' || !digest.test(result.token)) {
    throw new Error('Invalid registration agreement');
  }
  return result.token;
}

export async function accountTermsNotice(
  accountId: string, signal: AbortSignal, notice?: SignupNotice,
): Promise<string | null> {
  const { data: { session }, error } = await createClient().auth.getSession();
  if (error || !session?.access_token || session.user.id !== accountId) {
    throw new Error('Account session unavailable');
  }
  signal.throwIfAborted();
  const headers = { Authorization: `Bearer ${session.access_token}` };
  const response = await fetch(endpoint('user/terms-acceptance'), {
    ...request, signal, headers,
    ...(notice && {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(agreement(notice, true)),
    }),
  });
  if (!response.ok) throw new Error('Account agreement unavailable');
  const result = await response.json();
  if (result === null && !notice) return null;
  if (!text(result?.notice?.version) || !version.test(result.notice.version) ||
      (notice && result.notice.version !== notice.version)) {
    throw new Error('Invalid account agreement');
  }
  return result.notice.version;
}
