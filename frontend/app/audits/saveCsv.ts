import type { AuditFinding } from '@/lib/api/auditRecords';

const cell = (value: string | number | null | undefined) => {
  const text = String(value ?? '');
  // A spreadsheet would run a cell that starts like a formula.
  const safe = typeof value === 'string' && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

type Row = readonly (string | number | null | undefined)[];
export const csv = (columns: readonly string[], rows: readonly Row[]) => [columns, ...rows].map(row => row.map(cell).join(',')).join('\r\n');

const COLUMNS = ['Year', 'County or office', 'How serious', 'Finding', 'Heading in the report', 'Amount (KES)', 'What the amount is', 'Auditor’s words', 'Report', 'PDF page', 'Report address'];

const findingRows = (findings: readonly AuditFinding[]): Row[] =>
  findings.map(({ year, office, county, level, plain, heading, amount, text, report }) => [
    year, county && !office.toLowerCase().includes(county.replace(/-/g, ' ')) ? `${county}: ${office}` : office, level, plain?.title, heading, amount?.kes, plain?.amount_label ?? amount?.label, text,
    report.title, report.page, report.url ?? report.url_absent_reason,
  ]);

/** Saves a table as a file a spreadsheet opens. */
export function saveTable(name: string, columns: readonly string[], rows: readonly Row[]) {
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv(columns, rows)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `auditgava-${name}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const saveFindings = (name: string, findings: readonly AuditFinding[]) => saveTable(name, COLUMNS, findingRows(findings));
