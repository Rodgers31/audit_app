/** Closed local samples of the posts pages. No account, no sending: nothing here reaches another computer. */
import { accounts, post, system, target } from '@/tests/socialFixtures';
import type { SocialAccount, SocialDraftInput, SocialPost } from '@/lib/api/social';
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
    posts: posts.map(p => ({ id: p.id, title: p.title, version: p.version, revision_id: p.revision_id, created_at: p.created_at, own_picture: null, platforms: p.document.targets.map(t => accounts.find(a => a.id === t.account_id)?.platform).filter(Boolean),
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

/** A whole pretend posts server that remembers what was done to it. It records every write, and can't send anything. */
export class PostRoom {
  posts = structuredClone(WAITING_POSTS);
  calls: { method: string; path: string; body: Record<string, unknown> }[] = [];
  accounts: SocialAccount[] = [{ ...accounts[0], display_name: 'AuditGava', handle: '@auditgava' }, { ...accounts[1], display_name: 'AuditGava', handle: '@auditgava' }];
  constructor(public postingOn = false) {}
  private next = 200;
  private id = () => `00000000-0000-4000-8000-${String(++this.next).padStart(12, '0')}`;
  private keep(p: SocialPost, more: Partial<SocialPost>) { Object.assign(p, more, { version: p.version + 1, updated_at: new Date().toISOString() }); return respond(p); }

  async answer(req: Request): Promise<Response | null> {
    const u = new URL(req.url), path = u.pathname.replace('/api/v1', '');
    if (path.startsWith('/admin/post-figures')) return postFigures(u, this.posts.filter(p => p.editorial_state === 'pending_review' || path.includes('/of-post/')), this.postingOn, 5 + this.posts.filter(p => p.editorial_state === 'rejected').length);
    if (!path.startsWith('/admin/social')) return null;
    const rest = path.slice('/admin/social'.length);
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
      const a = this.accounts.find(given => given.id === t.account_id)!, { text, link, hashtags } = p.document.master;
      return { account_id: a.id, platform: a.platform, valid: true, errors: [], warnings: [], resolved_preview: { schema_version: 1, account_id: a.id, platform: a.platform, api_product: 'sample', external_account_id: 'sample', format: t.format, text, link, hashtags, assets: [], visibility: 'public', disclosures: [], capability_version: 'social-v1', evidence_hash: 'a'.repeat(64), content_hash: 'b'.repeat(64) } };
    }) });
    if (action === 'approve') {
      const plan = body.plan as { when: string; schedule?: { local_time: string; utc_offset: string; timezone: string } };
      const due = plan.schedule ? new Date(`${plan.schedule.local_time}${plan.schedule.utc_offset}`).toISOString() : null;
      const made = post({ publication: { id: this.id(), revision_id: p.revision_id, scheduled_for: due, schedule_timezone: plan.schedule?.timezone ?? null, requested_local_time: plan.schedule?.local_time ?? null } });
      return this.keep(p, { editorial_state: 'approved', publication: made.publication, targets: p.document.targets.map(t => ({ ...target(this.postingOn ? 'queued' : 'ready', this.accounts.find(a => a.id === t.account_id)!.platform), account_id: t.account_id })) });
    }
    return refuse(409, 'INVALID_STATE');
  }
}
