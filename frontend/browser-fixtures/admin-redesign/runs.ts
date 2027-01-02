import type { NightSource } from '@/components/admin/kit';
import type { Change, Run, RunKind, RunPlace } from '@/lib/admin/runs';
import { NAMES, why } from './today';

/** Made-up answers for running one source, in the shapes of contracts/run.md. Nothing here reaches GitHub. */
const respond = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private,no-store' } });
const RECORD = 'https://github.com/example/example/actions/runs/1';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const utc = (moment: number) => new Date(moment).toISOString().replace(/\.\d+Z$/, 'Z');
const COUNTIES = ['Mombasa', 'Kwale', 'Kilifi', 'Tana River', 'Lamu', 'Taita Taveta', 'Garissa', 'Wajir', 'Mandera', 'Marsabit', 'Isiolo', 'Meru', 'Embu', 'Kitui'];

export const CHANGES: Change[] = [
  { kind: 'changed', place: 'Mombasa', what: 'Money the county planned to spend', period: '2025/26', parts: [{ label: 'Amount', unit: 'KES', old: '14628000000', new: '14928000000' }] },
  { kind: 'added', place: 'Kwale', what: 'Money the county has spent', period: '2025/26', parts: [{ label: 'Amount', unit: 'KES', old: null, new: '9120400000' }] },
  { kind: 'gone', place: 'Kilifi', what: 'Money the county has spent', period: '2024/25', parts: [{ label: 'Amount', unit: 'KES', old: '8801200000', new: null }] },
  ...COUNTIES.flatMap((place, i): Change[] => ['planned to spend', 'has spent'].map((what, j) => (
    { kind: 'changed', place, what: `Money the county ${what}`, period: '2023/24', parts: [{ label: 'Amount', unit: 'KES', old: `${7 + i}${j}00000000`, new: `${7 + i}${j}50000000` }] }))),
];

export const run = (source: string, more: Partial<Run> = {}): Run => ({
  id: id(1), source, kind: 'try', of: null, file: null, state: 'finished', asked_at: '2027-01-01T15:36:00Z', started_at: '2027-01-01T15:36:20Z', finished_at: '2027-01-01T15:40:00Z',
  over: true, reason: null, record_url: RECORD, pages_refreshed: null, load_until: null,
  result: { report: '2025/26', read: 421, same: 421, would_change: 0, refused: 0, changes: [], changes_total: 0, cant_tell: null }, ...more,
});
/** A try that found something, and may be loaded for an hour. */
export const found = (source: string, more: Partial<Run> = {}): Run => run(source, {
  load_until: '2027-01-01T16:36:00Z',
  result: { report: '2025/26', read: 421, same: 421 - CHANGES.length + 1, would_change: CHANGES.length, refused: 0, changes: CHANGES, changes_total: CHANGES.length, cant_tell: null }, ...more,
});
/** The whole load, `read` sources in: unpaid bills fails, and the next one is being read while it goes on. */
export function whole(read: number, more: Partial<Run> = {}, off: string[] = []): Run {
  const ended = !['asked', 'started'].includes(more.state ?? 'finished'), on = NAMES.filter(name => !off.includes(name));
  const time = (i: number) => `2027-01-01T15:${String(38 + i).padStart(2, '0')}:00Z`;
  const row = (source: string, i: number): NightSource => {
    const nothing = { source, started_at: null, finished_at: null, minutes: null, job_id: null, reason: null };
    if (i >= read) return { ...nothing, state: ended ? 'not_started' : null, started_at: i === read && more.state === 'started' ? time(i) : null };
    const failed = source === 'pending_bills';
    return { ...nothing, state: failed ? 'no_answer' : 'loaded', started_at: time(i), finished_at: time(i + 1), minutes: 1, job_id: i + 1, reason: failed ? why('publisher_too_slow', 'Their site was too slow. We stopped after 10 minutes.') : null };
  };
  const sources = [...on.map(row), ...off.map((source): NightSource => ({ ...row(source, NAMES.length), started_at: null, state: 'switched_off', reason: why('switched_off', 'You switched it off.') }))];
  return run('all', { kind: 'load', result: null, ...more, sources, sources_total: on.length, sources_loaded: sources.filter(one => one.state === 'loaded').length });
}
/** Not read by the night: each has a load of its own, or none. */
const NOT_NIGHTLY = ['cra', 'opendata', 'all'];
export const place = (source: string, more: Partial<RunPlace> = {}): RunPlace => ({
  source, can_run: true, can_load: source !== 'audits', sources: source === 'all' ? { on: NAMES.length, of: NAMES.length } : null, why_not: null,
  usual_minutes: source === 'all' ? { from: 47, to: 61 } : { from: 2, to: 9 }, next_night_at: '2027-01-02T02:00:00Z',
  nightly: NOT_NIGHTLY.includes(source) ? null : { on: true, changed_at: null, can_switch: true }, open: null, last: null, back: null, ...more,
});

/** The same changes, the other way round. */
const back = (changes: Change[]): Change[] => changes.map(change => ({
  ...change, kind: change.kind === 'added' ? 'gone' : change.kind === 'gone' ? 'added' : 'changed', parts: change.parts.map(part => ({ ...part, old: part.new, new: part.old })),
}));

type Answer = { status: number; data: unknown };
const answer = (data: unknown, status = 200): Answer => ({ status, data });
/** A server with a made-up GitHub behind it. Each question moves a run one step on, as `steps` says. */
export class MadeUpRuns {
  asked: { source: string; kind: string; of?: string }[] = [];
  places: Record<string, Partial<RunPlace>> = {};
  private runs: Record<string, { run: Run; steps: Partial<Run>[] }> = {};
  constructor(private now: () => number, public steps: (run: Run) => Partial<Run>[] = run => {
    const at = utc(this.now()), until = utc(this.now() + 3_600_000), result = found(run.source).result;
    if (run.source === 'all') return [{}, whole(0, { ...run, state: 'started', started_at: at, record_url: RECORD }), whole(6, { ...run, state: 'started', started_at: at, record_url: RECORD }),
      whole(15, { ...run, state: 'finished', started_at: at, finished_at: at, record_url: RECORD }), { over: true, pages_refreshed: true }];
    return [{}, { state: 'started', started_at: at, record_url: RECORD }, run.kind === 'try' ? { state: 'finished', finished_at: at, over: true, load_until: until, result }
      : { state: 'finished', finished_at: at, result: run.kind === 'put_back' ? { ...result!, changes: back(CHANGES) } : result }, ...(run.kind !== 'try' ? [{ over: true, pages_refreshed: true }] : [])];
  }) {}

  private next(id: string): Run | null {
    const one = this.runs[id];
    if (!one) return null;
    one.run = { ...one.run, ...one.steps.shift() };
    return one.run;
  }

  ask(method: string, path: string, body?: { kind?: RunKind; of?: string; file?: string; on?: boolean }): Answer {
    const [first, second] = path.replace('/admin/runs/', '').split('/');
    if (first === 'run') { const one = this.next(second); return answer(one ?? { detail: 'There is no record of that run.' }, one ? 200 : 404); }
    const mine = Object.values(this.runs).map(one => one.run).filter(one => one.source === first), open = mine.find(one => !one.over) ?? null;
    const newest = mine.filter(one => one.kind !== 'try' && one.state === 'finished' && one.over).at(-1);
    const way = newest && first !== 'all' && { back: newest.kind === 'load' ? { run: newest.id, loaded_at: newest.finished_at!, figures: newest.result!.would_change!, why_not: null } : null };
    // Putting figures back stops the night from reading it.
    if (newest?.kind === 'put_back' && !NOT_NIGHTLY.includes(first)) this.places[first] = { ...this.places[first], nightly: { on: false, changed_at: newest.finished_at, can_switch: true } };
    if (method === 'GET') return answer(place(first, { ...this.places[first], open, ...way, ...(mine.length && { last: mine.at(-1) }) }));
    if (method === 'PUT' && second === 'nightly') {
      const nightly = { on: body!.on!, changed_at: utc(this.now()), can_switch: true };
      this.places[first] = { ...this.places[first], nightly };
      return answer(nightly);
    }
    if (method !== 'POST') return answer({ detail: 'Refused' }, 403);
    if (open) return answer({ code: 'busy', text: 'Another load is still going.' }, 409);
    const given = run(first, { id: id(Object.keys(this.runs).length + 1), kind: body!.kind!, of: body!.of ?? null, file: body!.file ?? null, state: 'asked', asked_at: utc(this.now()),
      started_at: null, finished_at: null, over: false, record_url: null, result: null });
    if (first === 'all') Object.assign(given, whole(0, given));
    this.asked.push({ source: first, kind: body!.kind!, ...(body!.of && { of: body!.of }) });
    this.runs[given.id] = { run: given, steps: this.steps(given) };
    return answer(given, 202);
  }
}

/** For the fixtures that only ever read: nothing has been tried yet. */
export function runsFixture(path: string): Response {
  const [first] = path.replace('/admin/runs/', '').split('/');
  return first === 'run' ? respond({ detail: 'There is no record of that run.' }, 404) : respond(place(first));
}
