import { HydrationBoundary, QueryClient, dehydrate } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { prefetchRecords } from '@/lib/react-query/recordsQuery';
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

export default async function Page() {
  const client = new QueryClient();
  await prefetchRecords(client, [auditRecordQueries.ministries()]);
  return <HydrationBoundary state={dehydrate(client)}><MinistriesPage /></HydrationBoundary>;
}
