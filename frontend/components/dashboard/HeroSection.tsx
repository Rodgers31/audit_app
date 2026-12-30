'use client';

import Link from 'next/link';
import { useLang } from '@/lib/i18n/LangProvider';
import { HOME_TOPICS_MESSAGES } from '@/lib/i18n/messages/homeTopics';
import HomeCountySearch from './HomeCountySearch';

const TOPIC_LINKS = [
  ['home.topics.debt', '/debt'],
  ['home.topics.budget', '/budget'],
  ['home.topics.counties', '/counties'],
  ['home.topics.audits', '/audits'],
] as const;

export default function HeroSection() {
  const { lang, t } = useLang();
  return (
    <section aria-labelledby='home-hero-title' className='border-b border-neutral-border bg-gov-sand pt-[var(--public-page-top-offset)] dark:bg-surface-sunken'>
      <div className='mx-auto max-w-[1280px] px-4 py-4 sm:px-6 sm:py-8 lg:px-8 lg:py-10'>
        <h1 id='home-hero-title' className='max-w-[17rem] text-pretty font-display text-[1.875rem] font-bold uppercase leading-none sm:max-w-none sm:text-audit-title lg:text-[2.75rem] lg:leading-none'>
          {HOME_TOPICS_MESSAGES['home.topics.hero_title'][lang]}
        </h1>
        <p className='mt-1.5 lg:mt-3.5 text-audit-control text-neutral-muted sm:text-audit-body'>
          {HOME_TOPICS_MESSAGES['home.topics.hero_description'][lang]}
        </p>

        <nav aria-labelledby='home-topic-title' className='mt-3 sm:mt-5'>
          <h2 id='home-topic-title' className='text-audit-control font-semibold'>
            {HOME_TOPICS_MESSAGES['home.topics.heading'][lang]}
          </h2>
          <ul role='list' className='mt-2 flex flex-wrap gap-2'>
            {TOPIC_LINKS.map(([label, href]) => (
              <li key={href}>
                <Link href={href} className='inline-flex min-h-11 min-w-11 items-center rounded-full border border-neutral-border bg-surface-base px-3 py-1.5 text-audit-label font-semibold underline-offset-4 hover:underline'>
                  {HOME_TOPICS_MESSAGES[label][lang]}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <HomeCountySearch />

        <div className='mt-3 flex flex-wrap items-center gap-x-3 text-audit-label text-neutral-muted'>
          <p>{HOME_TOPICS_MESSAGES['home.topics.publishers'][lang]}</p>
          <Link href='/sources' className='inline-flex min-h-11 min-w-11 items-center text-audit-control font-medium text-gov-sage underline underline-offset-4'>
            {t('shell.footer_sources')}
          </Link>
        </div>
      </div>
    </section>
  );
}
