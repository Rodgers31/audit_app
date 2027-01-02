/**
 * Counties: how each county is doing, by four questions.
 *
 * The figures are read on the server, so the page arrives with them. The
 * question, the region and the county are in the address, and the server draws
 * the one that was asked for.
 */
import type { Metadata } from 'next';
import { HydrationBoundary } from '@tanstack/react-query';
import { YearsProvider } from '@/components/YearsProvider';
import { countySnapshot, inNewestYears } from '@/lib/counties/snapshot';
import CountiesPageClient from './CountiesPageClient';
import { FIRST_PAIR, firstQueries, quoteQueries } from './countiesQueries';

const title = 'How is my county doing? All 47 counties';
const description = 'See the auditor’s verdict, how much of its budget was spent, the unpaid bills and the budget for each person in every one of Kenya’s 47 counties, with the page of the official report.';

export const metadata: Metadata = {
  title: { absolute: `${title} | AuditGava` },
  description,
  alternates: { canonical: '/counties' },
  openGraph: { title, description, url: '/counties' },
  twitter: { title, description },
};

const readSnapshot = countySnapshot(firstQueries, (client, years) => quoteQueries(client, years, FIRST_PAIR));

export default async function CountiesPage() {
  const { years, figures } = await inNewestYears(readSnapshot);
  return <HydrationBoundary state={figures}><YearsProvider years={years}><CountiesPageClient /></YearsProvider></HydrationBoundary>;
}
