import type { Lang } from '@/lib/i18n/messages';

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
