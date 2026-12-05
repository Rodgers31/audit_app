'use client';

import { captureException } from '@sentry/nextjs';
import NextError from 'next/error';
import { usePathname } from 'next/navigation';
import CountyNavigationRecovery, { isInterruptedCountyNavigation } from './counties/[id]/CountyNavigationRecovery';
import { useEffect } from 'react';

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  const pathname = usePathname();
  useEffect(() => {
    // Next already reported a server render error through onRequestError.
    if (process.env.NEXT_PUBLIC_SENTRY_DSN && !error.digest) captureException(error);
  }, [error]);
  // An incomplete Flight response can reject while Next renders route metadata,
  // before the county page or its local error boundaries can render.
  if (isInterruptedCountyNavigation(pathname, error)) return <CountyNavigationRecovery />;
  return <html lang="en"><body><NextError statusCode={0} /></body></html>;
}
