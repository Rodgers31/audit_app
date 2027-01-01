import type { SocialApiError } from '@/lib/api/social';

/** One plain sentence for each way a change can be refused. Anything else says that we don't know. */
const SAID: Record<string, string> = {
  VERSION_CONFLICT: 'Someone changed this post after you opened it. Load it again first.',
  NETWORK_ERROR: 'We can’t reach the server, so we don’t know if that worked. Try again: it won’t be done twice.',
  INVALID_RESPONSE: 'The server’s answer didn’t make sense, so we don’t know if that worked. Load the post again.',
  ACCESS_DENIED: 'You were signed out, or this account isn’t an admin.',
  NOT_FOUND: 'This post isn’t there any more.',
  ACCOUNT_UNAVAILABLE: 'One of the accounts isn’t connected, so nothing was approved.',
  PUBLISHING_PAUSED: 'Posting is off. Your post is saved.',
  INVALID_SCHEDULE_TIME: 'Pick a time that hasn’t passed.',
};
export const plainError = (error: SocialApiError): string => SAID[error.code] ?? 'It failed, and we don’t know why. Nothing was sent.';
