/** Made-up people, requests, history and sign-ups for the four pages about people. Nothing is ever written. */
const ME = '00000000-0000-4000-8000-000000000001';
const me = { id: ME, display_name: 'Local reviewer', email: 'owner@example.com', roles: ['admin'], created_at: '2026-03-05T12:00:00Z', last_sign_in_at: null, email_confirmed: true, banned_until: null };
const other = { ...me, id: '00000000-0000-4000-8000-000000000099', display_name: null, email: 'reader@example.com', roles: ['citizen'], created_at: '2026-06-09T12:00:00Z' };

let n = 0;
const entry = (at: string, action: string, more: object = {}) => ({ key: `admin:${n += 1}`, at, action, who: 'you', who_address: null, post_id: null, person_id: null, request_id: null, about: null,
  roles_before: null, roles_after: null, only_tried: null, request_kind: null, reason: null, drafts: null, alert: null, alert_outcome: null, ...more });
const entries = [
  entry('2026-11-03T23:36:00Z', 'generation.controls_updated'),
  entry('2026-11-03T14:33:00Z', 'connection.publishing_access_verified'),
  entry('2026-11-03T14:32:00Z', 'connection.publishing_access_verified'),
  entry('2026-11-03T02:28:00Z', 'generation.report_evidence_refreshed', { who: 'nightly' }),
  entry('2026-11-02T02:33:00Z', 'generation.report_evidence_refreshed', { who: 'nightly' }),
  entry('2026-11-01T14:25:00Z', 'generation.detected', { drafts: 3 }),
  entry('2026-10-24T22:36:00Z', 'etl.trigger', { only_tried: true }),
  entry('2026-10-14T22:51:00Z', 'etl.trigger', { only_tried: true }),
  entry('2026-10-14T21:05:00Z', 'etl.trigger', { only_tried: true }),
];
const signUp = (id: number, letter: string, state: string) => ({ id, hidden_address: `${letter}••••@example.com`, state, signed_up_at: '2026-10-03T12:00:00Z' });

export function people(path: string, params: URLSearchParams): unknown {
  if (path === '/admin/users/stats') return { total_users: 1, admin_users: 1, new_last_7_days: 0, new_last_30_days: 0 };
  if (path === '/admin/users') return { users: params.get('q') ? [] : [me], total: params.get('q') ? 0 : 1, page: 1, page_size: Number(params.get('page_size') ?? 20), has_more: false };
  const person = [me, other].find(one => path === `/admin/users/${one.id}`);
  if (person) return { ...person, updated_at: null, app_metadata: {}, user_metadata: {} };
  if (path === '/admin/users/requests') return { requests: [], messages: true };
  if (path === '/admin/audit-log/history') return { entries, older: null };
  if (path === '/admin/newsletter') return { sign_ups_open: false, total: 3, newest: [signUp(3, 'a', 'not_confirmed'), signUp(2, 'm', 'not_confirmed'), signUp(1, 'j', 'left')] };
  if (path === '/admin/social/privacy/requests') return { requests: [], total: 0, page: 1, page_size: 20, has_more: false, workflow_enabled: false, execution_enabled: false, policies: {} };
}
