'use client';

import { LangProvider, useLang } from '@/lib/i18n/LangProvider';
import { useState } from 'react';
import { barlowCondensed, ibmPlexMono, publicSans } from '../../fonts';

export function isInterruptedCountyNavigation(
  pathname: string | null,
  countyId: string | string[] | undefined,
  error: { message: string; digest?: string },
): boolean {
  if (error.digest || error.message !== 'Connection closed.') return false;
  // Next provides the dynamic county parameter for codes, database slugs and
  // other aliases. Static sibling routes such as /counties/compare lack it.
  return typeof countyId === 'string' && countyId.length > 0 && /^\/counties\/[^/]+\/?$/.test(pathname ?? '');
}

function CountyRecoveryDocument() {
  const { lang, t } = useLang();
  // The existing document already resolved the reader's preference. Carry
  // it into the replacement root before the browser can paint the fallback.
  const [dark] = useState(() => typeof document !== 'undefined' &&
    document.documentElement.classList.contains('dark'));
  const fonts = [publicSans.variable, barlowCondensed.variable, ibmPlexMono.variable].join(' ');

  return (
    <html lang={lang === 'sw' ? 'sw' : 'en'} className={dark ? fonts + ' dark' : fonts} suppressHydrationWarning>
      <body className='auditgava-ui bg-gov-sand font-sans text-neutral-text antialiased dark:bg-surface-sunken'>
        <main className='mx-auto max-w-lg px-6 py-16'>
          <h1 className='font-display text-audit-title font-semibold'>{t('county.page.title_fallback')}</h1>
          <p role='alert' className='mt-3'>{t('county.page.failed_load')}</p>
          <div className='mt-4 flex flex-wrap items-center gap-3'>
            <button
              type='button'
              className='audit-control min-w-11 bg-surface-base'
              onClick={() => window.location.reload()}>
              {t('counties.header.retry')}
            </button>
            {/* A document link lets readers leave even if the App Router is in its global error state. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href='/counties' className='audit-receipt px-3'>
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
