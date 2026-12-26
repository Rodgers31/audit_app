import { HydrationBoundary, QueryClient, dehydrate } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { prefetchRecordsToStore } from '@/lib/react-query/storedPage';
import { auditRecordQueries } from '@/lib/react-query/useAuditRecords';
import AuditsPage from './AuditsPage';

const title = 'What did the Auditor-General find?';
const description = 'Find what the Auditor-General questioned in your county or ministry, with the page of the report. Search every finding in the auditor’s own words.';

export const metadata: Metadata = {
  title, description,
  alternates: { canonical: '/audits' },
  openGraph: { title, description, url: '/audits', images: ['/og-image.png'] },
};

export const revalidate = 3600;
/** Long enough to wait out a server restart (lib/react-query/storedPage.ts). */
export const maxDuration = 60;

/** The findings to read start with two cards, which the browser asks for. Everything else arrives with the page. */
export default async function Page() {
  const client = new QueryClient();
  await prefetchRecordsToStore(client, [
    auditRecordQueries.countyVerdicts(), auditRecordQueries.counts({ scope: 'county' }), auditRecordQueries.nationalVerdicts(), auditRecordQueries.reports(),
  ]);
  return <HydrationBoundary state={dehydrate(client)}><AuditsPage /></HydrationBoundary>;
}
