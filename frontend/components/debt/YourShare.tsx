'use client';

import { ShareSources } from '@/components/budget/HundredShillings';
import { People } from '@/components/budget/People';
import { SourcePages } from '@/components/budget/SourcePages';
import money from '@/components/budget/money.module.css';
import { Box, SmallNotes } from '@/components/kit';
import type { DebtOverview } from '@/lib/api/debtRecords';
import { amountInWords, fullDate, monthYear, nearly, shareAmount, timesInWords } from '@/lib/fiscal/say';
import { useLang } from '@/lib/i18n/LangProvider';
import { DEBT_PAGE } from '@/lib/i18n/messages/debtPage';
import { usePageWords } from '@/lib/i18n/pageWords';
import styles from './debt.module.css';

/** One person's share: the clearest thing on the page. */
export function YourShare({ debt }: { debt: DebtOverview }) {
  const { lang } = useLang();
  const word = usePageWords(DEBT_PAGE);
  const { total, share, growth } = debt;
  const now = shareAmount(share.per_person_kes);
  const then = shareAmount(share.then.per_person_kes);
  const thenYear = share.then.as_of.slice(0, 4);
  const times = timesInWords(share.times_then, lang);
  const months = nearly(growth.months_of_economy);
  const notes = (kes: number, tone: 'green' | 'red', label: string) => [false, true].map(phone => (
    <span key={String(phone)} className={phone ? money.onPhone : money.onWide}>
      <SmallNotes value={Math.round(kes / 1000)} each={1} tone={tone} perRow={phone ? 15 : 26} noteWidth={22} noteHeight={13} label={label} />
    </span>
  ));
  const top = (wide: string, phone: string, amount: string, red: boolean) => (
    <p className={styles.thenTop}><span><span className={money.onWide}>{wide}</span><span className={money.onPhone}>{phone}</span></span>
      <span className={`${styles.figure} ${red ? styles.red : ''}`}>{amount}</span></p>
  );
  return (
    <Box id='debt-share' flush title={word('share')} meta={total.status === 'early' ? word('early', { date: fullDate(total.as_of, lang) }) : fullDate(total.as_of, lang)}
      foot={<div className={styles.footWide}>
        <p>{word('nobody')}</p>
        <div className={money.sources}>
          <SourcePages sources={[growth.sources.month]} detail={fullDate(total.as_of, lang)} />
          <SourcePages sources={[growth.sources.year, share.then.source]} />
          <ShareSources share={share} />
        </div>
      </div>}>
      <div className={styles.share}>
        <div className={styles.mine}>
          <p className={money.strong}>{word('everyPerson')}</p>
          <span className={`${styles.figure} ${styles.big}`}>{now}</span>
          <p>{word('counts')}</p>
          <div className={styles.household}><span className={styles.figure}>{shareAmount(share.per_household_kes)}</span><People count={4} /><span>{word('everyHousehold')}</span></div>
        </div>
        <div className={styles.then}>
          <div>{top(word('shareThen', { year: thenYear }), word('shareThenPhone', { year: thenYear }), then, false)}{notes(share.then.per_person_kes, 'green', then)}</div>
          <div>{top(word('shareNow', { times }), word('shareNowPhone', { times }), now, true)}{notes(share.per_person_kes, 'red', now)}</div>
          <span className={money.small}>{word('oneNote', { each: '1,000' })}</span>
        </div>
      </div>
      <dl className={styles.facts}>
        {growth.per_person_added_kes > 0 && <div><dt className={styles.figure}>{word('more', { amount: shareAmount(growth.per_person_added_kes) })}</dt><dd>{word('moreWhy', { date: monthYear(growth.to, lang) })}</dd></div>}
        {growth.per_day_kes > 0 && <div><dt className={styles.figure}>{word('aDay', { amount: amountInWords(growth.per_day_kes, lang, 1)! })}</dt><dd>{word('aDayWhy', { date: monthYear(growth.month, lang) })}</dd></div>}
        <div><dt className={styles.figure}>{word(months.side === 'almost' ? 'monthsAlmost' : months.side === 'more' ? 'monthsMore' : 'monthsExact', { count: months.whole })}</dt><dd>{word('monthsWhy')}</dd></div>
      </dl>
    </Box>
  );
}
