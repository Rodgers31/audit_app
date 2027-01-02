import type { Metadata } from 'next';
import { connection } from 'next/server';
import { HydrationBoundary } from '@tanstack/react-query';
import { YearsProvider } from '@/components/YearsProvider';
import { pageSnapshot, yearsIn } from '@/lib/fiscal/pageSnapshot';
import { SOURCES_PAGE } from '@/lib/i18n/messages/sources';
import { prefetchRecords } from '@/lib/react-query/recordsQuery';
import SourcesPageClient from './SourcesPageClient';
import { sourceQueries } from './sourcesQueries';

const title = SOURCES_PAGE.title.en;
const description = SOURCES_PAGE.line.en;

export const metadata: Metadata = {
  title, description,
  alternates: { canonical: '/sources' },
  openGraph: { title, description, url: '/sources' },
  twitter: { title, description },
};

const queries = () => Object.values(sourceQueries).map(query => query());

export default async function SourcesPage() {
  await connection();
  const state = await pageSnapshot('sources-page', client => prefetchRecords(client, queries(), 4000),
    client => queries().every(({ queryKey }) => client.getQueryData(queryKey) !== undefined));
  return <HydrationBoundary state={state}><YearsProvider years={yearsIn(state)}><SourcesPageClient /></YearsProvider></HydrationBoundary>;
}
