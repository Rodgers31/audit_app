import { decodeDocument, type SocialDraftInput } from '@/lib/api/social';

/**
 * The words of a post that could not be saved because the sign-in ran out. They
 * stay in this tab, for this admin only, until the same post is opened again.
 */
const name = (actor: string, post: string | undefined) => `auditgava.post-words.v1:${actor}:${post ?? 'new'}`;

export function keepWords(actor: string | undefined, post: string | undefined, words: SocialDraftInput): boolean {
  if (!actor) return false;
  try { sessionStorage.setItem(name(actor, post), JSON.stringify(words)); return true; } catch { return false; }
}
/** Gives them back once. Anything that isn't a whole post is thrown away. */
export function keptWords(actor: string | undefined, post: string | undefined): SocialDraftInput | undefined {
  if (!actor || typeof window === 'undefined') return undefined;
  try {
    const raw = sessionStorage.getItem(name(actor, post));
    if (raw === null) return undefined;
    sessionStorage.removeItem(name(actor, post));
    const words = JSON.parse(raw) as SocialDraftInput;
    if (typeof words.title !== 'string' || typeof words.content_type !== 'string' || !Array.isArray(words.references) || words.references.some(reference => typeof reference?.url !== 'string')) return undefined;
    return { title: words.title, content_type: words.content_type, document: decodeDocument(words.document), references: words.references };
  } catch { return undefined; }
}
