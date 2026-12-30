/** The 47 counties' real figures, for tests. The rest of each answer is taken from the sample of three counties. */
import { readFileSync } from 'fs';
import { join } from 'path';
import type { CountyVerdicts, FindingCounts } from '@/lib/api/auditRecords';
import type { CountiesBudget } from '@/lib/api/budgetRecords';

const read = (name: string) => JSON.parse(readFileSync(join(__dirname, '../__tests__/fixtures/records', `${name}.json`), 'utf8'));
type Counts = [serious: number, warning: number, note: number];
type Row = [id: string, name: string, given: number, spent: number, percent: number, page: number, bills: number | null, share: number | null, billsPage: number,
  people: number, each: number, verdict: string, verdictPage: number, since: Counts, newest: Counts];

const levels = ([serious, warning, note]: Counts) => ({ serious, warning, note, total: serious + warning + note });

export function allCounties(change: (rows: Row[]) => Row[] = rows => rows) {
  const rows = change(read('s7-all-counties') as Row[]);
  const sample = read('s3-counties-2025-26-cut-to-3-counties') as CountiesBudget;
  const budget = { ...sample, counties: rows.map(([id, name, given, spent, percent, page, bills, share, billsPage, people, each]) => {
    const like = sample.counties[0];
    return { ...like, id, name, notes: [],
      spending: { ...like.spending, given_kes: given, spent_kes: spent, not_spent_kes: given - spent, spent_pct: percent, source: { ...like.spending.source, page } },
      unpaid_bills: { ...like.unpaid_bills, total_kes: bills, share_of_budget_pct: share, absent_reason: bills === null ? `${name} did not report its unpaid bills for 30 June 2026.` : null, source: { ...like.unpaid_bills.source, page: billsPage } },
      people: { ...like.people, people, budget_per_person_kes: each } };
  }) } as CountiesBudget;
  const verdicts = { ...read('s2-verdicts-tana-river'), places: rows.map(row => ({ key: row[0], name: row[1], verdicts: [{ year: '2024/25', verdict: row[11], label: row[11],
    report: { title: 'County Executives, 2024/25', page: row[12], url: 'https://oagkenya.go.ke/report/view', url_absent_reason: null, copy_url: null, size_mb: 8 } }] })) } as CountyVerdicts;
  const counts = { scope: 'county', county: null, group: null, year: null, counts: { serious: 371, warning: 6656, note: 1078, total: 8105 }, years: [], absent_reason: null,
    places: rows.map(row => ({ key: row[0], name: row[1], counts: levels(row[13]), years: [{ year: '2024/25', ...levels(row[14]) }] })) } as unknown as FindingCounts;
  return { budget, verdicts, counts };
}
