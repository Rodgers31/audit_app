import type { AddedFile, Reports } from '@/lib/admin/reports';
import type { Run } from '@/lib/admin/runs';
import { found, MadeUpRuns } from './runs';

/** Made-up answers for adding a report, in the shapes of backend/services/handed_in_reports.py. Nothing here is a real store. */
export const COUNTY = 'https://cob.go.ke/download/county-governments-budget-implementation-review-report-for-the-first-nine-months-of-fy-2025-26/?wpdmdl=16378';
const NATIONAL_PAGE = 'https://cob.go.ke/reports/national-government-budget-implementation-review-reports/';
const COUNTY_PAGE = 'https://cob.go.ke/reports/consolidated-county-budget-implementation-review-reports/';
/** The fingerprint of `%PDF-wanted`, so a test can hand in the very file we wait for. */
export const WANTED = ['64e48d003bf04548acf0728180968145f3748b29181e2e093230f5822cd25ffb', '7361a3bc5d3fbabc0abc175dc5a6a898eb1a54b318482b5fa984b7abb2b550e4'];
export const waitingFor = (...have: boolean[]): Reports['waiting'] => [['2024/25', ''], ['2025/26', 'Q1']].map(([year, part], i) => (
  { wanted: WANTED[i], source: null, year, part: part as '' | 'Q1', page: NATIONAL_PAGE, missed: null, ready: true, have: !!have[i] }));
export const missing = (source: string, ready: boolean, missed = 4): Reports['waiting'][number] => ({ wanted: null, source, year: null, part: null, page: COUNTY_PAGE, missed, ready, have: false });
export const reports = (more: Partial<Reports> = {}): Reports => ({
  why_not: null, most_bytes: 64 * 1024 * 1024, waiting: waitingFor(), files: [], switched_off: [],
  uses: [{ source: 'stalled_projects', full_year: null, ready: true }, { source: 'counties_budget', full_year: true, ready: false }, { source: 'pending_bills', full_year: true, ready: false },
    { source: 'national_budget', full_year: false, ready: true }, { source: 'national_budget', full_year: true, ready: false }], ...more,
});
export const added = (more: Partial<AddedFile> = {}): AddedFile => ({
  id: '00000000-0000-4000-8000-0000000000aa', sha256: 'a'.repeat(64), bytes: 49_758_224, address: COUNTY, state: 'here', reason: null, asked_at: '2027-01-01T15:38:00Z',
  kind: 'county', year: '2025/26', part: '9M', wanted: false, uses: [{ source: 'stalled_projects', ready: true, loaded: false }], run: null, ...more,
});
/** What a check of a handed-in county report found. */
export const checked = (more: Partial<Run> = {}, tables: { checked: number; match: number } | null = { checked: 20, match: 20 }): Run => {
  const run = found('stalled_projects', { file: 'a'.repeat(64), ...more });
  return { ...run, result: run.result && { ...run.result, handed_in: { year: '2025/26', part: '9M', tables } } };
};

type Answer = { status: number; data: unknown };
const no = (code: string, text: string, status = 409): Answer => ({ status, data: { code, text } });

/** The server's side of it, with a made-up store: the file is there once `put` was called. */
export class MadeUpReports {
  state = reports();
  /** What was asked, without the reads */
  asked: string[] = [];
  /** The next answer to this question, in place of the usual one */
  refuse: Record<string, Answer | undefined> = {};
  sent = false;
  constructor(public runs: MadeUpRuns, public upload = 'https://store.invalid/one') {}

  ask(method: string, path: string, body?: { sha256?: string; bytes?: number; address?: string }): Answer {
    const [id, what] = path.replace(/^\/admin\/reports\/?/, '').split('/');
    if (method === 'GET') return { status: 200, data: this.state };
    this.asked.push(what ?? 'ask');
    const said = this.refuse[what ?? 'ask'];
    if (said) { delete this.refuse[what ?? 'ask']; return said; }
    if (!id) {
      const wanted = this.state.waiting.find(one => one.wanted === body!.sha256);
      if (!wanted && !body!.address?.startsWith('https://cob.go.ke/download/')) return no('not_their_address', 'That isn’t a report’s own address on the Controller of Budget’s site. It starts with https://cob.go.ke/download/ and ends with wpdmdl= and a number.');
      const file = added({ sha256: body!.sha256, bytes: body!.bytes, state: 'asked', ...(wanted && { wanted: true, uses: [], kind: 'national', year: wanted.year!, part: wanted.part! }) });
      this.state = { ...this.state, files: [file, ...this.state.files] };
      return { status: 201, data: { file, upload: { url: this.upload, headers: { 'Content-Type': 'application/pdf', 'If-None-Match': '*' }, until: '2027-01-01T15:50:00Z' } } };
    }
    const file = this.state.files.find(one => one.id === id);
    if (!file) return { status: 404, data: { detail: 'There is no record of that report.' } };
    if (what === 'throw-away') {
      this.state = { ...this.state, files: this.state.files.filter(one => one !== file) };
      return { status: 200, data: { ...file, state: 'gone' } };
    }
    if (!this.sent) return no('not_here_yet', 'The file hasn’t arrived yet.');
    const here = { ...file, state: 'here' as const };
    this.state = { ...this.state, files: this.state.files.map(one => one === file ? here : one), waiting: this.state.waiting.map(one => one.wanted === file.sha256 ? { ...one, have: true } : one) };
    return { status: 200, data: here };
  }

  /** The run was asked for or moved on, so the file says so too. */
  follow(run: Run) {
    this.state = { ...this.state, files: this.state.files.map(file => file.sha256 !== run.file ? file : {
      ...file, run: { id: run.id, source: run.source }, uses: file.uses.map(use => use.source === run.source && run.kind === 'load' && run.state === 'finished' ? { ...use, loaded: true } : use) }) };
  }
}
