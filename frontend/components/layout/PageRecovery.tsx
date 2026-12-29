'use client';

import { barlowCondensed, ibmPlexMono, publicSans } from '@/app/fonts';
import { LangProvider, useLang } from '@/lib/i18n/LangProvider';
import type { TranslationKey } from '@/lib/i18n/messages';
import { useState } from 'react';

interface Props { title: TranslationKey; message: TranslationKey; href: string; link: TranslationKey }

function RecoveryDocument({ title, message, href, link }: Props) {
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
          <h1 className='font-display text-audit-title font-semibold'>{t(title)}</h1>
          <p role='alert' className='mt-3'>{t(message)}</p>
          <div className='mt-4 flex flex-wrap items-center gap-3'>
            <button
              type='button'
              className='audit-control min-w-11 bg-surface-base'
              onClick={() => window.location.reload()}>
              {t('counties.header.retry')}
            </button>
            {/* A document link lets readers leave even if the App Router is in its global error state. */}
            <a href={href} className='audit-receipt px-3'>{t(link)}</a>
          </div>
        </main>
      </body>
    </html>
  );
}

/** The whole document, for when a page failed so badly that the site's own frame is gone. */
export default function PageRecovery(props: Props) {
  return <LangProvider><RecoveryDocument {...props} /></LangProvider>;
}
