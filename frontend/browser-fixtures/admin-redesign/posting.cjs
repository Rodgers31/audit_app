/** Made-up answers for the pictures, scheduled, posted, posting and automatic drafts pages. Every write refuses. */
const { FIGURES } = require('./figures.cjs');

const MB = 1024 * 1024;
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const asset = (n, words, over = {}) => ({ id: id(n), version: 2, filename: `picture-${n}.jpg`, state: 'ready', mime_type: 'image/jpeg', byte_size: 180000, sha256: 'a'.repeat(64), width: 1080, height: 1080, duration_ms: null, default_alt_text: words, safe_error: null, created_at: '2026-12-28T07:00:00Z', ...over });
const ASSETS = [asset(901, 'A half-built market in Narok, with no roof.'), asset(902, 'The Auditor-General’s building in Nairobi.')];
const STORE_OFF = { can_send: false, reason: 'store_off', text: 'Pictures can\'t be sent yet. The picture store is off.', saved: 0, used_bytes: 0, limit_bytes: 2048 * MB, your_used_bytes: 0, your_limit_bytes: 200 * MB, count_agrees: true, unfinished: [], unfinished_total: 0, unfinished_bytes: 0 };
const STORE_ON = { ...STORE_OFF, can_send: true, reason: null, text: null, saved: 2, used_bytes: 3 * MB, your_used_bytes: 3 * MB,
  unfinished: [{ asset_id: id(903), filename: 'roads.png', started_at: '2026-12-30T07:00:00Z', held_bytes: 2 * MB, reason: 'stopped', text: 'The upload stopped before it finished.' }], unfinished_total: 1, unfinished_bytes: 2 * MB };
const capabilities = on => ({ upload_available: on, library_available: true, allowed_mime_types: on ? ['image/jpeg', 'image/png', 'video/mp4'] : [], max_image_bytes: 10 * MB, max_video_bytes: 50 * MB, unavailable_reason: on ? null : 'Private media storage is disabled.' });

const waiting = [
  { post_id: id(11), title: 'Nairobi’s unpaid bills', platforms: ['Facebook', 'Instagram'], planned_for: null, right_away: true, problem: null, warnings: [] },
  { post_id: id(12), title: 'County clean reports', platforms: ['Facebook'], planned_for: '2027-01-05T15:00:00Z', right_away: false, problem: null, warnings: [] },
  { post_id: id(13), title: 'Narok’s unfinished market', platforms: ['Facebook', 'Instagram'], planned_for: '2026-12-29T15:00:00Z', right_away: true, problem: null, warnings: [] },
  { post_id: id(14), title: 'What the government owes', platforms: ['Instagram'], planned_for: null, right_away: true, problem: 'Its picture can’t be sent.', warnings: [] },
];
const account = (n, platform, name, state) => ({ account_id: id(n), platform, name, connected: true, checked_at: '2026-11-03T09:00:00Z', on: !!state.accounts, can_turn_on: !state.blocked,
  reasons: state.blocked ? ['We haven’t checked that it lets us post. Use “Check it” first.'] : [], state_token: 'b'.repeat(64), access_ends_at: '2027-01-16T00:00:00Z' });
/** The switch. `on`, `sender`, `waits` (how many posts wait), `accounts` on, `blocked` accounts, `started`. */
const posting = state => ({ on: !!state.on, since: '2026-11-03T09:00:00Z', controls_version: 4, sender: state.sender ?? 'stopped', sender_seen_at: '2026-10-15T09:00:00Z',
  accounts: [account(21, 'facebook', 'AuditGava page', state), account(22, 'instagram', 'AuditGava', state)],
  waiting: waiting.slice(0, state.waits ?? 0), waiting_total: state.waits ?? 0, started: state.started ? [{ post_id: id(15), title: 'Roads that were never built', platforms: ['Facebook'] }] : [], list_token: 'c'.repeat(64) });
const SCOPES = { facebook: [], threads: [], x: [], tiktok: [] };
const connection = { available: false, blockers: ['CALLBACK_INGRESS_UNVERIFIED'] };

/** `state` picks the answers: `store` on or off, and `own` for pictures already added. Returns [status, body], or null for an address that isn't here. */
function answer(url, state = {}, method = 'GET', body = null) {
  const path = url.pathname.replace('/api/v1', ''), ask = url.searchParams;
  if (path === '/admin/post-figures') {
    const found = FIGURES.slice(0, 5).filter(figure => !ask.get('group') || figure.group === ask.get('group'));
    return [200, { figures: found, total: found.length, page: 1, pages: 1, unread: [] }];
  }
  if (path === '/admin/social/media/capabilities') return [200, capabilities(!!state.store)];
  if (path === '/admin/social/media/space') return [200, state.store ? STORE_ON : STORE_OFF];
  if (path === '/admin/social/media/assets') { const rows = state.own ? ASSETS : []; return [200, { assets: rows, total: rows.length, page: 1, page_size: 20, has_more: false }]; }
  const usage = path.match(/^\/admin\/social\/media\/assets\/([^/]+)\/usage$/);
  if (usage) {
    const found = ASSETS.find(item => item.id === usage[1]), used = found === ASSETS[0];
    const references = used ? [{ post_id: id(11), revision_id: id(12), revision_no: 1, title: 'Narok’s unfinished market' }] : [];
    return [200, { asset: found, references, total: references.length, page: 1, page_size: 20, has_more: false, archive_eligible: !used, archive_reason: 'x' }];
  }
  if (path === '/admin/social/posting' && method === 'GET') return [200, posting(state)];
  if (path === '/admin/social/posting/on') return [200, { ...posting({ ...state, on: true, waits: 0 }), queued: body.posts.map(post => post.post_id) }];
  if (path === '/admin/social/posting/send') return [200, { ...posting({ ...state, waits: 0 }), queued: body.posts.map(post => post.post_id) }];
  if (path === '/admin/social/posting/off') return [200, { ...posting({ ...state, on: false, waits: 2 }), held_back: [id(11), id(12)] }];
  if (path === '/admin/social/accounts') return [200, { accounts: [] }];
  if (path === '/admin/social/connections/meta/status') return [200, { provider: 'meta', ...connection, access_mode: 'unverified', scopes: SCOPES.facebook, publishing_adapter_available: false }];
  const platform = path.match(/^\/admin\/social\/platform-connections\/([a-z]+)\/status$/)?.[1];
  if (platform) return [200, { provider: platform, ...connection, scopes: SCOPES[platform], provider_api_version: 'v1', publishing_enabled: false }];
  return null;
}
module.exports = { answer, ASSETS, id, posting };
