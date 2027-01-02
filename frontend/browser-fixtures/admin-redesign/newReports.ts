import SAMPLES from './new-reports.json';

/**
 * Made-up answers for new reports, in the shapes of backend/services/new_reports.py. The figures are the
 * ones of the real reports; the unreadable one, the times and every run are made up. Nothing here is a real server.
 */
export const COUNTY_ID = SAMPLES.county.id, NATIONAL_ID = SAMPLES.national.id, STUCK_ID = SAMPLES.unreadable.id, OUT_ID = SAMPLES.list.out[0].id;
/** An answer as the server sends it: before our own readers have looked at it. */
export type Wire = Record<string, unknown> & { id: string; kind: 'county' | 'national'; state: string; seen: string; year: string; part: string | null; sha256: string };
type Answer = { status: number; data: unknown };
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const no = (code: string, text: string, status = 409): Answer => ({ status, data: { code, text } });
const utc = (moment: number) => new Date(moment).toISOString().replace(/\.\d+Z$/, 'Z');

export const county = (more: object = {}) => ({ ...copy(SAMPLES.county), ...more }) as unknown as Wire;
export const national = (more: object = {}) => ({ ...copy(SAMPLES.national), ...more }) as unknown as Wire;
export const stuck = (more: object = {}) => ({ ...copy(SAMPLES.unreadable), ...more }) as unknown as Wire;
/** One that is out, and that their site didn't give us. */
export const out = (more: object = {}) => ({ ...copy(SAMPLES.list.out[0]), ...more });
export const addedOne = (more: object = {}) => ({ ...copy(SAMPLES.list.added[0]), reading: null, ...more }) as Record<string, unknown> & { file: string; reading: unknown };
export const everyCounty = (id = COUNTY_ID) => ({
  id, name: SAMPLES.county.name, compared_with: SAMPLES.county.compared_with,
  counties: Object.entries(SAMPLES.counties as unknown as Record<string, [string, Record<string, [number | null, number | null, string | null, string | null, number | null]>]>).map(([slug, [name, figures]]) => ({
    county: slug, name, figures: Object.fromEntries(Object.entries(figures).map(([what, [old, now, old_absent, new_absent, page]]) => [what, { old, new: now, old_absent, new_absent, page, link: page === null ? null : `${SAMPLES.county.url}#page=${page}` }])),
  })),
});
export const LOOKED = { county: { at: '2027-01-02T03:00:00Z', came: 'looked' }, national: { at: '2027-01-02T03:00:00Z', came: 'looked' } };
const SIX = [{ kind: 'county', year: '2026-27', part: 'first-6-months' }, { kind: 'national', year: '2026-27', part: 'first-6-months' }];
export const NOTHING = { why_not: null, count: 0, waiting: [], out: [], added: [], looked: LOOKED, next: SIX, on_site: SAMPLES.list.on_site };
export const NO_TABLE = { ...NOTHING, why_not: { code: 'no_table', text: 'The database isn’t ready for new reports yet.' }, count: null, looked: { county: null, national: null }, next: [], on_site: { county: [], national: [] } };

const head = (one: Wire) => Object.fromEntries(['id', 'kind', 'name', 'publisher', 'year', 'part', 'published_on', 'url', 'state', 'seen_at', 'read_at', 'added_by_owner', 'theirs_is_the_same', 'put_back_at'].map(name => [name, one[name]]));
const CHANGED = 'The report, a note or the figures on the site changed after you opened this page. Look again before you decide.';

/** The server's side of it, with everything kept in here. Each thing that is saved makes a new `seen`. */
export class MadeUpNewReports {
  /** What was asked, without the reads */
  asked: { what: string; body?: unknown }[] = [];
  out: ReturnType<typeof out>[] = [];
  added: ReturnType<typeof addedOne>[] = [];
  more: object = {};
  /** The next answer to this question, in place of the usual one. `lost`: it is saved, and the answer never comes. */
  refuse: Record<string, Answer | 'lost' | 'down' | undefined> = {};
  pages: 'refreshed' | 'late' = 'refreshed';
  /** What a reading does to the list once it is over */
  reads: (file: string) => void = () => undefined;
  private saves = 0;
  private runs: Record<string, { file: string; asked_at: string; asked: number; state: string }> = {};
  constructor(public reports: Wire[], private now: () => number = () => Date.now()) {}

  find = (id: string) => this.reports.find(one => one.id === id)!;
  set(id: string, more: object) { this.reports = this.reports.map(one => one.id === id ? { ...one, ...more, seen: (++this.saves).toString(16).padStart(64, '0') } : one); return this.find(id); }
  count = () => this.reports.filter(one => one.state === 'unreadable' || one.state === 'ready' && !one.put_back_at).length + this.out.length;

  private held = (kind: 'county' | 'national') => [...this.reports.filter(one => one.kind === kind && one.state === 'up').map(one => ({ ...Object.fromEntries(['id', 'year', 'part', 'name', 'published_on', 'url', 'added_by_owner', 'theirs_is_the_same'].map(name => [name, one[name]])) })), ...SAMPLES.list.on_site[kind]];
  list() {
    const waiting = this.reports.filter(one => one.state === 'ready' || one.state === 'unreadable').map(one => ({
      ...head(one), look_first: one.state === 'ready' ? (one.look_first as unknown[]).length : null, left_to_confirm: one.state === 'ready' ? one.left_to_confirm : null,
      problem: one.state === 'ready' ? null : (one.checks as { ok: boolean }[]).find(check => !check.ok) ?? null, differs: one.differs, reading: one.reading,
    }));
    return { ...NOTHING, count: this.count(), waiting, out: this.out, added: this.added, on_site: { county: this.held('county'), national: this.held('national') }, ...this.more };
  }
  one = (id: string) => { const found = this.find(id); return { ...found, held: this.held(found.kind) }; };

  private run(file: string): Answer {
    const id = `0f8c2f0e-7c1a-4b55-8a8e-${String(Object.keys(this.runs).length + 1).padStart(12, '0')}`, asked_at = utc(this.now());
    this.runs[id] = { file, asked_at, asked: this.now(), state: 'asked' };
    this.follow(id);
    return { status: 202, data: { id, state: 'asked' } };
  }
  /** It starts after four seconds, and is over after nine. Like the real one it only moves when somebody asks. */
  private follow(id: string) {
    const run = this.runs[id], past = this.now() - run.asked, state = run.state = past < 4_000 ? 'asked' : past < 9_000 ? 'started' : 'finished', reading = state === 'finished' ? null : { run: id, state, asked_at: run.asked_at, why: null };
    this.added = this.added.map(one => one.file === run.file ? { ...one, reading } : one);
    this.reports = this.reports.map(one => one.sha256 === run.file && one.state === 'unreadable' ? { ...one, reading } : one);
    if (state === 'finished') this.reads(run.file);
  }

  ask(method: string, path: string, body?: Record<string, unknown>): Answer | 'never' {
    if (path.startsWith('/admin/runs/run/')) {
      const id = path.split('/').pop()!, run = this.runs[id];
      if (!run) return { status: 404, data: { detail: 'There is no record of that run.' } };
      if (run.state !== 'finished') this.follow(id);
      return { status: 200, data: { id, state: run.state } };
    }
    const [id, what] = path.replace(/^\/admin\/new-reports\/?/, '').split('/');
    const name = method === 'GET' ? what ?? (id ? 'one' : 'list') : what ?? 'read', said = this.refuse[name];
    if (method !== 'GET') this.asked.push({ what: name, body });
    if (said) delete this.refuse[name];
    if (said === 'down') return 'never';
    if (said && said !== 'lost') return said;
    const answer = this.does(method, id, what, body);
    return said === 'lost' ? 'never' : answer;
  }
  private does(method: string, id: string, what: string | undefined, body?: Record<string, unknown>): Answer {
    if (!id) return { status: 200, data: this.list() };
    if (id === 'read') return this.run(String(body!.file));
    const one = this.find(id);
    if (!one) return { status: 404, data: { detail: 'There is no record of that report.' } };
    if (method === 'GET') return what ? { status: 200, data: everyCounty(id) } : { status: 200, data: this.one(id) };
    const at = utc(this.now()), done = () => ({ status: 200, data: this.one(id) });
    if (what === 'try-again') return this.run(one.sha256);
    if (what === 'refresh-pages') { this.set(id, { pages: 'refreshed', pages_refreshed_at: at }); return done(); }
    if (what === 'put-up') {
      if (one.state === 'up' && one.put_up_seen === body!.seen) return done();
      if (one.state !== 'ready' || one.seen !== body!.seen) return no('changed', CHANGED);
      if (one.left_to_confirm) return no('confirm_first', 'Say if each figure we couldn’t check is right, or leave it out. Then you can put the report on the site.');
      this.set(id, { state: 'up', put_up_seen: body!.seen, put_up_at: at, put_up_by_you: true, put_back_at: null, pages: this.pages, pages_refreshed_at: this.pages === 'late' ? null : at, can_put_up: false, can_put_back: true });
      return done();
    }
    if (what === 'put-back') {
      if (one.state === 'ready' && one.put_back_at && one.put_up_seen === body!.seen) return done();
      if (one.state !== 'up') return no('not_up', 'Readers don’t see this report, so there is nothing to put back.');
      if (one.seen !== body!.seen) return no('changed', CHANGED);
      this.set(id, { state: 'ready', put_up_seen: body!.seen, put_up_by_you: null, put_back_at: at, pages: this.pages, pages_refreshed_at: this.pages === 'late' ? null : at, can_put_up: true, can_put_back: false });
      return done();
    }
    if (one.state !== 'ready') return no('not_waiting', 'This report isn’t waiting for you any more.');
    if (what === 'confirm') {
      const to_confirm = (one.to_confirm as { what: string; answer: unknown }[]).map(row => row.what === body!.what ? { ...row, answer: body!.answer } : row), left = to_confirm.filter(row => row.answer === null).length;
      this.set(id, { to_confirm, left_to_confirm: left, can_put_up: !left });
      return done();
    }
    const given = body as { county: string | null; office: string | null; what: string; words: string; page: number | null };
    if (given.words && !given.page) return no('words_first', 'Write the note, and give the page of the report it comes from.');
    if ((given.page ?? 0) > 600) return no('page_not_there', 'The report has no such page.');
    this.set(id, { look_first: (one.look_first as { county: string | null; office: string | null; what: string }[]).map(row => row.county === given.county && row.office === given.office && row.what === given.what
      ? { ...row, note: given.words ? { words: given.words, page: given.page, link: `${one.url as string}#page=${given.page}` } : null } : row) });
    return done();
  }
}

/** For the fixtures that only ever read: the two that wait, as drawn. */
export const asDrawn = () => new MadeUpNewReports([county(), stuck()]);
export function newReportsFixture(path: string): Response {
  const { status, data } = asDrawn().ask('GET', path) as Answer;
  return Response.json(data, { status, headers: { 'Cache-Control': 'private,no-store' } });
}
