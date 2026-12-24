'use client';

import { useParams, useRouter } from 'next/navigation';
import { useLayoutEffect } from 'react';
import { Loading, Page, PageHeader } from '@/components/kit';
import { countyIdOf, COUNTY_NAMES } from '@/lib/counties/figures';
import { takeHistoryArrival } from '@/lib/navigation/historyGuard';
import { resolveCountyMetadataRoute } from './countyMetadata';
import { useCountySay } from './county/shared';

/** What a reader sees while the county's figures are read. It names the county and gives no figure. */
export default function CountyLoading() {
  const say = useCountySay();
  const router = useRouter();
  const route = useParams<{ id: string }>()?.id;

  useLayoutEffect(() => {
    // Back or Forward to a county that was left before it loaded shows this page
    // again, and no request is on its way to finish it. Opening the same address
    // does. `refresh()` would too, but it drops every saved page, and Back then
    // loses the reader's place in the list.
    if (takeHistoryArrival()) router.replace(window.location.href, { scroll: false });
  }, [router]);

  const id = countyIdOf(resolveCountyMetadataRoute(route ?? '')?.name ?? '');
  const name = id && COUNTY_NAMES[id];
  const label = name ? say('loading', { county: name }) : say('loadingCounty');
  return (
    <Page header={<PageHeader title={name ? say('title', { county: name }) : say('county')} line={' '} crumbs={[{ label: say('counties'), href: '/counties' }]} />}>
      <Loading title={name ? say('title', { county: name }) : say('county')} label={label} height={420} width={1200} />
    </Page>
  );
}
