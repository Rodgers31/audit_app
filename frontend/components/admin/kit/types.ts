/** What the server promises the admin pages. Anything it can't tell is `null`, never 0 and never `false`. */

export interface Reason { code: string; text: string }

/* ── A night: GET /api/v1/admin/nights and /nights/{night} ── */

export type NightState = 'loaded' | 'partly' | 'failed' | 'not_started' | 'running' | 'due';
export type SourceState = 'loaded' | 'no_answer' | 'failed' | 'cut_off' | 'not_started' | 'switched_off';

export interface NightSource {
  source: string;
  /** `null` while the night is still going and this one is not done */
  state: SourceState | null;
  started_at: string | null;
  finished_at: string | null;
  minutes: number | null;
  reason: Reason | null;
  job_id: number | null;
}

export interface Night {
  /** The UTC date the load was due. Show `due_at` in the reader's own time instead. */
  night: string;
  due_at: string;
  state: NightState;
  /** The first source read */
  started_at: string | null;
  /** The last source read */
  finished_at: string | null;
  /** The end of the whole run: the checks and the refresh come after the last source */
  run_finished_at: string | null;
  /** Without the ones the owner switched off. They are in `sources` too, as `switched_off`. */
  sources_total: number;
  sources_loaded: number;
  checks: { state: 'passed' | 'failed' | 'not_run'; total: number | null } | null;
  pages_refreshed: boolean | null;
  reason: Reason | null;
  record_url: string | null;
  github: 'ok' | 'unreadable';
  github_asked_at: string | null;
  sources: NightSource[];
}

export interface Nights {
  /** Newest first */
  nights: Night[];
  next_due_at: string;
  github: 'ok' | 'unreadable';
  github_asked_at: string | null;
}

/* ── What waits for the owner: GET /api/v1/admin/waiting ── */

/** A part that could not be read is `null`. The rest still answers. */
export interface Waiting {
  posts_to_check: { count: number; oldest_at: string | null } | null;
  findings_held_back: { count: number } | null;
  /** Ready, couldn't be read, or kept from us by their site. The same count on the tab, on Today and in the morning email. */
  new_reports: { count: number } | null;
  mistakes: { on: boolean; count: number | null } | null;
  github: { state: 'ok' | 'locked' | 'unreadable'; url: string | null; asked_at: string | null } | null;
}

/* ── A figure for a post: GET /api/v1/admin/post-figures (card 4) ── */

export type PictureStyle = 'big' | 'note' | 'receipt' | 'stamp' | 'bar';

/** One line of a receipt, or one share of a whole. */
export interface PicturePart {
  label: string;
  /** As it is printed on the picture, such as "36B" or "72" */
  value: string;
  /** Its size next to the other parts. Needed by `note`, `stamp` and `bar`. */
  amount?: number | null;
}

export interface FigurePicture {
  style: PictureStyle;
  top: string;
  big: string;
  bottom: string;
  parts: PicturePart[];
  /** Left out, a stamp is good news and the rest is bad news */
  tone?: 'good' | 'bad';
  /** The pile of bills under a big number. Only for money that is owed in bills. */
  art?: 'bills' | null;
}

export interface PostFigure {
  key: string;
  group: 'counties' | 'audits' | 'debt' | 'budget';
  sentence: string;
  words: string;
  hashtags: string[];
  page_url: string;
  picture: FigurePicture;
  source: { label: string; page: number | null; url: string };
  proof: { shown: string; printed: string; unit: string | null; table: string | null; row: string | null; quote: string | null };
  /** The publisher calls it an early figure */
  early: boolean;
}
