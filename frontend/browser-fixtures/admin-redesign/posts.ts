/** Closed local samples of the posts pages. No account, no sending: nothing here reaches another computer. */
import { accounts, post, system, target } from '@/tests/socialFixtures';
import type { SocialAccount, SocialDraftInput, SocialPost } from '@/lib/api/social';
import type { MediaAsset } from '@/lib/api/socialMedia';
import { resolveContent } from '@/components/admin/social/socialDocument';
import FIGURES from './post-figures.json';

const respond = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private,no-store' } });
const refuse = (status: number, code: string) => respond({ detail: { code, message: 'Refused by the local sample.', field_errors: [], target_errors: [], retryable: false } }, status);
const COB = FIGURES[0].source.url, KRA = 'https://www.kra.go.ke/annual-revenue';
const publisher = (url: string) => url === KRA ? 'Revenue Authority' : url.includes('treasury') ? 'National Treasury' : url.includes('oag') ? 'Auditor-General' : 'Controller of Budget';

/** `/admin/post-figures…`, as the server answers it. `posts` are the ones that wait for a check. */
export function postFigures(u: URL, posts: readonly SocialPost[] = WAITING_POSTS, postingOn = false, oldDrafts = 5) {
  const path = u.pathname.split('/admin/post-figures')[1];
  const says = (p: SocialPost) => FIGURES.find(figure => p.document.master.text.includes(figure.words.split('\n')[0])) ?? null;
  const sources = (p: SocialPost) => p.references.map(({ url }) => ({ url, publisher: publisher(url) }));
  if (path === '') {
    const group = u.searchParams.get('group'), q = (u.searchParams.get('q') ?? '').toLowerCase();
    const rows = FIGURES.filter(figure => (!group || group === 'newest' || figure.group === group) && (!q || `${figure.sentence} ${figure.words}`.toLowerCase().includes(q)));
    return respond({ figures: rows, total: rows.length, page: 1, pages: 1, unread: [], has_more: false });
  }
  if (path === '/one') {
    const figure = FIGURES.find(given => given.key === u.searchParams.get('key'));
    return figure ? respond(figure) : respond({ detail: 'No such figure' }, 404);
  }
  if (path === '/to-check') return respond({
    posting_on: postingOn, total: posts.length, page: 1, pages: 1, old_drafts: oldDrafts, ideas: FIGURES.slice(1, 5),
    posts: posts.map(p => ({ id: p.id, title: p.title, version: p.version, revision_id: p.revision_id, created_at: p.created_at, own_picture: p.document.master.media[0]?.asset_id ?? null, platforms: p.document.targets.map(t => accounts.find(a => a.id === t.account_id)?.platform).filter(Boolean),
      words: p.document.master.text, link: p.document.master.link, sources: sources(p), figure: says(p), needs_a_figure: !says(p) })),
  });
  const one = posts.find(p => path === `/of-post/${p.id}`);
  return one ? respond({ words: one.document.master.text, link: one.document.master.link, figure: says(one), sources: sources(one), needs_a_figure: !says(one) }) : respond({ detail: 'No such post' }, 404);
}

const written = (id: number, more: Omit<Partial<SocialPost>, 'publication'>, words: string, link: string, hashtags: string[]): SocialPost => post({
  id: `00000000-0000-4000-8000-0000000000${id}`, revision_id: `00000000-0000-4000-8000-0000000009${id}`, origin_type: 'manual', editorial_state: 'pending_review', created_at: '2026-11-01T09:00:00Z', updated_at: '2026-11-01T09:00:00Z',
  document: { schema_version: 1, master: { text: words, link, hashtags, media: [] }, targets: [{ account_id: accounts[0].id, format: 'text', overrides: {} }] }, ...more,
});
export const WAITING_POSTS: SocialPost[] = [
  written(71, { title: 'Nairobi’s unpaid bills', references: [{ url: COB }] }, FIGURES[0].words, 'https://www.auditgava.com/counties/nairobi-county', FIGURES[0].hashtags),
  written(72, { title: 'A tax report is out', references: [{ url: KRA }] }, 'Kenya’s yearly tax result for 2025/26 is on the Revenue Authority’s site.', 'https://www.auditgava.com/budget', ['#KenyaBudget']),
  written(73, { title: 'A spending report is out', references: [{ url: COB }] }, 'The national spending report for 2025/26 came out on 4 September 2026.', 'https://www.auditgava.com/budget', ['#KenyaBudget']),
];

/** An address as the picture store signs one. Nothing ever goes there: the tests answer it, or block it. */
function signed(path: string, headers: string) {
  const now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  return `https://${'a'.repeat(32)}.r2.cloudflarestorage.com/pretend/${path}?${new URLSearchParams({ 'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': `pretend/${now.slice(0, 8)}/auto/s3/aws4_request`, 'X-Amz-Date': now, 'X-Amz-Expires': '290', 'X-Amz-SignedHeaders': headers, 'X-Amz-Signature': 'b'.repeat(64) })}`;
}

/** A whole pretend posts server that remembers what was done to it. It records every write, and can't send anything. */
export class PostRoom {
  posts = structuredClone(WAITING_POSTS);
  calls: { method: string; path: string; body: Record<string, unknown> }[] = [];
  accounts: SocialAccount[] = [{ ...accounts[0], display_name: 'AuditGava', handle: '@auditgava' }, { ...accounts[1], display_name: 'AuditGava', handle: '@auditgava' }];
  /** The pretend picture store, and the pictures in it */
  pictures: MediaAsset[] = [];
  constructor(public postingOn = false, public store = false) {}
  private next = 200;
  private id = () => `00000000-0000-4000-8000-${String(++this.next).padStart(12, '0')}`;
  private keep(p: SocialPost, more: Partial<SocialPost>) { Object.assign(p, more, { version: p.version + 1, updated_at: new Date().toISOString() }); return respond(p); }

  async answer(req: Request): Promise<Response | null> {
    const u = new URL(req.url), path = u.pathname.replace('/api/v1', '');
    if (path.startsWith('/admin/post-figures')) return postFigures(u, this.posts.filter(p => p.editorial_state === 'pending_review' || path.includes('/of-post/')), this.postingOn, 5 + this.posts.filter(p => p.editorial_state === 'rejected').length);
    if (!path.startsWith('/admin/social')) return null;
    const rest = path.slice('/admin/social'.length);
    if (rest.startsWith('/media/')) return this.media(req, rest.slice('/media'.length));
    if (req.method === 'GET') {
      if (rest === '/system/status') return respond({ ...system, publishing_enabled: this.postingOn });
      if (rest === '/accounts') return respond({ accounts: this.accounts });
      const seen = this.posts.find(p => rest === `/posts/${p.id}`);
      return seen ? respond(seen) : null;
    }
    const body = await req.json() as Record<string, unknown>;
    this.calls.push({ method: req.method, path: rest, body });
    if (rest === '/posts') {
      const made = post({ ...(body as unknown as SocialDraftInput), id: this.id(), revision_id: this.id(), editorial_state: 'pending_review', created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
      this.posts.push(made); return respond(made, 201);
    }
    const p = this.posts.find(given => rest.startsWith(`/posts/${given.id}`)), action = rest.split('/')[3];
    if (!p) return refuse(404, 'NOT_FOUND');
    if (body.expected_version !== p.version) return refuse(409, 'VERSION_CONFLICT');
    if (!action) return this.keep(p, { ...(body.document ? { title: body.title, document: body.document, references: body.references } as Partial<SocialPost> : {}), revision_id: this.id(), editorial_state: 'pending_review', publication: null, targets: [] });
    if (action === 'submit') return this.keep(p, { editorial_state: 'pending_review' });
    if (action === 'reject') return this.keep(p, { editorial_state: 'rejected' });
    if (action === 'validate') return respond({ valid: true, rules_version: 'social-v1', errors: [], warnings: [], targets: p.document.targets.map(t => {
      const a = this.accounts.find(given => given.id === t.account_id)!, { text, link, hashtags, media } = resolveContent(p.document.master, t);
      // As the real check does: a picture needs to go out as one, and Instagram takes nothing else.
      const wrong = (t.format === 'image') !== (media.length === 1) || a.platform === 'instagram' && !media.length;
      return { account_id: a.id, platform: a.platform, valid: !wrong, errors: wrong ? [{ code: 'FORMAT_MEDIA_MISMATCH', field: 'media', message: 'The picture and the format differ.' }] : [], warnings: [], resolved_preview: { schema_version: 1, account_id: a.id, platform: a.platform, api_product: 'sample', external_account_id: 'sample', format: t.format, text, link, hashtags, assets: media.map(item => { const held = this.pictures.find(picture => picture.id === item.asset_id)!; return { asset_id: held.id, sha256: held.sha256, mime_type: held.mime_type, byte_size: held.byte_size, width: held.width, height: held.height, duration_ms: null, alt_text: item.alt_text ?? held.default_alt_text, caption_asset_id: null, caption_sha256: null }; }), visibility: 'public', disclosures: [], capability_version: 'social-v1', evidence_hash: 'a'.repeat(64), content_hash: 'b'.repeat(64) } };
    }) });
    if (action === 'approve') {
      const plan = body.plan as { when: string; schedule?: { local_time: string; utc_offset: string; timezone: string } };
      const due = plan.schedule ? new Date(`${plan.schedule.local_time}${plan.schedule.utc_offset}`).toISOString() : null;
      const made = post({ publication: { id: this.id(), revision_id: p.revision_id, scheduled_for: due, schedule_timezone: plan.schedule?.timezone ?? null, requested_local_time: plan.schedule?.local_time ?? null } });
      return this.keep(p, { editorial_state: 'approved', publication: made.publication, targets: p.document.targets.map(t => ({ ...target(this.postingOn ? 'queued' : 'ready', this.accounts.find(a => a.id === t.account_id)!.platform), account_id: t.account_id })) });
    }
    return refuse(409, 'INVALID_STATE');
  }

  /** Puts a picture in the store, as if it had been saved before. */
  hold(filename: string, words: string | null, more: Partial<MediaAsset> = {}): MediaAsset {
    const picture: MediaAsset = { id: this.id(), version: 2, filename, state: 'ready', mime_type: 'image/jpeg', byte_size: 180_000, sha256: 'a'.repeat(64), width: 1080, height: 1080, duration_ms: null, default_alt_text: words, safe_error: null, created_at: '2026-12-28T07:00:00Z', ...more };
    this.pictures.push(picture); return picture;
  }
  private async media(req: Request, rest: string): Promise<Response | null> {
    const on = this.store, ready = this.pictures.filter(picture => picture.state === 'ready');
    if (rest === '/capabilities') return respond({ upload_available: on, library_available: true, allowed_mime_types: on ? ['image/jpeg', 'image/png'] : [], max_image_bytes: 10_485_760, max_video_bytes: 52_428_800, unavailable_reason: on ? null : 'Off' });
    if (rest === '/space') return respond({ can_send: on, reason: on ? null : 'store_off', text: on ? null : 'Off', saved: ready.length, used_bytes: 0, limit_bytes: 1, your_used_bytes: 0, your_limit_bytes: 1, count_agrees: true, unfinished: [], unfinished_total: 0, unfinished_bytes: 0 });
    if (rest === '/assets') return respond({ assets: ready, total: ready.length, page: 1, page_size: 20, has_more: false });
    const [, , id, action] = rest.split('/'), held = this.pictures.find(picture => picture.id === id);
    if (held && action === 'usage') return respond({ asset: held, references: [], total: 0, page: 1, page_size: 20, has_more: false, archive_eligible: false, archive_reason: 'x' });
    if (held && action === 'preview' && on) return respond({ asset: held, url: signed(`ready/${held.id}/original`, 'host'), expires_at: new Date(Date.now() + 280_000).toISOString() });
    if (req.method === 'GET') return refuse(404, 'NOT_FOUND');
    const body = await req.json() as Record<string, string>;
    this.calls.push({ method: req.method, path: `/media${rest}`, body });
    if (!on) return refuse(503, 'MEDIA_UNAVAILABLE');
    if (rest === '/uploads') {
      const begun = this.hold(body.filename, body.alt_text, { version: 1, state: 'pending', mime_type: null, byte_size: null, sha256: null, width: null, height: null });
      return respond({ asset: begun, method: 'PUT', url: signed(`quarantine/00000000-0000-4000-8000-000000000001/${begun.id}/source`, 'host;content-length;content-type;if-none-match'), headers: { 'Content-Type': body.declared_mime_type, 'If-None-Match': '*' }, expires_at: new Date(Date.now() + 280_000).toISOString() });
    }
    if (held && action === 'complete') return respond(Object.assign(held, { version: 2, state: 'ready', mime_type: 'image/jpeg', byte_size: 180_000, sha256: 'a'.repeat(64), width: 1080, height: 1080 }));
    return refuse(404, 'NOT_FOUND');
  }
}
