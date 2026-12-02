'use client';

import { captureException } from '@sentry/nextjs';
import NextError from 'next/error';
import { useEffect } from 'react';

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    // Next already reported a server render error through onRequestError.
    if (process.env.NEXT_PUBLIC_SENTRY_DSN && !error.digest) captureException(error);
  }, [error]);
  return <html lang="en"><body><NextError statusCode={0} /></body></html>;
}
