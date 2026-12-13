import type { DebtTimelineEntry } from '@/lib/api/debt';

/** Synthetic stock observations with the public timeline receipt shape. */
export function stockRow(year: number, month: string, total: number): DebtTimelineEntry {
  const asOf = `${year}-${month}`;
  return {
    year, unit: 'KES', total, external: null, domestic: null, gdp: null, gdp_ratio: null,
    period: { stock_as_of_month: asOf, gdp_calendar_year: year, year_end_stock: month === '12',
      publication_date: null, vintage_date: null },
    qualifications: { total: {
      status: 'verified', reason: 'retained_source_and_observation_matched', source_kind: 'pdf',
      value_checked: true, document_bytes_checked: true, source_document_id: year, receipt_id: year,
      digest: 'a'.repeat(64), source_url: `https://www.centralbank.go.ke/synthetic-stock-${year}.pdf`,
      publisher: 'Central Bank of Kenya', locator: { page: 56, table: '4.1.3', cell: `${asOf} / total` },
      identity: { measure: 'total', entity_id: null, geography: 'KEN', period: String(year), unit: 'KES',
        basis: 'actual', dimensions: {} },
    } },
  };
}
