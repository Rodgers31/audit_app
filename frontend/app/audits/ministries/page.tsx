import { HydrationBoundary, QueryClient, dehydrate } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { prefetchRecordsToStore } from '@/lib/react-query/storedPage';
import { auditRecordQueries } from '@/lib/react-query/useAuditRecords';
import MinistriesPage from './MinistriesPage';

const title = 'What went wrong in each ministry?';
const description = 'The Auditor-General’s verdict on every national account, and the biggest amount questioned in each ministry, with the page of the report.';

export const metadata: Metadata = {
  title, description,
  alternates: { canonical: '/audits/ministries' },
  openGraph: { title, description, url: '/audits/ministries', images: ['/og-image.png'] },
};

export const revalidate = 3600;
/** Long enough to wait out a server restart (lib/react-query/storedPage.ts). */
export const maxDuration = 60;

export default async function Page() {
  const client = new QueryClient();
  await prefetchRecordsToStore(client, [auditRecordQueries.ministries()]);
  return <HydrationBoundary state={dehydrate(client)}><MinistriesPage /></HydrationBoundary>;
}
