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
/** The switch. `on`, `sender`, `waits` (how many posts wait), `accounts` on, `blocked` accounts, `started`, `warned`: something was found in the first. */
const posting = state => ({ on: !!state.on, since: '2026-11-03T09:00:00Z', controls_version: 4, sender: state.sender ?? 'stopped', sender_seen_at: '2026-10-15T09:00:00Z',
  accounts: [account(21, 'facebook', 'AuditGava page', state), account(22, 'instagram', 'AuditGava', state)],
  waiting: waiting.slice(0, state.waits ?? 0).map((post, i) => i || !state.warned ? post : { ...post, warnings: [{ code: 'ALT_TEXT_MISSING', text: 'Its picture has no description for blind readers.' }] }), waiting_total: state.waits ?? 0, started: state.started ? [{ post_id: id(15), title: 'Roads that were never built', platforms: ['Facebook'] }] : [], list_token: 'c'.repeat(64) });
const SCOPES = { facebook: [], threads: [], x: [], tiktok: [] };
const connection = { available: false, blockers: ['CALLBACK_INGRESS_UNVERIFIED'] };

const plan = (n, title, at, figure, platforms, over = {}) => ({ post_id: id(n), version: 3, title, at, state: 'in_line', platforms, asset_id: null, figure: FIGURES[figure], ...over });
const both = ['Facebook', 'Instagram'];
const PLANNED = [
  plan(31, '72 of every 100 shillings', '2027-01-05T15:00:00Z', 1, both), plan(32, '1 of 47 counties is clean', '2027-01-07T15:00:00Z', 3, both),
  plan(33, 'Nairobi’s unpaid bills', '2027-01-12T15:00:00Z', 0, ['Facebook']), plan(34, 'Narok owes suppliers', '2027-01-14T15:00:00Z', 4, both),
];
const REPORTS = [['knbs_cpi', 'Prices for December', 'Central Bank', 'Comes out every month'], ['cbk_debt_bulletin', 'Debt bulletin after September', 'National Treasury', 'Comes out every month'], ['cob_qbirr', 'Next county report', 'Controller of Budget', 'Every three months']]
  .map(([key, title, publisher, every]) => ({ key, title, publisher, every }));
/** `planned` fills January, `waits` makes them wait for the switch, and `late` adds posts with no day. */
const month = (state, asked) => ({ month: asked, on: !!state.on, waiting: state.waits ? PLANNED.length + (state.late ? 2 : 0) : 0, more: false,
  posts: state.planned && asked === '2027-01' ? PLANNED.map(post => ({ ...post, state: state.waits ? 'waiting' : 'in_line' })) : [],
  right_away: state.late ? [plan(35, 'What the government owes', null, 0, both, { state: 'waiting' }), plan(36, 'Roads that were never built', '2026-12-29T15:00:00Z', 4, ['Facebook'], { state: 'waiting' })] : [] });
const place = (n, platform, over = {}) => ({ target_id: id(n), platform, name: platform === 'facebook' ? 'Facebook' : 'Instagram', state: 'out', url: null, saw: null, liked: null, shared: null, came_over: null, counted_at: null, why: null, can_retry: false, why_not: null, ...over });
/** `posted`: 'drawn' has every number on the drawing, 'real' only those that are really stored. */
const posted = state => ({ page: 1, has_more: false, on: !!state.on, posts: !state.posted ? [] : [
  { post_id: id(41), title: '72 of every 100 shillings', at: '2027-01-05T15:00:00Z', asset_id: null, figure: FIGURES[1], places: state.posted === 'drawn'
    ? [place(51, 'facebook', { saw: 4210, liked: 96, came_over: 312 }), place(52, 'instagram', { saw: 2880, liked: 141, shared: 22 })]
    : [place(51, 'facebook', { saw: 4210, counted_at: '2027-01-08T06:00:00Z' }), place(52, 'instagram')] },
  { post_id: id(42), title: '1 of 47 counties is clean', at: '2027-01-07T15:00:00Z', asset_id: null, figure: FIGURES[3], places: [
    place(53, 'facebook', state.posted === 'drawn' ? { saw: 1940, liked: 38, came_over: 121 } : { saw: 1940, counted_at: '2027-01-08T06:00:00Z' }),
    place(54, 'instagram', state.posted === 'drawn' ? { state: 'not_out', why: 'Instagram was busy.', can_retry: true } : { state: 'not_out', why: 'Instagram couldn’t use the picture or video.', why_not: 'It can’t be tried again. Copy it to a new post.' })] },
  ...(state.posted === 'real' ? [{ post_id: id(43), title: 'Narok owes suppliers', at: '2026-12-18T15:00:00Z', asset_id: null, figure: null, places: [place(55, 'facebook', { state: 'unsure' }), place(56, 'instagram', { state: 'on_its_way' })] }] : []),
] });

const CAN = [['counties_budget', 1, 1, 'qualified_cob_adapter'], ['audits', 0, 1, 'financial_adapter_unavailable'], ['national_debt', 0, 0, 'report_date_authority_unavailable'], ['national_budget', 1, 1, 'qualified_native_cells_required'],
  ['pending_bills', 1, 1, 'qualified_native_cells_required'], ['debt_timeline', 0, 0, 'report_lineage_unavailable'], ['revenue_by_source', 1, 1, 'qualified_native_cells_required'], ['cra', 0, 0, 'recommendation_date_authority_unavailable'],
  ['opendata', 0, 1, 'financial_adapter_unavailable']].map(([domain, financial, reports, reason]) => ({ domain, financial: !!financial, reports: !!reports, reason }));
/** `drafts` turns them on, `nightly` is what the last load did. */
const controls = state => ({ version: 2, drafts_enabled: !!state.drafts, shadow_enabled: false, source_allowlist: state.sources ?? ['cob', 'kra'], targets: [] });
const TRIED = { source: 'cob', found: true, why: null, words: 'Nairobi County owes KES 86.9 billion in unpaid bills.', figure: FIGURES[0], proof: { label: 'Controller of Budget', page: 52, url: 'https://cob.go.ke/reports/example.pdf' } };

/** `state` picks the answers: `store` on or off, and `own` for pictures already added. Returns [status, body], or null for an address that isn't here. */
/** @returns {[number, any] | null} */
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
  if (path === '/admin/social/studio/month') return [200, month(state, ask.get('month'))];
  if (path === '/admin/social/studio/reports-to-watch') return [200, { reports: REPORTS }];
  if (path === '/admin/social/studio/posted') return [200, posted(state)];
  if (path === '/admin/social/generation/capabilities') return [200, CAN];
  if (path === '/admin/social/generation/controls') return [200, method === 'PATCH' ? { ...controls(state), version: 3, drafts_enabled: body.drafts_enabled, shadow_enabled: body.shadow_enabled, source_allowlist: body.source_allowlist, targets: body.targets } : controls(state)];
  if (path === '/admin/social/generation/nightly') return [200, { reports: state.nightly ?? 'off', figures: state.nightly ?? 'off' }];
  if (path === '/admin/social/generation/try') return [200, ask.get('source') === 'cob' ? TRIED : { source: ask.get('source'), found: false, why: 'Nothing in its last load has all the proof a draft needs.', words: null, figure: null, proof: null }];
  if (path === '/admin/social/automation/rules') return [200, { rules: [], total: 0, page: 1, page_size: 20, has_more: false }];
  if (path === '/admin/social/automation/decisions') return [200, { decisions: [], total: 0, page: 1, page_size: 20, has_more: false }];
  if (path === '/admin/ingestion-jobs') return [200, { jobs: [], total: 0, page: 1, page_size: 20, has_more: false }];
  const moved = path.match(/^\/admin\/social\/posting\/posts\/([^/]+)\/move$/);
  if (moved) return [200, { post_id: moved[1], at: `${body.local_time}+03:00` }];
  if (/^\/admin\/social\/posts\/[^/]+\/cancel$/.test(path)) return [200, { cancellation: { in_flight_target_ids: [] } }];
  if (path === '/admin/social/accounts') return [200, { accounts: posting(state).accounts.map(one => ({ id: one.account_id, platform: one.platform, display_name: one.name, handle: null, profile_url: null, connection_state: 'connected', publishing_enabled: one.on,
    capabilities: { rules_version: 'social-v1', provider_api_version: 'v26.0', eligible: true, supported_formats: [], feature_states: {}, limits: {}, granted_scopes: [], required_scopes: [], price_class: 'free', source_links: [], verified_at: one.checked_at, adapter_available: false } })) }];
  if (path === '/admin/social/connections/meta/status') return [200, { provider: 'meta', ...connection, access_mode: 'unverified', scopes: SCOPES.facebook, publishing_adapter_available: false }];
  const platform = path.match(/^\/admin\/social\/platform-connections\/([a-z]+)\/status$/)?.[1];
  if (platform) return [200, { provider: platform, ...connection, scopes: SCOPES[platform], provider_api_version: 'v1', publishing_enabled: false }];
  return null;
}
module.exports = { answer, ASSETS, id, posting };
