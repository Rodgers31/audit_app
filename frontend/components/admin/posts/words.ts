import type { SocialApiError } from '@/lib/api/social';

/** One plain sentence for each way a change can be refused. */
const SAID: Record<string, string> = {
  VERSION_CONFLICT: 'Someone changed this after you opened it.',
  NETWORK_ERROR: 'We can’t reach the server, so we don’t know if that worked. Try again: it won’t be done twice.',
  INVALID_RESPONSE: 'The server’s answer didn’t make sense, so we don’t know if that worked. What you wrote is still here. Load the post again.',
  ACCESS_DENIED: 'You were signed out, or this account isn’t an admin.',
  NOT_FOUND: 'This post isn’t there any more.',
  TARGET_VALIDATION_FAILED: 'Something has to be fixed before this can go out. Nothing was sent.',
  ACCOUNT_UNAVAILABLE: 'One of the accounts isn’t connected. Nothing was sent.',
  PUBLISHING_PAUSED: 'Posting is off. Your post is saved.',
  INVALID_SCHEDULE_TIME: 'Pick a time that hasn’t passed.',
  INVALID_REQUEST: 'Something in the post isn’t filled in the way it should be.',
  INVALID_STATE: 'This post is in another state now, so that can’t be done. Load it again.',
  CONTENT_LOCKED: 'This post has started to go out, so it can’t be changed. Copy it to a new post instead.',
  REVIEW_ATTESTATION_REQUIRED: 'Tick “The figure matches the report” first, and name the report it is from.',
  WARNINGS_NOT_ACKNOWLEDGED: 'Read and tick each warning first.',
  RECONCILIATION_REQUIRED: 'This may already have gone out, so it can’t be sent again until we know.',
  RETRY_NOT_SAFE: 'This one can’t be tried again safely.',
  SOURCE_REVIEW_REQUIRED: 'The report behind this post needs another look before it can go out.',
  AUTHORIZATION_EXPIRED: 'This approval is too old to use. Approve the post again.',
  POST_ARCHIVED: 'This post was put away. Copy it to a new post to use it again.',
  SOCIAL_SCHEMA_UNAVAILABLE: 'Posts can’t be read or changed right now. Nothing was sent.',
  MEDIA_DISABLED: 'Pictures can’t be added yet.',
  MEDIA_UPLOAD_UNCONFIRMED: 'We don’t know if the picture was saved. Try again: it won’t be saved twice.',
  INVALID_MEDIA_RESPONSE: 'We don’t know if the picture was saved. Try again: it won’t be saved twice.',
  MEDIA_INSPECTION_BUSY: 'The picture is still being checked. Try again in a moment.',
  MEDIA_GRANT_FENCED: 'The picture is still being saved. Try again in a moment.',
  MEDIA_LEASE_LOST: 'The picture is still being saved. Try again in a moment.',
  MEDIA_STORAGE_UNAVAILABLE: 'The picture store didn’t answer. Try again, or leave the picture out.',
  MEDIA_UNAVAILABLE: 'The picture store didn’t answer. Try again, or leave the picture out.',
  MEDIA_INSPECTOR_UNAVAILABLE: 'Pictures can’t be saved yet. The server can’t check them.',
  MEDIA_QUOTA_EXCEEDED: 'The picture store is full, so no picture can be added.',
  MEDIA_TOO_LARGE: 'That file is too big.',
  UPLOAD_EXPIRED: 'Saving the picture took too long. Load the page and try again.',
  UPLOAD_GRANT_EXPIRED: 'Saving the picture took too long. Load the page and try again.',
  UPLOAD_NOT_PENDING: 'Saving the picture stopped halfway. Load the page and try again.',
  UPLOAD_RECOVERY_UNAVAILABLE: 'This browser can’t remember what was sent, so we stopped. Keep this tab open and try again.',
  COMMAND_RECOVERY_UNAVAILABLE: 'This browser can’t remember what was sent, so we stopped. Keep this tab open and try again.',
  SOCIAL_UNAVAILABLE: 'The server didn’t answer. What you wrote is still here.',
};
/** The server's own sentence is used for the rare codes that aren't here: it writes those for people, and never passes on a raw error. */
export const plainError = (error: SocialApiError): string => SAID[error.code] ?? (error.message || 'It failed, and we don’t know why. What you wrote is still here.');

/** What each kind of post is called. A kind that isn't here shows as it was typed. */
export const KINDS: Record<string, string> = { announcement: 'General post', debt_update: 'Financial update', budget_update: 'Budget update', new_report: 'New report', dataset_availability: 'Report availability', audit_finding: 'Audit finding', correction: 'Correction' };
export const kindFrom = (typed: string): string => Object.keys(KINDS).find(kind => KINDS[kind] === typed) ?? typed;
