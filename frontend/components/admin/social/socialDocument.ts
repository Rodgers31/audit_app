import { DocumentTarget, SocialAccount, SocialContent, SocialDocument, SocialDraftInput, SocialPlatform } from '@/lib/api/social';

export const platformLabels: Record<SocialPlatform, string> = { facebook: 'Facebook', instagram: 'Instagram', threads: 'Threads', x: 'X', tiktok: 'TikTok' };
const hashtagShape = new RegExp('^#?[\\p{L}\\p{N}_]+$', 'u');
const hashtagLetter = new RegExp('\\p{L}', 'u');
export const emptyDocument = (): SocialDocument => ({ schema_version: 1, master: { text: '', link: 'https://www.auditgava.com', hashtags: [], media: [] }, targets: [] });
/** Response correlation preserves exactly what the admin submitted, including empty overrides. */
export function draftFingerprint(draft: SocialDraftInput): string {
  const normalizedMedia = (value: SocialContent['media']) => value.map(a => ({ ...a, alt_text: a.alt_text ?? null }));
  const normalized = {
    title: draft.title, content_type: draft.content_type,
    document: { ...draft.document, master: { ...draft.document.master, media: normalizedMedia(draft.document.master.media) }, targets: draft.document.targets.map(t => ({ ...t, overrides: { ...t.overrides, ...(t.overrides.media ? { media: { mode: 'replace', value: normalizedMedia(t.overrides.media.value) } } : {}) } })) },
    references: draft.references.map(r => ({ ...r, label: r.label ?? null })),
  };
  const sorted = (value: unknown): unknown => Array.isArray(value) ? value.map(sorted) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, sorted(item)])) : value;
  return JSON.stringify(sorted(normalized));
}
export function resolveContent(master: SocialContent, target?: DocumentTarget): SocialContent {
  return {
    text: target?.overrides.text?.value ?? master.text,
    link: target?.overrides.link ? target.overrides.link.value : master.link,
    hashtags: target?.overrides.hashtags?.value ?? master.hashtags,
    media: target?.overrides.media?.value ?? master.media,
  };
}
export function supportedFormats(account: SocialAccount | undefined): string[] {
  const value = account?.capabilities.supported_formats;
  return Array.isArray(value) ? value : [];
}

export function auditgavaUrl(value: string | null | undefined): string | null {
  if (typeof value !== 'string' || !/^https:\/\/(?:www\.)?auditgava\.com(?::443)?(?:[/?#]|$)/i.test(value) || /[\s\\]/.test(value)) return null;
  return httpsUrl(value) ?? null;
}

export function postDestinationIssue(content: SocialContent): string | null {
  const starts = Array.from(content.text.matchAll(/https?:\/\/|www\./gi)).filter(match => !(match[0].toLowerCase() === 'www.' && content.text.slice(Math.max(0, match.index!-3), match.index) === '://')).map(match => match.index!);
  const urls: string[] = [], masked = content.text.split('');
  starts.forEach((start, index) => {
    const token = content.text.slice(start, starts[index+1] ?? content.text.length).split(/[\s<>\x00-\x20]/, 1)[0];
    urls.push(token); masked.splice(start, token.length, ...Array.from(' '.repeat(token.length)));
  });
  urls.push(...(masked.join('').match(/(?<![\w@])(?:[a-z0-9][a-z0-9-]{0,62}\.){1,10}[a-z]{2,63}(?::[0-9]+)?(?:[/?:#][^\s<>]*)?/gi) ?? []));
  const safe = urls.map(url => url.replace(/[.,;!?)]+$/, '')).map(url => url.includes('://') ? url : 'https://'+url);
  if (content.link !== null && !auditgavaUrl(content.link) || safe.some(url => !auditgavaUrl(url))) return 'The link must go to a page on auditgava.com. The report itself goes under “More”.';
  if (content.link === null && !safe.length) return 'The post needs a link to a page on auditgava.com.';
  return null;
}

/** Presence checks only. Source authority and publication eligibility are validated separately. */
export function copyPreparationIssues(draft: SocialDraftInput, accounts: SocialAccount[]): string[] {
  const issues: string[] = [];
  if (!draft.references.some(reference => httpsUrl(reference.url))) issues.push('Name the report it is from.');
  if (!draft.document.targets.length) issues.push('Pick where it goes.');
  for (const target of draft.document.targets) {
    const account = accounts.find(value => value.id === target.account_id);
    if (!account) { issues.push('An account it goes to is gone.'); continue; }
    const siblings = draft.document.targets.map(value => accounts.find(item => item.id === value.account_id)).filter(value => value?.platform === account.platform);
    const repeatedName = siblings.some(value => value?.id !== account.id && value?.display_name === account.display_name);
    const label = platformLabels[account.platform] + (siblings.length > 1 ? ` · ${account.display_name}${repeatedName ? ` (${account.id})` : ''}` : '');
    const content = resolveContent(draft.document.master, target);
    if (!content.text.trim()) issues.push(`${label}: write the words.`);
    if (postDestinationIssue(content)) issues.push(`${label}: add a link to a page on auditgava.com.`);
    if (!content.hashtags.some(tag => hashtagShape.test(tag) && hashtagLetter.test(tag))) issues.push(`${label}: add a hashtag.`);
  }
  return Array.from(new Set(issues));
}
export function targetHints(master: SocialContent, target: DocumentTarget, account?: SocialAccount): string[] {
  if (!account) return ['We can’t find this account any more. Untick it to leave it out.'];
  const hints: string[] = [];
  if (!account.publishing_enabled) hints.push('Posting to this account is off.');
  const formats = supportedFormats(account);
  if (!formats.length) hints.push('We don’t know yet what this account can take. The check will say.');
  else if (!formats.includes(target.format)) hints.push('This account can’t take that.');
  const content = resolveContent(master, target);
  if (target.format !== 'text' && !content.media.length) hints.push('This needs a picture or a video first.');
  if (target.format === 'text' && content.media.length) hints.push('There is a picture, but it goes out as words only. Change that above.');
  if (!account.capabilities.eligible) hints.push('We haven’t checked yet that this account can post.');
  if (!account.capabilities.adapter_available) hints.push('We can’t send to this platform yet.');
  if (account.capabilities.price_class === 'paid') hints.push('Posting here costs money.');
  const limit = account.capabilities.limits.max_text_length;
  if (typeof limit === 'number' && Number.isFinite(limit) && limit >= 0 && Array.from(content.text).length > limit) hints.push(`That is more than the ${limit} letters this account takes.`);
  return hints;
}
export function httpsUrl(value: string | null | undefined): string | undefined {
  if (!value || /[\s\u0085\u001c-\u001f]/.test(value) || !/^https:\/\/[^/?#\\]+(?:[/?#]|$)/i.test(value)) return undefined;
  try { const url = new URL(value); return url.protocol === 'https:' && url.hostname && !url.username && !url.password ? url.href : undefined; } catch { return undefined; }
}

export interface CivilCandidate { utc: string; offset: string }
/** Resolve the selected future civil time in its IANA zone, including DST gaps/folds. */
export function resolveCivilTime(localTime: string, timezone: string): { candidates: CivilCandidate[]; error?: string } {
  if (!localTime) return { candidates: [] };
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(localTime);
  if (!match) return { candidates: [], error: 'Pick a real day and time.' };
  const [, year, month, day, hour, minute, seconds = '00'] = match;
  const civil = `${year}-${month}-${day}T${hour}:${minute}:${seconds}`;
  const base = Date.parse(`${civil}Z`);
  if (!Number.isFinite(base) || new Date(base).toISOString().slice(0, 19) !== civil) return { candidates: [], error: 'Pick a real day and time.' };
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    const candidates: CivilCandidate[] = [];
    for (let offset = -14 * 60; offset <= 14 * 60; offset += 15) {
      const instant = base - offset * 60_000;
      const parts = Object.fromEntries(formatter.formatToParts(instant).map(p => [p.type, p.value]));
      if (`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}` === civil) {
        const sign = offset < 0 ? '-' : '+';
        candidates.push({ utc: new Date(instant).toISOString(), offset: `${sign}${String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0')}:${String(Math.abs(offset) % 60).padStart(2, '0')}` });
      }
    }
    return candidates.length ? { candidates } : { candidates, error: 'The clocks change, so that hour doesn’t exist there. Pick another.' };
  } catch { return { candidates: [], error: 'We don’t know that time zone. Kenya’s is Africa/Nairobi.' }; }
}
