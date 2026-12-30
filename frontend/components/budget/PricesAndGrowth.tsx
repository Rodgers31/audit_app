'use client';

import { Box, TONES, type Tone } from '@/components/kit';
import type { FiscalYear } from '@/lib/api/fiscalYears';
import { monthYear } from '@/lib/fiscal/say';
import { useLang } from '@/lib/i18n/LangProvider';
import { BUDGET_PAGE } from '@/lib/i18n/messages/budgetPage';
import { usePageWords } from '@/lib/i18n/pageWords';
import { SourcePages } from './SourcePages';
import styles from './money.module.css';

function PriceTag({ amount, when, whenShort, tone }: { amount: string; when: string; whenShort: string; tone: Tone }) {
  return (
    <div className={styles.tag}>
      <svg viewBox='0 0 216 88' preserveAspectRatio='none' aria-hidden='true' focusable='false'>
        <path d='M26 0H212a4 4 0 0 1 4 4V84a4 4 0 0 1 -4 4H26L0 44Z' style={{ fill: TONES[tone].fill }} />
        <circle cx='26' cy='44' r='6' fill='#fff' />
        <path d='M-11 5C-2 20 14 22 26 44' className={styles.tagString} />
      </svg>
      <span className={styles.figure}>{amount}</span>
      <span><span className={styles.onWide}>{when}</span><span className={styles.onPhone}>{whenShort}</span></span>
    </div>
  );
}

/** What KES 1,000 of shopping costs a year later, and how much the economy grew. */
export function PricesAndGrowth({ year }: { year: FiscalYear }) {
  const { lang } = useLang();
  const word = usePageWords(BUDGET_PAGE);
  const { prices, growth } = year;
  const now = Math.round(prices.thousand_becomes).toLocaleString('en-KE');
  const when = (month: string) => ({ when: monthYear(month, lang), whenShort: monthYear(month, lang, true) });
  return (
    <Box id='budget-economy' sideWidth={380}
      title={year.status === 'planned' ? word('pricesNow', { now }) : word('pricesThen', { from: monthYear(prices.from_month, lang), now })}
      side={<div className={styles.block}>
        <h3 className={styles.strong}>{word(growth.pct < 0 ? 'economyShrank' : 'economyGrew')}</h3>
        <span className={`${styles.figure} ${styles.grew}`}>{Math.abs(growth.pct).toFixed(1)}%</span>
        <span>{word('inYear', { year: growth.year })}</span>
        <SourcePages sources={[growth.source]} />
      </div>}>
      <div className={styles.prices}>
        <div className={styles.tags}>
          <PriceTag amount='1,000' tone='greenMid' {...when(prices.from_month)} />
          <svg width='26' height='16' viewBox='0 0 26 16' fill='none' stroke='currentColor' strokeWidth='2' aria-hidden='true' style={{ flex: 'none' }}><path d='M0 8h24M17 1l7 7-7 7' /></svg>
          <PriceTag amount={now} tone='red' {...when(prices.to_month)} />
        </div>
        <p>{word('pricesRose', { pct: prices.rate_pct.toFixed(1) })}</p>
      </div>
      <SourcePages sources={[prices.source]} detail={monthYear(prices.to_month, lang)} />
    </Box>
  );
}
