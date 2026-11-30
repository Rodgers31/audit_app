/**
 * County Detail — Server Component with SSR data prefetching.
 *
 * Pre-fetches the comprehensive + accountability datasets for this
 * county on the server so the client component hydrates with a fully
 * populated React Query cache — no loading spinner on first paint,
 * no waterfall.
 *
 * Matches the homepage pattern (`app/page.tsx`): Promise.allSettled
 * with a 5s prefetch guard so cold-start backends don't
 * block the page render.
 *
 * Query keys MUST match what `useCountyComprehensive` /
 * `useCountyAccountability` use client-side:
 *   • ['counties', id, 'comprehensive', fiscalYear ?? null]
 *   • ['counties', id, 'accountability']
 * Otherwise React Query treats them as cache misses and refetches.
 */
import type { Metadata, ResolvingMetadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { getCountyComprehensive, isMissingCounty } from '@/lib/api/counties';
import { getQueryClient } from '@/lib/react-query/getQueryClient';
import { prefetchWithTimeout } from '@/lib/react-query/prefetchWithTimeout';
import type { CountyComprehensive } from '@/types';
import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import CountyDetailClient from './CountyDetailClient';
import { resolveCountyMetadataRoute } from './countyMetadata';

// Shorter SSR budget — on a cold backend each heavy endpoint is ~3-4 s,
// so a 5 s timeout made the whole page wait half a round-trip. 1.5 s
// lets us bail early, render the shell, and let React Query fill in
// the rest client-side (which is <5 ms once the cache is warm).
const SSR_TIMEOUT_MS = 1500;

type CountyPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ fy?: string }>;
};

const readCountyPage = cache(async (id: string, fiscalYear: string | undefined) => {
  // The page and the metadata fallback share the same bounded, request-local read.
  // This key must match CountyDetailClient so the browser can use the SSR result.
  const queryClient = getQueryClient();
  const queryKey = ['counties', id, 'comprehensive', fiscalYear ?? null] as const;
  try {
    await prefetchWithTimeout(
      queryClient,
      queryClient.prefetchQuery({
        queryKey,
        queryFn: ({ signal }) => getCountyComprehensive(id, fiscalYear, signal),
      }),
      SSR_TIMEOUT_MS
    );
  } catch {
    // On timeout or SSR error the client still owns the normal retry path.
  }
  const state = queryClient.getQueryState<CountyComprehensive>(queryKey);
  return { queryClient, countyName: state?.data?.name, missing: isMissingCounty(state?.error) };
});

export async function generateMetadata(
  { params, searchParams }: CountyPageProps,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  const [{ id }, { openGraph, twitter }] = await Promise.all([params, parent]);
  let county = resolveCountyMetadataRoute(id);
  if (!county) {
    const { fy } = await searchParams;
    const state = await readCountyPage(id, fy || undefined);
    if (state.missing) {
      return {
        title: { absolute: 'We can’t find that county | AuditGava' },
        description: 'Find the county you were looking for on AuditGava.',
        robots: { index: false, follow: true },
        alternates: { canonical: null },
      };
    }
    if (state.countyName) county = resolveCountyMetadataRoute(state.countyName);
  }
  const title = county
    ? `${county.name} County: budget, debt and audits — AuditGava`
    : 'County detail — AuditGava';
  const description = county
    ? `Explore ${county.name} County’s budget execution, debt, audit findings and accountability.`
    : 'Explore budget execution, debt, audit findings and accountability for Kenya’s counties.';
  const site = process.env.NEXT_PUBLIC_BASE_URL || 'https://www.auditgava.com';
  const canonical = county ? new URL(`/counties/${county.slug}`, site).href : undefined;

  return {
    title: { absolute: title },
    description,
    ...(canonical && { alternates: { canonical } }),
    openGraph: {
      type: 'website',
      title,
      description,
      url: canonical,
      siteName: openGraph?.siteName,
      locale: openGraph?.locale,
      images: openGraph?.images,
    },
    twitter: { card: 'summary_large_image', title, description, images: twitter?.images },
  };
}

export default async function CountyDetailPage({
  params,
  searchParams,
}: CountyPageProps) {
  const [{ id }, { fy }] = await Promise.all([params, searchParams]);
  const { queryClient, missing } = await readCountyPage(id, fy || undefined);
  if (missing) notFound();

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <CountyDetailClient />
    </HydrationBoundary>
  );
}
