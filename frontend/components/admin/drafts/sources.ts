import type { GenerationCapability } from '@/lib/api/socialGeneration';

/** Each publisher, its name here, and which loads its switch covers. */
export const SOURCES = [
  { key: 'cob', name: 'Controller of Budget', what: 'Budgets and unpaid bills', domains: ['counties_budget', 'national_budget', 'pending_bills'] },
  { key: 'kra', name: 'Revenue Authority', what: 'Taxes', domains: ['revenue_by_source'] },
  { key: 'oag', name: 'Auditor-General', what: 'Findings and verdicts', domains: ['audits'] },
  { key: 'treasury', name: 'National Treasury', what: 'Debt and the budget', domains: ['national_debt', 'debt_timeline', 'fiscal_summary'] },
  { key: 'knbs', name: 'Bureau of Statistics', what: 'The yearly economic survey', domains: ['opendata'] },
  { key: 'cra', name: 'Commission on Revenue Allocation', what: 'How money is shared with the counties', domains: ['cra'] },
] as const;

/** Why the server refuses drafts from a source, in one sentence. */
const WHY: Record<string, string> = {
  report_date_authority_unavailable: 'Not yet: we don’t keep proof of the day its reports came out.',
  recommendation_date_authority_unavailable: 'Not yet: we don’t keep proof of the day its reports came out.',
  report_lineage_unavailable: 'Not yet: we can’t show which report each figure came from.',
};

/** What a source can give drafts about, or why it can't. */
export function ability(source: (typeof SOURCES)[number], capabilities: readonly GenerationCapability[]) {
  const mine = source.domains.flatMap(domain => capabilities.find(one => one.domain === domain) ?? []);
  const figures = mine.some(one => one.financial), reports = mine.some(one => one.reports);
  if (!figures && !reports) return { can: false as const, why: WHY[mine[0]?.reason ?? ''] ?? 'Not yet: nothing is set up to write drafts from it.' };
  return { can: true as const, note: figures ? source.what : 'Only when a new report comes out. Its figures can’t be used yet' };
}
