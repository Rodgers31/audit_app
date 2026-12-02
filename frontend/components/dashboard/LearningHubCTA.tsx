'use client';

import { useLang } from '@/lib/i18n/LangProvider';
import Link from 'next/link';

/**
 * Zone 8: Learning Hub CTA Section
 * Transparent background — the ScenicBackgroundLayout's bottom image shows through.
 * Content is white text for contrast against the cinematic bottom landscape.
 */
export default function LearningHubCTA() {
  const { t } = useLang();
  return (
    <section className='relative overflow-hidden py-12 sm:py-16'>
      <div className='relative z-10 max-w-2xl mx-auto text-center px-6'>
        <h2 className='font-display text-2xl sm:text-3xl text-gov-dark dark:text-white mb-3 leading-tight'>
          {t('home.learning.heading')}
        </h2>
        <p className='text-sm sm:text-base text-gray-600 dark:text-neutral-muted mb-6 leading-relaxed'>
          {t('home.learning.body_prefix')}{' '}
          <span className='font-semibold text-gov-forest dark:text-emerald-100'>{t('home.learning.hub_name')}</span>.
        </p>
        <Link href='/learn' className='btn-primary inline-flex min-h-11 items-center rounded-xl px-8 py-3 text-base'>
          {t('home.learning.visit')}
        </Link>
      </div>
    </section>
  );
}
