/**
 * Follow the money: what the 47 counties were given, what they spent, what was
 * left, and what the auditor said. The year is in the address, and the server
 * reads its figures before the page is sent.
 */
import type { Metadata } from 'next';
import { HydrationBoundary } from '@tanstack/react-query';
import { countySnapshot } from '@/lib/counties/snapshot';
import { ISR_REVALIDATE_SECONDS } from '@/lib/react-query/isr';
import { askedYear, figuresQueries, moneyQueries } from './moneyView';
import MoneyPageClient from './MoneyPageClient';

const title = 'Where did the counties’ money go?';
const description = 'Follow the money of Kenya’s 47 counties: what they were given, what they spent, what was left, which building projects stopped, and every county from the lowest, with the page of the official report.';

export const metadata: Metadata = {
  title: { absolute: `${title} | AuditGava` },
  description,
  alternates: { canonical: '/transparency' },
  openGraph: { title, description, url: '/transparency' },
  twitter: { title, description },
};

const readSnapshot = countySnapshot(() => moneyQueries(), (client, year) => figuresQueries(client, year), ISR_REVALIDATE_SECONDS);

export default async function MoneyPage({ searchParams }: { searchParams: Promise<{ year?: string | string[] }> }) {
  const { year } = await searchParams;
  return <HydrationBoundary state={await readSnapshot(askedYear(Array.isArray(year) ? year[0] : year))}><MoneyPageClient /></HydrationBoundary>;
}
