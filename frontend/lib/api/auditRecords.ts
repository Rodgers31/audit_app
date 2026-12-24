/**
 * The Auditor-General's findings, verdicts and reports, by county and ministry.
 *
 * No answer here has a total of audit amounts, and none should be worked out
 * from it: one sum can be named in several findings.
 */
import { readRecord } from './records';
import { listOf, needsReason, number, object, oneOf, orNull, text, UnexpectedAnswer, yesNo, type Of, type Shape } from './shape';

const PATH = '/audit-records';

const level = oneOf('serious', 'warning', 'note');
const scope = oneOf('county', 'national');
const verdict = oneOf('clean', 'parts', 'wrong', 'unjudged');
/** `report_not_read_to_the_end`, `no_findings_read_for_this_year`, `no_checked_words_yet`, or one added later. A code, not words for a reader. */
const absentReason = orNull(text);

const LEVEL_COUNTS = { serious: number, warning: number, note: number, total: number };
const levelCounts = object(LEVEL_COUNTS);
const yearCounts = object({ year: text, ...LEVEL_COUNTS });
const verdictCounts = object({ clean: number, parts: number, wrong: number, unjudged: number, total: number });

/** Where a finding or verdict is printed. When `url` is null, show `url_absent_reason` as it is. */
const report = object({
  title: text, page: orNull(number), url: orNull(text), url_absent_reason: orNull(text),
  copy_url: orNull(text), size_mb: orNull(number),
});

const finding = object({
  key: text, level, year: text, scope, county: orNull(text), group: orNull(text),
  /** The national account's id. Null for a county. */
  account: orNull(text),
  office: text, heading: text, text,
  plain: orNull(object({
    title: text, happened: text,
    second: orNull(object({ label: oneOf('The rule', 'What the auditor concluded', 'Also in this finding'), text })),
    answer: orNull(text), quote: orNull(text), amount_label: orNull(text),
    parts: orNull(listOf(object({ label: text, kes: number, wrong: yesNo }))),
  })),
  amount: orNull(object({ kes: number, label: text })),
  /** Null means not known. Never say "new this year" for it. */
  raised_before: orNull(yesNo),
  report,
});

const findingsPage = object({
  scope, county: orNull(text), group: orNull(text), office: orNull(text), year: orNull(text), level: orNull(level),
  q: orNull(text), sort: oneOf('level', 'amount'), page: number, limit: number,
  total: orNull(number), pages: orNull(number),
  /** Every level, also when one level is asked for. */
  counts: orNull(levelCounts),
  findings: listOf(finding), absent_reason: absentReason,
});

const counts = object({
  scope, county: orNull(text), group: orNull(text), year: orNull(text), counts: orNull(levelCounts), years: listOf(yearCounts),
  places: listOf(object({ key: text, name: text, counts: levelCounts, years: listOf(yearCounts) })),
  absent_reason: absentReason,
});

const labels = object({ clean: text, parts: text, wrong: text, unjudged: text });
const VERDICT = { verdict: orNull(verdict), label: orNull(text), report };

const countyVerdicts = object({
  scope: oneOf('county'), labels,
  years: listOf(object({ year: text, counts: verdictCounts, basis: text })),
  places: listOf(object({ key: text, name: text, verdicts: listOf(object({ year: text, ...VERDICT })) })),
});

const kind = oneOf('office', 'project', 'other');
const nationalVerdicts = object({
  scope: oneOf('national'), labels, year: text, group: orNull(text),
  years: listOf(object({ year: text, counts: verdictCounts })),
  /** Only the newest year's accounts have an id, a kind, a group and a chapter page. */
  accounts: listOf(object({ id: orNull(text), name: text, kind: orNull(kind), group: orNull(text), chapter_page: orNull(number), ...VERDICT })),
});

const account = object({
  id: text, name: text, kind, ...VERDICT, chapter_page: orNull(number),
  /** Null when the report isn't read whole yet. The answer's `absent_reason` says so. */
  counts: orNull(levelCounts),
  /** Null when no amount is certain. */
  largest_finding: orNull(finding),
});

const ministries = object({
  year: text, years_held: listOf(text), verdicts: verdictCounts,
  groups: listOf(object({ slug: text, name: text, verdicts: verdictCounts, counts: orNull(levelCounts), offices: listOf(account) })),
  grouping_source: object({ publisher: text, title: text, published: text, sections: text, note: text }),
  absent_reason: absentReason,
});

const ministry = object({
  slug: text, name: text, year: text, verdicts: verdictCounts, counts: orNull(levelCounts), largest_finding: orNull(finding),
  offices: listOf(account), projects: listOf(account), others: listOf(account),
  not_yet_fixed: listOf(object({
    account: text, name: text, kind, report, count: orNull(number), count_absent_reason: orNull(text),
    /** `plain` is a person's short name for the heading. Null: show `title`, the auditor's own. */
    issues: listOf(object({ title: text, plain: orNull(text), raised_again: orNull(yesNo) })), text,
  })),
  absent_reason: absentReason,
});

const dailyWords = object({ day: text, year: text, county: orNull(finding), national: orNull(finding), absent_reason: absentReason });

const reportList = object({
  checked_on: text, publisher: text, site: text,
  reports: listOf(object({
    key: text, title: text, year: text, scope, kind: oneOf('executives', 'assemblies', 'national'), sha256: text, pages: number,
    size_bytes: number, size_mb: number, url: orNull(text), url_absent_reason: orNull(text), copy_url: orNull(text),
  })),
});

export type AuditFinding = Of<typeof finding>;
export type FindingLevel = Of<typeof level>;
export type AuditVerdict = Of<typeof verdict>;
export type LevelCounts = Of<typeof levelCounts>;
export type VerdictCounts = Of<typeof verdictCounts>;
export type FindingsPage = Of<typeof findingsPage>;
export type FindingCounts = Of<typeof counts>;
export type CountyVerdicts = Of<typeof countyVerdicts>;
export type NationalVerdicts = Of<typeof nationalVerdicts>;
export type AuditAccount = Of<typeof account>;
export type MinistryGroups = Of<typeof ministries>;
export type MinistryGroup = Of<typeof ministry>;
export type DailyWords = Of<typeof dailyWords>;
export type AuditReportList = Of<typeof reportList>;

/** For any answer with `counts` and `absent_reason`: a missing count must come with its reason. */
const counted = <T extends { counts: unknown; absent_reason: string | null }>(shape: Shape<T>): Shape<T> => (value, at) => {
  const answer = shape(value, at);
  needsReason(`${at}.counts`, answer.counts, answer.absent_reason);
  return answer;
};

const checkedPage: Shape<FindingsPage> = (value, at) => {
  const answer = counted(findingsPage)(value, at);
  needsReason(`${at}.total`, answer.total, answer.absent_reason);
  return answer;
};

export interface FindingsAsked {
  scope?: 'county' | 'national';
  /** Such as `tana-river` */
  county?: string;
  group?: string;
  /** `executive` or `assembly` for a county, or a national account's id */
  office?: string;
  /** The auditor's own label, `2024/25` */
  year?: string;
  level?: FindingLevel;
  /** Two letters or more */
  q?: string;
  sort?: 'level' | 'amount';
  page?: number;
  /** 20, and at most 50 */
  limit?: number;
}

export const getFindings = (asked: FindingsAsked = {}, signal?: AbortSignal) =>
  readRecord(`${PATH}/findings`, checkedPage, { ...asked }, signal);

/** One county, one ministry group or one national office, in one year. Never all of Kenya: that is thousands. */
export type FindingsPlace = { year: string } & (
  | { scope: 'county'; county: string; group?: undefined; office?: 'executive' | 'assembly' }
  | { scope: 'national'; group: string; county?: undefined; office?: string }
  | { scope: 'national'; office: string; county?: undefined; group?: string }
);

export interface EveryFinding {
  /** All of them, in the server's order: most serious first. Empty when `total` is null. */
  findings: AuditFinding[];
  total: number | null;
  counts: LevelCounts | null;
  absent_reason: string | null;
}

const MOST_AT_A_TIME = 50;
const MOST_OPEN = 3;

/**
 * Every finding for one place and year, for `FindingsList`, which counts what it is given.
 *
 * The first answer says how many there are. The rest are read three at a time.
 * If any page fails, or the pages don't add up to the total, the whole read
 * fails: part of a list would show a wrong count.
 */
export async function getEveryFinding(place: FindingsPlace, signal?: AbortSignal): Promise<EveryFinding> {
  const stop = new AbortController();
  const passOn = () => stop.abort();
  if (signal?.aborted) stop.abort();
  signal?.addEventListener('abort', passOn, { once: true });
  const read = (page: number) => getFindings({ ...place, page, limit: MOST_AT_A_TIME }, stop.signal);
  try {
    const first = await read(1);
    if (first.total === null) return { findings: [], total: null, counts: null, absent_reason: first.absent_reason };
    const pages: AuditFinding[][] = [first.findings];
    const last = Math.ceil(first.total / MOST_AT_A_TIME);
    let next = 2;
    const reader = async () => {
      while (next <= last && !stop.signal.aborted) {
        const page = next++;
        const answer = await read(page);
        if (answer.total !== first.total) throw new UnexpectedAnswer(`${PATH}/findings.total`, 'the same on every page');
        pages[page - 1] = answer.findings;
      }
    };
    await Promise.all(Array.from({ length: Math.min(MOST_OPEN, Math.max(0, last - 1)) }, reader));
    const findings = pages.flat();
    if (new Set(findings.map(item => item.key)).size !== first.total || findings.length !== first.total) {
      throw new UnexpectedAnswer(`${PATH}/findings`, 'every finding once');
    }
    return { findings, total: first.total, counts: first.counts, absent_reason: null };
  } catch (error) {
    // The other pages are no use now.
    stop.abort();
    throw error;
  } finally {
    signal?.removeEventListener('abort', passOn);
  }
}

export interface CountsAsked { scope?: 'county' | 'national'; county?: string; group?: string; year?: string }

/** How many findings, by place, year and level. Never how much money. */
export const getFindingCounts = (asked: CountsAsked = {}, signal?: AbortSignal) =>
  readRecord(`${PATH}/counts`, counted(counts), { ...asked }, signal);

export const getCountyVerdicts = (asked: { county?: string; year?: string } = {}, signal?: AbortSignal) =>
  readRecord(`${PATH}/verdicts`, countyVerdicts, { scope: 'county', ...asked }, signal);

export const getNationalVerdicts = (asked: { group?: string; year?: string } = {}, signal?: AbortSignal) =>
  readRecord(`${PATH}/verdicts`, nationalVerdicts, { scope: 'national', ...asked }, signal);

export const getMinistryGroups = (signal?: AbortSignal) => readRecord(`${PATH}/ministries`, (value, at) => {
  const answer = ministries(value, at);
  answer.groups.forEach((group, i) => needsReason(`${at}.groups[${i}].counts`, group.counts, answer.absent_reason));
  return answer;
}, undefined, signal);

export const getMinistryGroup = (group: string, signal?: AbortSignal) =>
  readRecord(`${PATH}/ministries/${encodeURIComponent(group)}`, counted(ministry), undefined, signal);

/** Home's words of the day. `county` and `national` can each be null alone. */
export const getDailyWords = (signal?: AbortSignal) => readRecord(`${PATH}/daily-words`, dailyWords, undefined, signal);

/** The reports our findings come from, and where each one opens. */
export const getAuditReportList = (signal?: AbortSignal) => readRecord('/audit-reports', reportList, undefined, signal);
