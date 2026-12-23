/**
 * Two or three counties side by side. The counties are in the address, so a link
 * opens the same ones, and the server reads their figures before the page is sent.
 */
import type { Metadata } from 'next';
import { HydrationBoundary } from '@tanstack/react-query';
import { AUDIT_YEAR, COUNTY_NAMES } from '@/lib/counties/figures';
import { countySnapshot } from '@/lib/counties/snapshot';
import { countyQueries } from '../[id]/countyQueries';
import { firstQueries } from '../countiesQueries';
import ComparePageClient from './ComparePageClient';
import { idsFrom } from './compareView';

type Props = { searchParams: Promise<{ ids?: string | string[] }> };
const asked = async (searchParams: Props['searchParams']) => {
  const { ids } = await searchParams;
  return Array.isArray(ids) ? ids[0] : ids;
};

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const ids = await asked(searchParams);
  const names = idsFrom(ids).map(id => COUNTY_NAMES[id]);
  const title = ids ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}, side by side` : 'Compare Kenya’s counties, side by side';
  const description = 'Put two or three of Kenya’s 47 counties beside each other: the budget spent, the building money spent, the unpaid bills, and what the Auditor-General wrote about each.';
  return {
    title: { absolute: `${title} | AuditGava` }, description,
    alternates: { canonical: '/counties/compare' },
    openGraph: { title, description, url: '/counties/compare' }, twitter: { title, description },
  };
}

const readSnapshot = countySnapshot('compare', (...ids) => [...firstQueries(), ...ids.map(id => countyQueries.findings(id, AUDIT_YEAR))]);

export default async function ComparePage({ searchParams }: Props) {
  const state = await readSnapshot(...idsFrom(await asked(searchParams)));
  return <HydrationBoundary state={state}><ComparePageClient /></HydrationBoundary>;
}
