import type { Lang } from '@/lib/i18n/messages';
import { validateHttpBaseUrl } from '@/lib/config/public-config.cjs';

export type NewsletterNotice = {
  version: string;
  language: Lang;
  wording: string;
  privacy_version: string;
  privacy_label: string;
  privacy_path: string;
  sha256: string;
};

export type NewsletterOffer =
  | { active: false }
  | { active: true; notice: NewsletterNotice | null };

export function publicNewsletterApi(): string {
  const base = validateHttpBaseUrl(
    process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000', 'NEXT_PUBLIC_API_URL',
  );
  return `${base}/api/${process.env.NEXT_PUBLIC_API_VERSION || 'v1'}/newsletter`;
}

const privateRequest = {
  credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store',
} as const;

export async function loadNewsletterOffer(lang: Lang, signal: AbortSignal): Promise<NewsletterOffer> {
  const response = await fetch(`${publicNewsletterApi()}/consent-notice?language=${lang}`, {
    ...privateRequest, signal,
  });
  // Support a new frontend deployed before the code-first backend.
  if (response.status === 404) return { active: false };
  if (!response.ok) throw new Error('Newsletter notice unavailable');
  const offer = await response.json();
  if (offer?.active === false && offer.notice === null) return { active: false };
  if (offer?.active === true) {
    const notice = offer.notice;
    if (notice === null) return { active: true, notice };
    if (notice?.language === lang && typeof notice.version === 'string' &&
      /^[A-Za-z0-9._-]{1,80}$/.test(notice.version) &&
      typeof notice.wording === 'string' && notice.wording.length > 0 &&
      typeof notice.privacy_version === 'string' && /^[A-Za-z0-9._-]{1,80}$/.test(notice.privacy_version) &&
      typeof notice.privacy_label === 'string' && notice.privacy_label.length > 0 &&
      typeof notice.privacy_path === 'string' && /^\/privacy\/[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(notice.privacy_path) &&
      typeof notice.sha256 === 'string' && /^[a-f0-9]{64}$/.test(notice.sha256)) {
      return { active: true, notice };
    }
  }
  throw new Error('Invalid newsletter notice');
}

export class NewsletterNoticeChangedError extends Error {}

export async function requestNewsletterConfirmation(
  email: string, notice: NewsletterNotice,
): Promise<'confirmation_requested'> {
  const response = await fetch(`${publicNewsletterApi()}/subscribe`, {
    ...privateRequest, method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email, notice_version: notice.version, notice_language: notice.language, notice_sha256: notice.sha256,
    }),
  });
  if (response.status === 409) throw new NewsletterNoticeChangedError('Newsletter notice has changed');
  if (!response.ok || (await response.json())?.status !== 'pending') {
    throw new Error('Newsletter confirmation unavailable');
  }
  return 'confirmation_requested';
}

// Identifies only the local draft wording. Neither version identifies approved policy.
export const signupWording = 'signup-draft-2026-11-22';
export const newsletterWording = 'newsletter-draft-2026-11-22';

// A normal production or preview build cannot enable the test transport.
export function consentFixtureOrigin(pageOrigin: string): string | null {
  const fixture = process.env.NEXT_PUBLIC_CONSENT_FIXTURE_ORIGIN;
  if (process.env.NODE_ENV !== 'development' || !fixture) return null;
  try {
    const page = new URL(pageOrigin);
    const target = new URL(fixture);
    return page.protocol === 'http:' && page.hostname === '127.0.0.1' &&
      target.protocol === 'http:' && target.hostname === page.hostname &&
      target.origin === fixture && target.origin !== page.origin ? fixture : null;
  } catch {
    return null;
  }
}

export function browserConsentFixture(): string | null {
  return typeof window === 'undefined' ? null : consentFixtureOrigin(window.location.origin);
}

export function submitConsentDraft(kind: 'newsletter', email: string, lang: Lang): Promise<'pending' | 'already_subscribed'>;
export function submitConsentDraft(kind: 'signup', email: string, lang: Lang, agreed: boolean): Promise<'draft_received'>;
export async function submitConsentDraft(kind: 'newsletter' | 'signup', email: string, lang: Lang, agreed?: boolean) {
  const fixture = browserConsentFixture();
  if (!fixture || !/^[^\s@]+@example\.test$/i.test(email)) throw new Error('Invalid draft input');
  if (kind === 'signup' && agreed !== true) throw new Error('Agreement required');
  const wording = kind === 'signup' ? signupWording : newsletterWording;
  const response = await fetch(`${fixture}/consent-draft/${kind}`, {
    method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, wording, lang, ...(kind === 'signup' ? { agreed } : {}) }),
  });
  if (!response.ok) throw new Error('Draft unavailable');
  const receipt = await response.json();
  if (receipt.wording === wording && receipt.lang === lang) {
    if (kind === 'signup' && receipt.status === 'draft_received') return 'draft_received';
    if (kind === 'newsletter' && (receipt.status === 'pending' || receipt.status === 'already_subscribed')) return receipt.status;
  }
  throw new Error('Invalid draft response');
}
