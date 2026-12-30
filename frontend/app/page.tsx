/**
 * Home. The server reads every main figure, five at a time, and sends it with
 * the page. What does not answer is asked for again. What still fails is left
 * out, and its own block reads it again in the browser.
 */
import { FIRST_COUNTY, homeQueries, levelFor } from '@/components/dashboard/homeQueries';
import { getQueryClient } from '@/lib/react-query/getQueryClient';
import { prefetchRecordsToStore } from '@/lib/react-query/storedPage';
import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import HomeDashboardClient from './HomeDashboardClient';

const title = 'AuditGava — Kenya Public Money Tracker';
const description = 'How much Kenya owes, where your taxes go, how each county is doing and what the Auditor-General found, from official records.';

export const metadata: Metadata = { title, description };

/** Made again at most once an hour. The hooks keep these figures as long (lib/react-query/isr.ts). */
export const revalidate = 3600;
/** Long enough to wait out a server restart (lib/react-query/storedPage.ts). */
export const maxDuration = 60;

export default async function HomePage() {
  const client = getQueryClient();
  // In the order of the page: the first ones go first.
  await prefetchRecordsToStore(client, [
    homeQueries.debt(), homeQueries.lenders(), homeQueries.payments(), homeQueries.history(), homeQueries.plan(),
    homeQueries.verdicts(), homeQueries.counts(), homeQueries.budgets(), homeQueries.national(), homeQueries.auditLetters(), homeQueries.moneyLetters(),
  ]);
  // The first county's findings depend on how many serious ones it has.
  const now = client.getQueryData(homeQueries.counts().queryKey)?.of[FIRST_COUNTY]?.years.at(-1);
  if (now) await prefetchRecordsToStore(client, [homeQueries.county(FIRST_COUNTY, now.year, levelFor(now.serious))], 2000);

  return (
    <HydrationBoundary state={dehydrate(client)}>
      <HomeDashboardClient />
    </HydrationBoundary>
  );
}
