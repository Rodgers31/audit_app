import { reportHref } from '@/components/kit';
import type { PickedFinding } from '@/data/pages/audits';
import type { AuditFinding, AuditReportList } from '@/lib/api/auditRecords';

export type Reports = AuditReportList['reports'] | undefined;

/** A finding's key names its report and its PDF page: `oag:033e2aa26aa7:p35:42`. */
export function whereIsIt(key: string, reports: Reports, page?: number) {
  const [, id, at] = key.split(':');
  const report = reports?.find(item => item.key === id);
  const number = page ?? Number(at.slice(1));
  return { page: number, report, href: reportHref(report?.url, number) };
}

/** A finding picked by hand, as the small card reads one. */
export function asFinding(picked: PickedFinding, reports: Reports, year: string, scope: 'county' | 'national', office = picked.office): AuditFinding {
  const { page, report } = whereIsIt(picked.key, reports, picked.page);
  return {
    key: picked.key, level: picked.level, year, scope, county: null, group: null, account: null, office, heading: picked.title, text: picked.quote,
    plain: { title: picked.title, happened: '', second: null, answer: null, quote: picked.quote, amount_label: picked.label, parts: null },
    amount: picked.kes === null ? null : { kes: picked.kes, label: picked.label ?? '' }, raised_before: null,
    report: { title: report?.title ?? '', page, url: report?.url ?? null, url_absent_reason: report?.url_absent_reason ?? null, copy_url: null, size_mb: null },
  };
}
