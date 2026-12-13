/**
 * Client component that records every client-side navigation into the
 * session navigation trail. Mounted once inside the root layout so it
 * fires for every route change.
 *
 * Wrapped in <Suspense> by the consumer because `useSearchParams()`
 * requires it in Next 15.
 */
'use client';

import { useTrackNavTrail } from './trail';
import { useEffect } from 'react';
import { retainHistoryTracking } from './historyGuard';
import { historyBridge } from './historyBridge';

export default function NavTrailTracker(): null {
  useEffect(() => {
    try {
      historyBridge();
    } catch {
      // Next's 404 response can hydrate without the root bootstrap. Public
      // recovery still works, and draft editors still require their guard.
      return;
    }
    return retainHistoryTracking();
  }, []);
  useTrackNavTrail();
  return null;
}
