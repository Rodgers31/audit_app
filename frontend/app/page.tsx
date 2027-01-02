/**
 * Home. The server reads every main figure, five at a time, and sends it with
 * the page. What does not answer is asked for again. What still fails is left
 * out, and its own block reads it again in the browser.
 */
import { FIRST_COUNTY, homeQueries, levelFor } from '@/components/dashboard/homeQueries';
import { YearsProvider } from '@/components/YearsProvider';
import { getQueryClient } from '@/lib/react-query/getQueryClient';
import { giveUpAt, prefetchRecordsToStore } from '@/lib/react-query/storedPage';
import { yearsFrom } from '@/lib/years';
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
  const until = giveUpAt();
  // In the order of the page: the first ones go first. The list of periods says which years the other two are for.
  await prefetchRecordsToStore(client, [
    homeQueries.periods(), homeQueries.debt(), homeQueries.lenders(), homeQueries.payments(), homeQueries.history(),
    homeQueries.verdicts(), homeQueries.counts(), homeQueries.national(), homeQueries.auditLetters(), homeQueries.moneyLetters(),
  ], undefined, until);
  const years = yearsFrom(client.getQueryData(homeQueries.periods().queryKey));
  await prefetchRecordsToStore(client, [homeQueries.plan(years), homeQueries.budgets(years)], undefined, until);
  // The first county's findings depend on how many serious ones it has.
  const now = client.getQueryData(homeQueries.counts().queryKey)?.of[FIRST_COUNTY]?.years.at(-1);
  if (now) await prefetchRecordsToStore(client, [homeQueries.county(FIRST_COUNTY, now.year, levelFor(now.serious))], 2000);

  // The page is given the years, and has no use for the rest of the list.
  client.removeQueries({ queryKey: homeQueries.periods().queryKey });
  return (
    <HydrationBoundary state={dehydrate(client)}>
      <YearsProvider years={years}><HomeDashboardClient /></YearsProvider>
    </HydrationBoundary>
  );
}
