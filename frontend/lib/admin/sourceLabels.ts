/** The name of each source, as every admin page shows it. */
export const sourceLabels: Record<string, string> = {
  counties_budget: 'County budgets', pending_bills: 'Unpaid bills', national_budget: 'National spending', stalled_projects: 'Stalled projects',
  audits: 'Auditor-General’s findings', fiscal_summary: 'Yearly budget totals', national_debt: 'Who Kenya owes', debt_timeline: 'Debt over the years',
  revenue_by_source: 'Taxes by type', economic_indicators: 'Prices and jobs', national_gdp: 'Size of the economy', imf_weo: 'Forecasts',
  population: 'Population', county_officials: 'Governors', learning_hub: 'Learn pages',
  // These three have a page too, but the night doesn't read them.
  county_borrowing: 'County borrowing', cra: 'Sharing of revenue', opendata: 'Economic Survey',
  // The names the run page knows its sites by.
  treasury: 'National Treasury',
  cob: 'Controller of Budget', oag: 'Auditor-General', knbs: 'Kenya National Bureau of Statistics', kra: 'Kenya Revenue Authority',
};
export function sourceLabel(domain: string) { return Object.hasOwn(sourceLabels, domain) ? sourceLabels[domain] : domain.replaceAll('_', ' '); }
