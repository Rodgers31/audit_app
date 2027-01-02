import type { SocialPost } from '@/lib/api/social';

/** What the owner just did to a post on another page, and how to take it back. */
export interface Done { post: SocialPost; said: string; undo: 'approve' | 'drop' | null }

let done: Done | null = null;
/** Carries one message to the Posts page. It is read once, so it never shows again on a later visit. */
export const justDone = {
  keep(next: Done) { done = next; },
  take(): Done | null { const last = done; done = null; return last; },
};
