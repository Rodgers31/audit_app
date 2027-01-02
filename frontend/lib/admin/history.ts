import { useInfiniteQuery } from '@tanstack/react-query';
import api from '@/lib/api/axios';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { count, object, text, timestamp } from './audit';
import { sourceLabel } from './sourceLabels';
import { clock } from './nights';

export const GROUPS = ['everything', 'posts', 'data', 'people', 'settings'] as const;
export type Group = (typeof GROUPS)[number];
const WHO = ['you', 'admin', 'nightly', 'site'] as const;

export interface HistoryEntry {
  key: string;
  at: string;
  action: string;
  who: (typeof WHO)[number];
  who_address: string | null;
  post_id: string | null;
  person_id: string | null;
  request_id: string | null;
  about: string | null;
  roles_before: string[] | null;
  roles_after: string[] | null;
  only_tried: boolean | null;
  request_kind: string | null;
  reason: string | null;
  drafts: number | null;
  /** What an email to the admins was about, and how it went. Null when that isn't known. */
  alert: string | null;
  alert_outcome: string | null;
}

const maybe = (value: unknown) => value === null ? null : text(value, 600);
const roles = (value: unknown) => {
  if (value === null) return null;
  if (!Array.isArray(value)) throw new Error('Invalid admin answer');
  return value.map(role => text(role));
};

/** Who it was about, or for a source its own name. */
const about = (action: string, given: string | null) => action === 'sources.all_asked' ? null : given !== null && action.startsWith('sources.') ? sourceLabel(given) : given;

export function readHistory(value: unknown): { entries: HistoryEntry[]; older: string | null } {
  const answer = object(value);
  if (!Array.isArray(answer.entries)) throw new Error('Invalid admin answer');
  return {
    older: maybe(answer.older),
    entries: answer.entries.map(value => {
      const row = object(value);
      if (timestamp(row.at) === null || !WHO.includes(row.who as HistoryEntry['who']) || ![null, true, false].includes(row.only_tried as null)) throw new Error('Invalid admin answer');
      return {
        key: text(row.key), at: text(row.at), action: text(row.action), who: row.who as HistoryEntry['who'], who_address: maybe(row.who_address),
        post_id: maybe(row.post_id), person_id: maybe(row.person_id), request_id: maybe(row.request_id), about: about(text(row.action), maybe(row.about)),
        roles_before: roles(row.roles_before), roles_after: roles(row.roles_after), only_tried: row.only_tried as boolean | null,
        request_kind: maybe(row.request_kind), reason: maybe(row.reason), drafts: row.drafts === null ? null : count(row.drafts),
        alert: maybe(row.alert), alert_outcome: maybe(row.alert_outcome),
      };
    }),
  };
}

export function useHistory(group: Group) {
  const { isAdmin } = useAdmin();
  const { user } = useAuth();
  return useInfiniteQuery({
    queryKey: ['admin', 'history', user?.id, group], enabled: isAdmin && !!user?.id, retry: false,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam, signal }) => readHistory((await api.get('/admin/audit-log/history', { params: { group, ...(pageParam && { before: pageParam }) }, signal })).data),
    getNextPageParam: last => last.older,
  });
}

/* ── In plain words ── */

const ABOUT_A_SOURCE: Record<string, string> = {
  'sources.try_asked': 'Asked to try a source', 'sources.load_asked': 'Asked to load a source',
  'sources.put_back_asked': 'Asked to put the old figures back, and to stop reading it every night',
  'sources.night_off': 'Stopped reading a source every night', 'sources.night_on': 'Started reading a source every night again',
};
const SENTENCES: Record<string, string> = {
  'sources.all_asked': 'Asked to run the whole load',
  'reports.handed_in': 'Handed in a report', 'reports.thrown_away': 'Threw away a report that was handed in',
  'reports.put_up': 'Put a new report on the site', 'reports.put_back': 'Put the old figures back, in place of a new report',
  'reports.note_saved': 'Wrote a note beside a figure in a new report', 'reports.note_taken_off': 'Took a note off a new report',
  'reports.confirmed': 'Said if a figure in a new report is right', 'reports.read_asked': 'Asked to read a new report',
  'users.send_reset': 'Sent a password link',
  'users.delete': 'Deleted an account',
  'newsletter.opened': 'Opened a newsletter address',
  'mistakes.email_opened': 'Opened the email of a reader who reported a mistake',
  'mistakes.saved': 'Worked on a reported mistake',
  'mistakes.done': 'Finished with a reported mistake',
  'mistakes.details_deleted': 'Deleted old reports from readers',
  'privacy.request_agreed': 'Agreed to delete a person’s data',
  'privacy.request_done': 'Deleted a person’s data',
  'privacy.request_copied': 'Downloaded what we hold about a person',
  'privacy.request_answered': 'Marked a request as answered',
  'privacy.request_dropped': 'Dropped a request',

  'sources.page_added': 'Added the page of a finding, so it went on the site',
  'sources.finding_deleted': 'Deleted a finding that was held back', 'sources.finding_brought_back': 'Brought back a deleted finding',
  'sources.files_cleared': 'Cleared the list of files we couldn’t read',

  'post.created': 'Wrote a post', 'post.duplicated': 'Copied a post', 'post.revised': 'Changed a post',
  'post.submitted': 'Sent a post to be checked', 'post.approved': 'Approved a post', 'post.rejected': 'Turned a post down',
  'post.scheduled': 'Scheduled a post', 'post.rescheduled': 'Moved a post to another time', 'post.waiting_moved': 'Moved a post to another time',
  'post.plan_saved': 'Saved when a post should go out', 'post.held_back': 'Took a post out of the queue',
  'post.publish_requested': 'Asked for a post to go out', 'post.publish_now_requested': 'Asked for a post to go out now',
  'post.cancel_requested': 'Stopped a post', 'post.resumed': 'Let a post go ahead again', 'post.archived': 'Put a post away',
  'target.retry_requested': 'Tried to send a post again',
  'target_claimed': 'Started sending a post', 'operation_intent': 'Got ready to send a post',
  'target_transition': 'Noted how sending a post went', 'late_operation_evidence': 'Got a late answer about a post',

  'generation.detected': 'Asked for drafts', 'generation.reports_detected': 'Asked for drafts from new reports',
  'generation.baseline': 'Noted a figure to compare with later', 'generation.draft_created': 'Wrote a draft',
  'generation.draft_prepared': 'Got a draft ready to check', 'generation.report_evidence_refreshed': 'Checked the source behind a draft again',
  'generation.source_superseded': 'Found newer figures, so a draft needs another look',
  'generation.controls_updated': 'Changed the automatic draft settings',

  'controls.updated': 'Changed the posting settings', 'account.publishing_updated': 'Turned posting on or off for a social account',
  'alerts.settings': 'Changed the alert emails',
  'provider_events.pruned': 'Cleared old messages from the social sites',
  'connection.publishing_access_verified': 'Checked a social account’s connection',
  'connection.started': 'Started connecting a social account', 'connection.state_consumed': 'Came back from a social site’s sign-in',
  'connection.discovered': 'Found the social accounts to connect', 'connection.failed': 'Couldn’t connect a social account',
  'connection.connected': 'Connected a social account', 'connection.reconnected': 'Connected a social account again',
  'connection.disconnected': 'Disconnected a social account', 'credential.rotated': 'Renewed a social account’s key',
  'platform_connection.started': 'Started connecting a social account', 'platform_connection.state_consumed': 'Came back from a social site’s sign-in',
  'platform_connection.identity_observed': 'Found the social account to connect', 'platform_connection.exchange_failed': 'Couldn’t connect a social account',
  'platform_connection.confirmed': 'Connected a social account', 'platform_connection.refresh_claimed': 'Started renewing a social account’s key',
  'platform_connection.refreshed': 'Renewed a social account’s key', 'platform_connection.disconnected_local': 'Disconnected a social account',
  'platform_connection.key_rotated': 'Renewed a social account’s key',

  'automation.operating_evidence_accepted': 'Accepted the checks for automatic posting', 'automation.policy_snapshot_authorized': 'Allowed a set of rules for automatic posting',
  'automation.controls_updated': 'Changed the automatic posting settings', 'automation.revision_authorized': 'Allowed a post to go out on its own',
  'automation.human_review_required': 'Left a post for a person to check', 'automation.rule_version_created': 'Changed a rule for automatic posting',
  'automation.shadow_decision': 'Tried the automatic posting rules. Nothing was sent',

  'render.ready': 'Made a picture', 'render.failed': 'Couldn’t make a picture', 'render.cancelled': 'Stopped making a picture', 'render.queued': 'Asked for a picture', 'render.retry_created': 'Asked for a picture again', 'render.cancel_requested': 'Stopped making a picture',
  'render.approved': 'Approved a picture', 'render.attached': 'Put a picture on a post', 'render.interrupted': 'Making a picture was interrupted',
  'media.upload_initiated': 'Started adding a picture', 'media.inspection_started': 'Started checking a picture', 'media.inspection_ready': 'Checked a picture. It can be used',
  'media.inspection_failed': 'Checked a picture. It can’t be used', 'media.storage_retry': 'Tried to save a picture again',
  'media.asset_archived': 'Put a picture away', 'media.quarantine_cleaned': 'Cleared a picture that couldn’t be used', 'media.orphan_cleaned': 'Cleared a picture nothing uses',
  'media.reconciliation_started': 'Started checking the saved pictures', 'media.writes_reconciled': 'Checked the saved pictures',
  'media.retention_verification_started': 'Started checking a picture that was put away', 'media.retained_fence_verified': 'Checked a picture that was put away',
  'media.payload_retirement_admitted': 'Started deleting a picture’s file', 'media.payload_retirement_uncertain': 'Couldn’t tell whether a picture’s file was deleted',
  'media.payload_retirement_complete': 'Deleted a picture’s file',
  'meta.reels_public_proof_proposed': 'Found a reel on the public site', 'meta.reels_public_proof_admitted': 'Accepted a reel found on the public site as proof it went out',
  'threads.public_proof_proposed': 'Found a Threads post on the public site', 'threads.public_proof_admitted': 'Accepted a Threads post found on the public site as proof it went out',
  'metrics.reserved': 'Asked how a post did', 'metrics.collected': 'Read how a post did',

  'privacy.received': 'Got a request from Facebook about a person’s data', 'privacy.proposed': 'Picked what a Facebook request covers',
  'privacy.approved': 'Agreed to a Facebook request', 'privacy.rejected': 'Turned down a Facebook request',
  'privacy.scope_completed': 'Finished a Facebook request', 'privacy.scope_reconciled': 'Checked that a Facebook request was finished',
  'privacy.restore_suppression': 'Kept deleted details from coming back',
};

const ALERTS: Record<string, string> = {
  load_not_started: 'a load that didn’t start', site_down: 'the site being down', site_back: 'the site being back',
  three_nights: 'three missed nights in a row', post_not_out: 'a post that may not have gone out', mistake_reported: 'a mistake a reader reported', post_waiting: 'posts waiting for a check',
};

/** Only an entry that says "sent" says an email went out. */
function alertWords({ alert, alert_outcome: outcome }: HistoryEntry): string {
  const about = alert !== null && Object.hasOwn(ALERTS, alert) ? ALERTS[alert] : null;
  const email = alert === 'morning' ? 'the morning note' : about ? `an email about ${about}` : 'an email to the admins';
  if (outcome === 'sent') return `Sent ${email}`;
  if (outcome === 'sending') return `${alert === 'morning' ? 'Got the morning note ready' : about ? `Got an email ready about ${about}` : 'Got an email to the admins ready'}. We can’t tell if it went out`;
  if (outcome === 'not_sent') return `Noted ${about ?? 'an alert'}. No email was sent`;
  return `Noted ${about ?? 'an alert'}. We can’t tell if an email went out`;
}

const drafts = (n: number) => n === 0 ? 'None were written' : n === 1 ? '1 was written' : `${n} were written`;

/** One plain sentence. An action nobody has written one for shows its own name. */
export function sentence(entry: HistoryEntry): string {
  const { action, roles_before: before, roles_after: after } = entry;
  if (action === 'users.update_roles') {
    const was = before?.includes('admin'), is = after?.includes('admin');
    return before && after && was !== is ? is ? 'Made a person an admin' : 'Took the admin role from a person' : 'Changed what a person can do';
  }
  if (action === 'alerts.sent') return alertWords(entry);
  if (Object.hasOwn(ABOUT_A_SOURCE, action)) return ABOUT_A_SOURCE[action] + (entry.about ? `: ${entry.about}` : '');
  if (action === 'etl.trigger') return entry.only_tried ? 'Tried a data load. Nothing was changed' : 'Started a data load';
  if (action === 'privacy.request_added') return entry.request_kind === 'see' ? 'Added a request to see a person’s data' : entry.request_kind === 'delete' ? 'Added a request to delete a person’s data' : 'Added a request about a person’s data';
  const words = Object.hasOwn(SENTENCES, action) ? SENTENCES[action] : action || 'No name was saved';
  return entry.drafts === null ? words : `${words}. ${drafts(entry.drafts)}`;
}

export const doer = (entry: HistoryEntry) =>
  entry.who === 'you' ? 'You' : entry.who === 'nightly' ? 'The nightly load' : entry.who === 'site' ? 'The site' : entry.who_address ?? 'Another admin';

/* ── By day, where the reader is ── */

export function dayOf(at: string, timeZone?: string, now = new Date()): string {
  const year = (day: Date) => new Intl.DateTimeFormat('en-GB', { year: 'numeric', timeZone }).format(day);
  const day = new Date(at);
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone, ...(year(day) !== year(now) && { year: 'numeric' }) }).format(day);
}

/** Newest first, as the server gives them. */
export function byDay(entries: readonly HistoryEntry[], timeZone?: string): { day: string; entries: HistoryEntry[] }[] {
  const days: { day: string; entries: HistoryEntry[] }[] = [];
  for (const entry of entries) {
    const day = dayOf(entry.at, timeZone);
    if (days.at(-1)?.day === day) days.at(-1)!.entries.push(entry);
    else days.push({ day, entries: [entry] });
  }
  return days;
}

export const COLUMNS = ['Day', 'Time', 'Who', 'What they did', 'About', 'Reason'];
export const asTable = (entries: readonly HistoryEntry[], timeZone?: string) => entries.map(entry => [
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone }).format(new Date(entry.at)),
  clock(entry.at, timeZone), doer(entry), sentence(entry), entry.about, entry.reason]);
