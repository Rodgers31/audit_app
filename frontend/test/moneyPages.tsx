/** Draws the Budget and Debt pages from the answers the server really sent, kept in `__tests__/fixtures/records`. */
import { readFileSync } from 'fs';
import { join } from 'path';
import { useSyncExternalStore, type ReactNode } from 'react';
import { render } from '@testing-library/react';
import { HydrationBoundary, QueryClient, QueryClientProvider, type DehydratedState } from '@tanstack/react-query';
import { LangProvider } from '@/lib/i18n/LangProvider';

export const sample = (name: string) => JSON.parse(readFileSync(join(process.cwd(), '__tests__/fixtures/records', `${name}.json`), 'utf8'));

/** Three rows as `/debt/loans` sends them, with the parts the page reads. */
export const LOANS = {
  total_outstanding: 2_300_000_000_000,
  loans: [
    { id: 1, lender: 'Bilateral (Japan)', lender_type: 'external_bilateral', outstanding_numeric: 150_540_000_000, issue_date: '2025-12-31', annual_service_cost: 588_800_000, annual_service_basis: 'published', annual_service_label: 'Interest paid, 2025', annual_service_source: { url: 'https://api.worldbank.org/v2/interest' }, qualifications: { outstanding: { publisher: 'World Bank', source_url: 'https://api.worldbank.org/v2/debt' } } },
    { id: 2, lender: 'Domestic Treasury Bonds', lender_type: 'domestic_bonds', outstanding_numeric: 2_149_460_000_000, reporting_date: '2026-06-30', annual_service_cost: 90, annual_service_basis: 'modelled', qualifications: { outstanding: { publisher: 'Central Bank of Kenya', source_url: 'https://www.centralbank.go.ke/bulletin.pdf', locator: { page: 57 } } } },
    { id: 3, lender: 'Commercial banks (Italy)', lender_type: 'external_commercial', outstanding_numeric: null, issue_date: '2025-12-31' },
  ],
};

export const ANSWERS: Record<string, unknown> = {
  '/fiscal/years': sample('s4-fiscal-years'),
  ...Object.fromEntries(['2023-24', '2025-26', '2026-27'].map(year => [`/fiscal/years/${year}`, sample(`s4-fiscal-${year}`)])),
  '/budget-records/periods': sample('s3-periods'),
  '/budget-records/national?year=2024-25': sample('s3-national-2024-25'),
  '/budget-records/national?year=2025-26': sample('s3-national-2025-26'),
  '/budget-records/national?year=2026-27&part=first-3-months': sample('s3-national-2026-27-first-3-months'),
  '/budget-records/counties?year=2025-26': sample('s3-counties-2025-26-cut-to-3-counties'),
  '/debt/records': sample('s4-debt-records'),
  ...Object.fromEntries(['lenders', 'payments', 'bonds', 'history'].map(part => [`/debt/records/${part}`, sample(`s4-debt-${part}`)])),
  '/debt/loans': LOANS,
};

/** Answers as the server does. A path in `broken` fails until it is taken out of the set. */
export function answering(broken: ReadonlySet<string> = new Set(), answers = ANSWERS) {
  return (url: string) => broken.has(url) || !(url in answers)
    ? Promise.reject(new Error(`No answer for ${url}`)) : Promise.resolve({ data: JSON.parse(JSON.stringify(answers[url])) });
}

/** `useSearchParams` as Next gives it: it follows changes the page makes to its own address. */
const listeners = new Set<() => void>();
export function useLiveAddress() {
  const search = useSyncExternalStore(listen => { listeners.add(listen); return () => { listeners.delete(listen); }; }, () => window.location.search, () => '');
  return new URLSearchParams(search);
}
for (const how of ['pushState', 'replaceState'] as const) {
  const real = window.history[how].bind(window.history);
  window.history[how] = (...change) => { real(...change); listeners.forEach(tell => tell()); };
}

export function show(page: ReactNode, state?: DehydratedState) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { client, ...render(<QueryClientProvider client={client}><LangProvider><HydrationBoundary state={state}>{page}</HydrationBoundary></LangProvider></QueryClientProvider>) };
}
