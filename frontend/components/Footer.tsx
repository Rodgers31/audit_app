'use client';

import { useLang } from '@/lib/i18n/LangProvider';
import styles from './Footer.module.css';
import FooterReportLink from './corrections/FooterReportLink';
import FooterSocialLinks from './FooterSocialLinks';
import MenuLink from './MenuLink';

const LINK = 'inline-flex min-h-11 items-center border-b border-gov-cream/20 text-sm font-medium underline-offset-4 hover:underline';
const FOOTER_LINKS = [
  ['shell.footer_sources', '/sources'],
  ['shell.audits', '/audits'],
  ['shell.about', '/about'],
  ['shell.footer_privacy', '/privacy'],
  ['shell.footer_terms', '/terms'],
  ['shell.footer_content_licence', '/terms#intellectual-property'],
  ['shell.accessibility', '/accessibility'],
] as const;

export default function Footer() {
  const { t } = useLang();
  const [noticeStart, noticeEnd] = t('shell.footer_notice').split('{terms}');
  const supportTitle = t('shell.footer_support_title');
  const supportMessage = t('shell.footer_support_message');
  return (
    <footer className='relative z-[1] border-t border-neutral-border bg-gov-dark text-gov-cream'>
      <div className='mx-auto max-w-screen-xl px-4 py-3 sm:px-6 min-[701px]:py-5'>
        <div className={`${styles.linkLayout} grid min-w-0 gap-1 min-[701px]:gap-4 lg:grid-cols-[1.3fr_1fr_1fr]`}>
          <div>
            <MenuLink href='/' className='inline-flex min-h-11 items-center font-display text-2xl font-bold uppercase underline-offset-4 hover:underline'>AuditGava</MenuLink>
            <p className='text-sm'>{t('shell.footer_line')}</p>
          </div>
          <nav aria-label={t('shell.footer')} className={`${styles.links} grid gap-x-3 [overflow-wrap:anywhere]`}>
            {FOOTER_LINKS.map(([label, href]) => <MenuLink key={href} href={href} className={LINK}>{t(label)}</MenuLink>)}
            <FooterReportLink className={LINK} />
          </nav>
          <div>
            <p className='flex min-h-11 max-w-full flex-wrap items-center text-sm [overflow-wrap:anywhere]'>
              <MenuLink href='/corrections' className='inline-flex min-h-11 items-center underline-offset-4 hover:underline'>{t('shell.corrections')}</MenuLink>
              <span>:&nbsp;</span>
              <a href='mailto:auditgava@gmail.com' className='inline-flex min-h-11 items-center underline-offset-4 hover:underline'>auditgava@gmail.com</a>
            </p>
            <FooterSocialLinks label={t('shell.footer_social')} />
          </div>
        </div>
        <section
          aria-label={supportTitle}
          className='mt-4 flex min-w-0 flex-col gap-4 border-l-[3px] border-gov-gold bg-[#1b3528] p-4 min-[701px]:mt-9 min-[701px]:flex-row min-[701px]:items-center min-[701px]:justify-between min-[701px]:gap-8 min-[701px]:px-5 min-[701px]:py-6 lg:px-8'>
          <div className='min-w-0 max-w-[63ch]'>
            <h2 className='font-display text-2xl font-semibold leading-[1.08] text-gov-cream min-[701px]:text-[1.6875rem]'>
              {supportTitle}
            </h2>
            <p className='mt-2 text-pretty text-sm text-[#d6e1d9]'>
              {supportMessage}
            </p>
          </div>
          <a
            href='https://buymeacoffee.com/auditgava'
            className='inline-flex min-h-[46px] min-w-0 items-center justify-center self-start rounded bg-[#f0cf81] px-5 py-2 text-sm font-bold text-gov-dark hover:bg-[#ffe1a2] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white min-[701px]:shrink-0 min-[701px]:self-auto'>
            <span className='min-w-0 [overflow-wrap:anywhere]'>{t('shell.footer_support_link')}</span>
          </a>
        </section>
        <div className='mt-4 grid gap-1 border-t border-gov-cream/40 pt-3 text-audit-label sm:grid-cols-2 min-[701px]:mt-6 min-[701px]:gap-2 min-[701px]:pt-3'>
          <p>{noticeStart}<MenuLink href='/terms' className='underline underline-offset-4'>{t('shell.terms')}</MenuLink>{noticeEnd}</p>
          <p className='text-gov-cream/90 sm:text-right'>© {new Date().getUTCFullYear()} · {t('shell.footer_independent')}</p>
        </div>
      </div>
    </footer>
  );
}
