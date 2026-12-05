'use client';

import { ChevronDown, Coffee } from 'lucide-react';
import Link from 'next/link';
import { useCorrectionsAvailable } from '@/components/corrections/CorrectionsAvailability';
import { useLang } from '@/lib/i18n/LangProvider';
import styles from './Footer.module.css';
import FooterSocialLinks from './FooterSocialLinks';

const FOOTER_LINKS = [
  ['shell.footer_sources', '/sources'],
  ['shell.audits', '/audits'],
  ['shell.about', '/about'],
  ['shell.footer_privacy', '/privacy'],
  ['shell.footer_terms', '/terms'],
  ['shell.accessibility', '/accessibility'],
  ['shell.newsletter', '/#newsletter'],
] as const;

export default function Footer() {
  const { t } = useLang();
  const correctionsAvailable = useCorrectionsAvailable();
  const [noticeStart, noticeEnd] = t('shell.footer_notice').split('{terms}');
  const supportTitle = t('shell.footer_support_title');
  const supportMessage = t('shell.footer_support_message');
  return (
    <footer className='relative z-[1] border-t border-neutral-border bg-gov-dark text-gov-cream'>
      <div className='mx-auto max-w-screen-xl px-4 py-3 sm:px-6 min-[701px]:py-5'>
        <div className={`${styles.linkLayout} grid min-w-0 gap-1 min-[701px]:gap-4 lg:grid-cols-[1.3fr_1fr_1fr]`}>
          <div>
            <Link href='/' className='inline-flex min-h-11 items-center font-display text-2xl font-semibold uppercase underline-offset-4 hover:underline'>AuditGava</Link>
            <p className='text-sm'>{t('shell.footer_line')}</p>
          </div>
          <nav aria-label={t('shell.footer')} className={`${styles.links} grid gap-x-3 [overflow-wrap:anywhere]`}>
            {FOOTER_LINKS.map(([label, href]) => <Link key={href} href={href} className='inline-flex min-h-11 items-center border-b border-gov-cream/20 text-sm font-medium underline-offset-4 hover:underline'>{t(label)}</Link>)}
          </nav>
          <div>
            {correctionsAvailable ? (
              <Link href='/corrections' className='inline-flex min-h-11 max-w-full items-center text-sm underline-offset-4 hover:underline [overflow-wrap:anywhere]'>{t('shell.corrections')}</Link>
            ) : (
              <a href='mailto:auditgava@gmail.com' className='inline-flex min-h-11 max-w-full items-center text-sm underline-offset-4 hover:underline [overflow-wrap:anywhere]'>{t('shell.corrections')}: auditgava@gmail.com</a>
            )}
            <FooterSocialLinks label={t('shell.footer_social')} />
          </div>
        </div>
        <section
          aria-label={supportTitle}
          className='mt-3 grid min-w-0 grid-cols-2 items-center gap-2 border-l-[3px] border-gov-gold bg-[#1b3528] p-2 min-[701px]:mt-9 min-[701px]:flex min-[701px]:justify-between min-[701px]:gap-8 min-[701px]:px-5 min-[701px]:py-6 lg:px-8'>
          <div className='hidden min-w-0 max-w-[63ch] min-[701px]:block'>
            <h2 className='font-display text-[1.6875rem] font-semibold leading-[1.08] text-gov-cream lg:text-4xl'>
              {supportTitle}
            </h2>
            <p className='mt-2 text-pretty text-[0.9375rem] leading-6 text-[#d6e1d9]'>
              {supportMessage}
            </p>
          </div>
          <a
            href='https://buymeacoffee.com/auditgava'
            className='inline-flex min-h-[46px] min-w-0 items-center justify-center gap-2 rounded bg-[#f0cf81] px-2 py-1.5 text-sm font-bold text-gov-dark hover:bg-[#ffe1a2] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white min-[701px]:shrink-0 min-[701px]:gap-2.5 min-[701px]:px-5 min-[701px]:py-2.5 min-[701px]:text-[0.9375rem]'>
            <Coffee className='h-5 w-5 shrink-0' strokeWidth={1.8} aria-hidden='true' />
            <span className='min-w-0 [overflow-wrap:anywhere]'>{t('shell.footer_support_link')}</span>
          </a>
          <details className='group min-w-0 open:col-span-2 min-[701px]:hidden'>
            <summary
              className='flex min-h-11 cursor-pointer list-none items-center gap-1 rounded text-left text-sm font-semibold leading-snug underline decoration-gov-cream/60 underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white [&::-webkit-details-marker]:hidden'>
              <span className='min-w-0 [overflow-wrap:anywhere]'>{supportTitle}</span>
              <ChevronDown className='size-4 shrink-0 group-open:rotate-180' aria-hidden='true' />
            </summary>
            <p className='pb-2 text-sm leading-relaxed text-[#d6e1d9]'>{supportMessage}</p>
          </details>
        </section>
        <div className='mt-3 grid gap-1 border-t border-neutral-border pt-2 text-sm sm:grid-cols-2 min-[701px]:mt-6 min-[701px]:gap-2 min-[701px]:pt-3'>
          <p>{noticeStart}<Link href='/terms' className='underline underline-offset-4'>{t('shell.terms')}</Link>{noticeEnd}</p>
          <Link href='/terms#intellectual-property' className='inline-flex min-h-11 items-center underline underline-offset-4'>
            {t('shell.footer_content_licence')}
          </Link>
          <p className='text-xs text-gov-cream/75'>© {new Date().getUTCFullYear()} · {t('shell.footer_independent')}</p>
        </div>
      </div>
    </footer>
  );
}
