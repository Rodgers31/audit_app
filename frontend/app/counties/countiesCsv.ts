import type { CountiesBudget } from '@/lib/api/budgetRecords';
import type { CountyFigures } from '@/lib/counties/figures';
import { FIRST_AUDIT_YEAR } from '@/lib/years';

const cell = (value: string | number | null | undefined) => `"${String(value ?? '').replaceAll('"', '""')}"`;

/** Every county and all four questions, in whole shillings, with where each figure comes from. A figure no report gives is left empty. */
export function countiesCsv(rows: readonly CountyFigures[], budget: CountiesBudget | undefined, auditYear: string): string {
  const year = budget?.period.label ?? '';
  const billsDate = budget?.all_counties.unpaid_bills.source.as_of ?? '';
  const lines: (string | number | null | undefined)[][] = [[
    'County', `Auditor-General's verdict, ${auditYear}`, 'Verdict page', `Serious findings since ${FIRST_AUDIT_YEAR}`, `Warnings since ${FIRST_AUDIT_YEAR}`, `Notes since ${FIRST_AUDIT_YEAR}`,
    `Given, ${year} (KES)`, `Spent, ${year} (KES)`, 'Spent (% of budget)', 'Spending source', `Unpaid bills on ${billsDate} (KES)`, 'Unpaid bills (% of budget)', 'Unpaid bills source', 'Why there is no unpaid bills figure',
    'People, 2019 census', 'Budget per person (KES)',
  ]];
  const VERDICT = { clean: 'Clean', parts: 'Problems in parts', wrong: 'Accounts are wrong', unjudged: 'Could not be judged' };
  for (const { name, verdict, findings, money } of [...rows].sort((a, b) => a.name.localeCompare(b.name))) {
    lines.push([
      name, verdict && VERDICT[verdict.is], verdict?.report.page, findings?.serious, findings?.warning, findings?.note,
      money?.spending.given_kes, money?.spending.spent_kes, money?.spending.spent_pct, money?.spending.source.link,
      money?.unpaid_bills.total_kes, money?.unpaid_bills.share_of_budget_pct, money?.unpaid_bills.source.link, money?.unpaid_bills.absent_reason,
      money?.people.people, money?.people.budget_per_person_kes,
    ]);
  }
  return lines.map(line => line.map(cell).join(',')).join('\r\n');
}
