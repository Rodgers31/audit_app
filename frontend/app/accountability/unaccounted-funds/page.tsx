import { HydrationBoundary, QueryClient, dehydrate } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { prefetchRecordsToStore } from '@/lib/react-query/storedPage';
import { auditRecordQueries } from '@/lib/react-query/useAuditRecords';
import UnaccountedPage from './UnaccountedPage';

const title = 'Money not accounted for';
const description = 'What the money was for, who had it, and which papers the Auditor-General was not shown, with the page of each report.';

export const metadata: Metadata = {
  title, description,
  alternates: { canonical: '/accountability/unaccounted-funds' },
  openGraph: { title, description, url: '/accountability/unaccounted-funds', images: ['/og-image.png'] },
};

export const revalidate = 3600;
/** Long enough to wait out a server restart (lib/react-query/storedPage.ts). */
export const maxDuration = 60;

export default async function Page() {
  const client = new QueryClient();
  await prefetchRecordsToStore(client, [auditRecordQueries.reports()]);
  return <HydrationBoundary state={dehydrate(client)}><UnaccountedPage /></HydrationBoundary>;
}
