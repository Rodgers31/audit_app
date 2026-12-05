'use client';

import { LangProvider, useLang } from '@/lib/i18n/LangProvider';
import { resolveCountyMetadataRoute } from './countyMetadata';

export function isInterruptedCountyNavigation(
  pathname: string | null,
  error: { message: string; digest?: string },
): boolean {
  if (error.digest || error.message !== 'Connection closed.') return false;
  const id = /^\/counties\/([^/]+)\/?$/.exec(pathname ?? '')?.[1];
  // Public links can use a known county code or slug, or an unpadded entity ID
  // whose county identity is resolved by the API.
  return Boolean(id && (resolveCountyMetadataRoute(id) || /^[1-9]\d*$/.test(id)));
}

function CountyRecoveryDocument() {
  const { lang, t } = useLang();

  return (
    <html lang={lang === 'sw' ? 'sw' : 'en'}>
      <body className='bg-gov-sand font-sans text-gray-900 dark:bg-gray-950 dark:text-white'>
        <main className='mx-auto max-w-lg px-6 py-16'>
          <h1 className='text-2xl font-semibold'>{t('county.page.title_fallback')}</h1>
          <p role='alert' className='mt-3'>{t('county.page.failed_load')}</p>
          <div className='mt-4 flex flex-wrap items-center gap-3'>
            <button
              type='button'
              className='min-h-11 rounded-lg border border-current px-4 font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2'
              onClick={() => window.location.reload()}>
              {t('counties.header.retry')}
            </button>
            {/* A document link lets readers leave even if the App Router is in its global error state. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href='/counties' className='inline-flex min-h-11 items-center px-3 underline underline-offset-4'>
              {t('county.page.all_counties_short')}
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}

export default function CountyNavigationRecovery() {
  return (
    <LangProvider>
      <CountyRecoveryDocument />
    </LangProvider>
  );
}
