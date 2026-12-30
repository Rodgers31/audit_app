import type { AuditFinding } from '@/lib/api/auditRecords';
import { SHORT_QUOTE } from './figures';

/**
 * Subjects the auditor writes about in more than one county. A finding belongs to a
 * subject by the auditor's own heading. Two headings cover several things, so for
 * those our plain title must name the subject as well.
 * In the order a reader is offered them.
 */
const SUBJECTS = [
  { id: 'unpaidBills', heading: /\bpayables?\b|pending bills?/i },
  { id: 'lawyers', heading: /\blegal (cost|fee|service|expen|depart|matter)|\blawyer|\badvocate/i, title: /\blegal\b|lawyer|court|advocate/i },
  { id: 'dump', heading: /heavy equipment|plant and machinery/i, title: /\bdump\b/i },
  { id: 'pay', heading: /employees? cost|compensation of employee|payroll|\bsalar(y|ies)\b|statutory deduction|pension/i },
  { id: 'cancelled', heading: /\bvoided\b/i },
  { id: 'owns', heading: /property, plant and equipment|\bassets?\b|land ownership|title deed/i },
  { id: 'projects', heading: /\bprojects?\b|construction|\bstalled\b/i },
  { id: 'travel', heading: /\btravel|subsistence/i },
] as const satisfies readonly { id: string; heading: RegExp; title?: RegExp }[];

export type Subject = typeof SUBJECTS[number]['id'];
export interface SharedSubject { id: Subject; findings: AuditFinding[] }

const MOST_SUBJECTS = 4;
const WEIGHT = { serious: 0, warning: 1, note: 2 } as const;

/** The finding that stands for a subject: the most serious, then a short quote before a long one, then the biggest amount. */
function best(findings: readonly AuditFinding[]): AuditFinding | null {
  return [...findings].sort((a, b) => WEIGHT[a.level] - WEIGHT[b.level]
    || Number(b.amount !== null) - Number(a.amount !== null)
    || Number(a.plain!.quote!.length > SHORT_QUOTE) - Number(b.plain!.quote!.length > SHORT_QUOTE)
    || (b.amount && a.amount ? b.amount.kes - a.amount.kes : 0))[0] ?? null;
}

/** Subjects every one of these counties has a finding about, with one finding each. Remarks are left out. */
export function sharedSubjects(counties: readonly (readonly AuditFinding[])[]): SharedSubject[] {
  return SUBJECTS.flatMap(subject => {
    const { id, heading } = subject;
    const title: RegExp | null = 'title' in subject ? subject.title : null;
    const found = counties.map(findings => best(findings.filter(item =>
      item.level !== 'note' && item.plain?.quote && heading.test(item.heading) && (!title || title.test(item.plain.title)))));
    return found.every(item => item !== null) ? [{ id, findings: found }] : [];
  }).slice(0, MOST_SUBJECTS);
}
