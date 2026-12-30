/**
 * Home, top to bottom. The server reads the figures first (see page.tsx), so
 * the page arrives with them. A block whose figures didn't come reads its own.
 */
'use client';

import { BudgetCard, CountyExplorer, DebtCard, DebtHistory, HeroSection, HundredShillings, MoneyTraceRibbon, NationalWords, NewToThis } from '@/components/dashboard';
import styles from '@/components/dashboard/home.module.css';
import NewsletterBanner from '@/components/NewsletterBanner';

export default function HomeDashboardClient() {
  return (
    <div className={`${styles.home} bg-gov-sand dark:bg-[#0d1711]`}>
      <HeroSection />
      <div className={styles.main}>
        <DebtCard />
        <MoneyTraceRibbon />
        <div className={styles.two}><DebtHistory /><BudgetCard /></div>
        <CountyExplorer />
        <HundredShillings />
        <NationalWords />
        <NewToThis />
        <div id='newsletter' className='mt-6 scroll-mt-20'><NewsletterBanner /></div>
      </div>
    </div>
  );
}
