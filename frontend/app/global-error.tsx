'use client';

import { captureException } from '@sentry/nextjs';
import { useParams, usePathname } from 'next/navigation';
import CountyNavigationRecovery, { isInterruptedCountyNavigation } from './counties/[id]/CountyNavigationRecovery';
import PageRecovery from '@/components/layout/PageRecovery';
import { useEffect } from 'react';

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  const pathname = usePathname();
  const countyId = useParams()?.id;
  useEffect(() => {
    // Next already reported a server render error through onRequestError.
    if (process.env.NEXT_PUBLIC_SENTRY_DSN && !error.digest) captureException(error);
  }, [error]);
  // An incomplete Flight response can reject while Next renders route metadata,
  // before the county page or its local error boundaries can render.
  if (isInterruptedCountyNavigation(pathname, countyId, error)) return <CountyNavigationRecovery />;
  return <PageRecovery title='shell.page_failed' message='shell.page_failed_hint' href='/' link='shell.home' />;
}
