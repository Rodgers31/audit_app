'use client';

import { useParams, useRouter } from 'next/navigation';
import { useLayoutEffect, useRef } from 'react';
import { Loading, Page, PageHeader } from '@/components/kit';
import { countyIdOf, COUNTY_NAMES } from '@/lib/counties/figures';
import { resolveCountyMetadataRoute } from './countyMetadata';
import { useCountySay } from './county/shared';

const loadingStateKey = '__auditgavaCountyLoading';

/** What a reader sees while the county's figures are read. It names the county and gives no figure. */
export default function CountyLoading() {
  const say = useCountySay();
  const router = useRouter();
  const route = useParams<{ id: string }>()?.id;
  const marked = useRef(false);

  useLayoutEffect(() => {
    if (marked.current) return;
    marked.current = true;

    const { state } = window.history;
    const entry = `${window.performance.timeOrigin}:${window.location.href}`;
    if (state?.[loadingStateKey] === entry) {
      // A restored history entry can retain this fallback after the original
      // Flight navigation was superseded, with no pending request to finish it.
      // Keep the marker in case the reader leaves during this refresh as well.
      router.refresh();
    } else {
      window.history.replaceState({ ...state, [loadingStateKey]: entry }, '');
    }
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
