import { generationReasons, generationRefusalReasons } from '@/lib/socialGenerationReasons';

/** Runtime contracts for operational observations, including untrusted URLs. */
export const INGESTION_STATUSES = ['pending', 'running', 'completed', 'completed_with_errors', 'failed'] as const;
export interface IngestionJob {
  id: number; domain: string; status: string; dry_run: boolean;
  started_at: string | null; finished_at: string | null; duration_seconds: number | null;
  items_processed: number; items_created: number; items_updated: number;
  errors: string[]; error_count: number; metadata: Record<string, unknown>;
  diagnostics_redacted: boolean; created_at: string | null;
  knbsCheck?: KnbsCheck;
}
export interface IngestionJobList { jobs: IngestionJob[]; total: number; page: number; page_size: number; has_more: boolean }
export const KNBS_REVIEW_REASONS = {
  same_url_changed_bytes: 'The published file changed at the same URL.',
  unreviewed_identity: 'The report or workbook identity requires review.',
  workbook_period: 'The workbook URL and report period differ.',
  unsupported_contract: 'The workbook did not meet the supported extraction contract.',
};
export const KNBS_CHECK_STATUSES = {
  accepted: 'Source extraction accepted',
  preview: 'Dry-run preview',
  quarantined: 'Edition quarantined for review',
  not_checked: 'Source check did not start',
  failed: 'Source check failed',
  ingestion_failed: 'Source checked · ingestion failed',
};
export type KnbsCheck = {
  status: keyof typeof KNBS_CHECK_STATUSES;
  checkedAt: string | null;
  lastAccepted: { reportYear: number; extractionId: number } | null;
  reviewReason: keyof typeof KNBS_REVIEW_REASONS | null;
};
function parseKnbsCheck(raw: unknown): KnbsCheck | null {
  try {
    const data = record(raw);
    const status = text(data.status) as KnbsCheck['status'];
    if (!Object.hasOwn(KNBS_CHECK_STATUSES, status)) return null;
    const checkedAt = data.checked_at === null ? null : date(data.checked_at);
    if (status === 'not_checked' ? checkedAt !== null : checkedAt === null || !/(?:Z|[+-]\d{2}:\d{2})$/.test(checkedAt)) return null;
    const edition = data.last_accepted === null ? null : record(data.last_accepted);
    const lastAccepted = edition === null ? null : {
      reportYear: integer(edition.report_year, 2026, 2099),
      extractionId: integer(edition.extraction_id, 1, 2147483647),
    };
    if (status === 'accepted' && lastAccepted === null) return null;
    const reviewReason = data.review_reason === null ? null :
      text(data.review_reason) as KnbsCheck['reviewReason'];
    if (status === 'quarantined' ? reviewReason === null || !Object.hasOwn(KNBS_REVIEW_REASONS, reviewReason)
      : reviewReason !== null) return null;
    return { status, checkedAt, lastAccepted, reviewReason };
  } catch {
    return null;
  }
}
export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Unsupported operations response');
  return value as Record<string, unknown>;
}
export function integer(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) throw new Error('Invalid operations number');
  return value;
}
export function text(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Invalid operations text');
  return value;
}
export function date(value: unknown): string {
  const raw = text(value);
  const components = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-](\d{2}):(\d{2}))?$/.exec(raw);
  if (!components) throw new Error('Invalid operations date');
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, offsetHour, offsetMinute] = components;
  const year = Number(yearText), month = Number(monthText), day = Number(dayText);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  // Date.parse normalizes nonexistent dates and 24:00; reject those components
  // before accepting an instant. Match the API's second precision and offsets.
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > days[month - 1] ||
      Number(hourText) > 23 || Number(minuteText) > 59 || Number(secondText) > 59 ||
      (offsetHour !== undefined && (Number(offsetHour) > 23 || Number(offsetMinute) > 59)) ||
      !Number.isFinite(Date.parse(raw))) throw new Error('Invalid operations date');
  return raw;
}

/** Only ingestion's legacy offset-free fields have the documented UTC contract. */
export function jobTimestamp(value: unknown): string | null {
  if (value === null) return null;
  const raw = text(value);
  return date(/(?:Z|[+-]\d{2}:\d{2})$/.test(raw) ? raw : raw + 'Z');
}

function displayInstant(value: string | null | undefined): Date | null {
  try {
    const normalized = jobTimestamp(value);
    return normalized === null ? null : new Date(normalized);
  } catch {
    return null;
  }
}

export function ingestionAge(value: string | null | undefined, now = Date.now()): string {
  const instant = displayInstant(value);
  if (instant === null || !Number.isFinite(now)) return '—';
  const difference = now - instant.getTime();
  const minutes = Math.floor(Math.abs(difference) / 60_000);
  if (minutes < 1) return 'just now';
  const amount = minutes < 60 ? `${minutes}m` : minutes < 1440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`;
  return difference < 0 ? `in ${amount}` : `${amount} ago`;
}

export function formatIngestionTime(value: string | null | undefined, timeZone?: string): string {
  const instant = displayInstant(value);
  if (instant === null) return '—';
  return instant.toLocaleString(undefined, {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit',
    minute: '2-digit', timeZoneName: 'short', ...(timeZone ? { timeZone } : {}),
  });
}
export function boolean(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('Invalid operations flag');
  return value;
}
export function parseGenerationOutcome(raw: unknown): Record<string, unknown> {
  const v = record(raw);
  const states = ['disabled', 'completed', 'unavailable', 'failed'];
  const keys = ['processed', 'drafts_created', 'baselines', 'unchanged', 'refused'];
  const state = text(v.state);
  if (!states.includes(state)) throw new Error('Invalid generation state');
  const uncertain = boolean(v.execution_unverified);
  const result: Record<string, unknown> = { state, execution_unverified: uncertain };
  for (const key of keys) {
    if (uncertain) {
      if (v[key] !== null || !['failed', 'unavailable'].includes(state)) throw new Error('Invalid uncertain generation outcome');
      result[key] = null;
    } else result[key] = integer(v[key], 0, 1000);
  }
  if (!uncertain && (Number(v.drafts_created) + Number(v.baselines) + Number(v.unchanged) + Number(v.refused) !== v.processed || state === 'completed' && v.refused !== 0)) throw new Error('Incoherent generation outcome');
  if (v.confirmed !== undefined) {
    const confirmed = record(v.confirmed);
    if (!uncertain || Object.keys(confirmed).length !== keys.length || keys.some(key => !Object.hasOwn(confirmed,key))) throw new Error('Invalid confirmed progress');
    const counts = Object.fromEntries(keys.map(key => [key, integer(confirmed[key],0,1000)]));
    if (counts.drafts_created + counts.baselines + counts.unchanged + counts.refused !== counts.processed) throw new Error('Invalid confirmed progress');
    result.confirmed = counts;
  }
  if (typeof v.reason === 'string'  && Object.hasOwn(generationReasons, v.reason)) result.reason = v.reason;
  if (v.refusal_reasons !== undefined) {
    const reasons = record(v.refusal_reasons);
    const refused = uncertain ? (result.confirmed as Record<string, number> | undefined)?.refused : v.refused;
    if (refused === undefined || Object.keys(reasons).length > generationRefusalReasons.size || Object.keys(reasons).some(key => !generationRefusalReasons.has(key)) ||
        Object.values(reasons).reduce<number>((sum, count) => sum + integer(count, 1, 1000), 0) !== refused) throw new Error('Invalid refusal counts');
    result.refusal_reasons = Object.fromEntries(Object.entries(reasons).map(([key, count]) => [key, integer(count, 1, 1000)]));
  }
  return result;
}
export type ReceiptRetention = {state: 'unverified'} | {
  state: 'confirmed' | 'missing_bytes' | 'not_observed';
  observed: number; retained: number; missing: number; recovered: number; retry_requests: number;
};
export function parseReceiptRetention(raw: unknown): ReceiptRetention {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {state: 'unverified'};
  const v = raw as Record<string, unknown>;
  const keys = ['observed', 'retained', 'missing', 'recovered', 'retry_requests'] as const;
  if (Object.keys(v).length !== 6 || keys.some(k => typeof v[k] !== 'number' || !Number.isInteger(v[k]) || (v[k] as number) < 0 || (v[k] as number) > 1000000)) return {state: 'unverified'};
  const counts = Object.fromEntries(keys.map(k => [k, v[k]])) as Record<typeof keys[number], number>;
  const state = counts.missing ? 'missing_bytes' : counts.observed ? 'confirmed' : 'not_observed';
  if (v.state !== state || counts.observed !== counts.retained + counts.missing || counts.recovered > Math.min(counts.retained, counts.retry_requests) || (counts.retry_requests && !counts.missing && !counts.recovered) || (!counts.observed && counts.retry_requests)) return {state: 'unverified'};
  return {state, ...counts};
}
export function parseIngestionJob(raw: unknown): IngestionJob {
  const v = record(raw);
  const status = text(v.status);
  if (!INGESTION_STATUSES.includes(status as typeof INGESTION_STATUSES[number])) throw new Error('Unknown job status');
  const domain = text(v.domain);
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(domain)) throw new Error('Invalid job domain');
  if (!Array.isArray(v.errors) || v.errors.some(e => typeof e !== 'string')) throw new Error('Invalid diagnostics');
  const duration = v.duration_seconds;
  if (duration !== null && (typeof duration !== 'number' || !Number.isFinite(duration) || duration < 0)) throw new Error('Invalid duration');
  const errorCount = integer(v.error_count);
  if ((errorCount > 0) !== (v.errors.length > 0) || v.diagnostics_redacted !== true) throw new Error('Unsupported diagnostics contract');
  const meta = record(v.metadata);
  // Only display fields from the server's operational allowlist.
  const metadata: Record<string, unknown> = {};
  if (typeof meta.source_mode === 'string' && ['live', 'fixture', 'unknown', 'unavailable', 'stale', 'refused'].includes(meta.source_mode)) metadata.source_mode = meta.source_mode;
  for (const key of ['manual_trigger', 'dropped_by_global_budget', 'dry_run']) if (typeof meta[key] === 'boolean') metadata[key] = meta[key];
  if (typeof meta.since === 'string') metadata.since = date(meta.since);
  if ('post_commit_generation' in meta) metadata.post_commit_generation = parseGenerationOutcome(meta.post_commit_generation);
  if ('post_commit_report_generation' in meta) metadata.post_commit_report_generation = parseGenerationOutcome(meta.post_commit_report_generation);
  if ('receipt_retention' in meta) metadata.receipt_retention = parseReceiptRetention(meta.receipt_retention);
  const dryRun = boolean(v.dry_run);
  const parsedCheck = domain === 'opendata' ? parseKnbsCheck(meta.knbs_check) : null;
  const knbsCheck = parsedCheck && (
    (parsedCheck.status === 'failed' || parsedCheck.status === 'not_checked' || parsedCheck.status === 'ingestion_failed') && status === 'failed' ||
    parsedCheck.status === 'quarantined' && status === 'completed_with_errors' ||
    parsedCheck.status === 'preview' && status === 'completed' && dryRun ||
    parsedCheck.status === 'accepted' && status === 'completed' && !dryRun
  ) ? parsedCheck : null;
  return { id: integer(v.id,1,2147483647), domain, status, dry_run:dryRun,
    started_at:jobTimestamp(v.started_at), finished_at:jobTimestamp(v.finished_at),
    duration_seconds:duration as number | null, items_processed:integer(v.items_processed),
    items_created:integer(v.items_created), items_updated:integer(v.items_updated),
    errors:errorCount ? ['Diagnostic withheld; inspect the dedicated runner logs.'] : [],
    error_count:errorCount, diagnostics_redacted:true, metadata, created_at:jobTimestamp(v.created_at),
    ...(knbsCheck && {knbsCheck}) };
}
export function parseIngestionList(raw: unknown, expected: { page:number; page_size:number }): IngestionJobList {
  const v = record(raw);
  const total = integer(v.total), page = integer(v.page,1,10000), page_size = integer(v.page_size,1,100);
  if (!Array.isArray(v.jobs) || page !== expected.page || page_size !== expected.page_size) throw new Error('Mismatched job page');
  const jobs = v.jobs.map(parseIngestionJob);
  const has_more = boolean(v.has_more);
  if (jobs.length !== Math.min(page_size,Math.max(0,total-(page-1)*page_size)) ||
      new Set(jobs.map(j => j.id)).size !== jobs.length || has_more !== (page*page_size<total)) throw new Error('Inconsistent job page');
  return {jobs,total,page,page_size,has_more};
}
export function ingestionFilters(params: URLSearchParams) {
  const bounded = (key: string, fallback: number, max: number) => {
    const raw = params.get(key);
    return raw !== null && /^\d+$/.test(raw) && Number(raw)>=1 && Number(raw)<=max ? Number(raw) : fallback;
  };
  const rawDomain=params.get('domain') ?? '', rawStatus=params.get('status') ?? '';
  const domain=/^[a-zA-Z0-9_-]{0,100}$/.test(rawDomain) ? rawDomain : '';
  const status=INGESTION_STATUSES.includes(rawStatus.toLowerCase() as typeof INGESTION_STATUSES[number]) ? rawStatus.toLowerCase() : '';
  const days=bounded('days',7,365), page=bounded('page',1,10000);
  const canonical=new URLSearchParams();
  if(domain) canonical.set('domain',domain);
  if(status) canonical.set('status',status);
  if(days!==7) canonical.set('days',String(days));
  if(page!==1) canonical.set('page',String(page));
  return {domain,status,days,page,canonical};
}
export function activeJob(job: IngestionJob) { return job.status === 'pending' || job.status === 'running'; }
