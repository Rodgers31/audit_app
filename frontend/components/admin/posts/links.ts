import { auditgavaUrl } from '@/components/admin/social/socialDocument';
import { COUNTY_LINKS } from '@/lib/counties/lookup';
import { DEBT_PAGE } from '@/lib/i18n/messages/debtPage';

export const SITE = 'https://www.auditgava.com';

/** An address on the site without the parts that are always the same: "auditgava.com/debt". */
export const shortLink = (link: string | null) => (link ?? '').replace(/^https:\/\/(?:www\.)?(?=auditgava\.com(?:\/|$))/i, '').replace(/^(auditgava\.com)\/$/i, '$1');
/** And back. What doesn't look like our own address is kept as it was typed, so the check can refuse it. */
export function fullLink(typed: string): string | null {
  const given = typed.trim();
  if (!given) return null;
  return /^(?:www\.)?auditgava\.com(?:[/?#]|$)/i.test(given) ? `https://www.${given.replace(/^www\./i, '')}` : given;
}

const COUNTY = /^\/counties\/([a-z-]+)-county\/?$/;
/** The title Facebook shows under a post, for the pages a figure can lead to. Nothing for a page whose title we don't know. */
export function pageTitle(link: string | null): string | null {
  const safe = auditgavaUrl(link);
  if (!safe) return null;
  const path = new URL(safe).pathname, slug = COUNTY.exec(path)?.[1];
  const county = slug && COUNTY_LINKS.find(({ name }) => name.toLowerCase().replace(/['’]/g, '').replace(/[\s/]+/g, '-') === slug);
  if (county) return `${county.name} County: its money, bills and audits`;
  if (path === '/debt') return DEBT_PAGE.title.en;
  if (path === '/audits') return 'What did the Auditor-General find?';
  return null;
}
