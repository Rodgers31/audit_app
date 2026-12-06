'use client';

import { useRouter } from 'next/navigation';
import { useLayoutEffect, useRef } from 'react';
import CountyDetailSkeleton from './CountyDetailSkeleton';

const loadingStateKey = '__auditgavaCountyLoading';

/** Stream a data-free shell while the existing bounded SSR read is pending. */
export default function CountyDetailLoading() {
  const router = useRouter();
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

  return <CountyDetailSkeleton />;
}
