/**
 * One county's page.
 *
 * The figures of the tab that was asked for are read on the server and kept for
 * a day, so the page arrives with them. An address with an old number for a
 * county still opens it.
 */
import type { Metadata, ResolvingMetadata } from 'next';
import { HydrationBoundary } from '@tanstack/react-query';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { getCountyComprehensive, isMissingCounty } from '@/lib/api/counties';
import { countyIdOf } from '@/lib/counties/figures';
import { YearsProvider } from '@/components/YearsProvider';
import { countySnapshot, inNewestYears } from '@/lib/counties/snapshot';
import type { Years } from '@/lib/years';
import CountyPageClient from './CountyPageClient';
import { resolveCountyMetadataRoute } from './countyMetadata';
import { firstQueries, thenQueries } from './countyQueries';
import { tabFrom, viewFrom, type CountyTab } from './countyView';

type Asked = Record<string, string | string[] | undefined>;
type CountyPageProps = { params: Promise<{ id: string }>; searchParams: Promise<Asked> };

/** The few links that name a county by its number in our database. Only our server knows those. */
const NAME_LIMIT_MS = 5000;

const findCounty = cache(async (route: string) => {
  const known = resolveCountyMetadataRoute(route);
  if (known) return { county: known, missing: false };
  try {
    const { name } = await getCountyComprehensive(route, undefined, AbortSignal.timeout(NAME_LIMIT_MS));
    return { county: resolveCountyMetadataRoute(name), missing: false };
  } catch (error) {
    return { county: undefined, missing: isMissingCounty(error) };
  }
});

const readSnapshot = countySnapshot(
  (years: Years, id: string, tab: CountyTab, year: string) => firstQueries(years, id, tab, year),
  (client, years, id, tab) => thenQueries(client, years, id, tab),
);

const TITLES: Record<CountyTab, (name: string) => string> = {
  overview: name => `${name} County: its money, bills and audits`,
  money: name => `${name} County’s money: what came in and what was spent`,
  auditor: name => `What the auditor found in ${name} County`,
  scores: name => `${name} County’s grades for money and audits`,
};

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? null;

export async function generateMetadata({ params, searchParams }: CountyPageProps, parent: ResolvingMetadata): Promise<Metadata> {
  const [{ id }, asked, { openGraph, twitter }] = await Promise.all([params, searchParams, parent]);
  const { county, missing } = await findCounty(id);
  const tab = tabFrom(one(asked.tab));
  const title = missing ? 'We can’t find that county | AuditGava' : `${county ? TITLES[tab](county.name) : 'County'} | AuditGava`;
  const description = missing ? 'Find the county you were looking for on AuditGava.'
    : `See what ${county ? `${county.name} County` : 'a county'} was given and spent, the bills it has not paid, and what the Auditor-General found, with the page of each report.`;
  const site = process.env.NEXT_PUBLIC_BASE_URL || 'https://www.auditgava.com';
  const canonical = county ? new URL(`/counties/${county.slug}`, site).href : undefined;
  return {
    title: { absolute: title },
    description,
    ...(missing && { robots: { index: false, follow: true } }),
    ...((canonical || missing) && { alternates: { canonical: canonical ?? null } }),
    openGraph: { type: 'website', title, description, url: canonical, siteName: openGraph?.siteName, locale: openGraph?.locale, images: openGraph?.images },
    twitter: { card: 'summary_large_image', title, description, images: twitter?.images },
  };
}

export default async function CountyDetailPage({ params, searchParams }: CountyPageProps) {
  const [{ id: route }, asked] = await Promise.all([params, searchParams]);
  const { county, missing } = await findCounty(route);
  const id = county && countyIdOf(county.name);
  if (missing) notFound();
  if (!id) throw new Error('The county for this address did not load');
  const { years, figures } = await inNewestYears(newest => {
    const { tab, year } = viewFrom({ get: name => one(asked[name]) }, id, newest.county_audit);
    // All the years of findings at once are read in the browser, so the page itself is not held up.
    return readSnapshot(newest, id, tab, tab === 'auditor' && year !== 'all' ? year : newest.county_audit);
  });
  return <HydrationBoundary state={figures}><YearsProvider years={years}><CountyPageClient id={id} /></YearsProvider></HydrationBoundary>;
}
