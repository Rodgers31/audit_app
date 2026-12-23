'use client';

import { SourcePages } from '@/components/budget/SourcePages';
import money from '@/components/budget/money.module.css';
import { Box, Key, TornNote } from '@/components/kit';
import type { DebtPayments } from '@/lib/api/debtRecords';
import { amountInWords, inWords, roundAmount } from '@/lib/fiscal/say';
import { useLang } from '@/lib/i18n/LangProvider';
import { DEBT_PAGE } from '@/lib/i18n/messages/debtPage';
import { usePageWords } from '@/lib/i18n/pageWords';
import styles from './debt.module.css';

const SHOWN = 4;

/** What is left of every 100 shillings raised. Only finished years: the plan counts Treasury bills and they don't. */
export function Payments({ payments }: { payments: DebtPayments }) {
  const { lang } = useLang();
  const word = usePageWords(DEBT_PAGE);
  const years = payments.years.slice(-SHOWN);
  if (!years.length) return null;
  const [first, last] = [years[0], years[years.length - 1]];
  const gap = years.length - 1;
  const lessEachYear = gap > 0 && years.every((year, i) => i === 0 || year.left_of_100 < years[i - 1].left_of_100);
  const more = last.total_kes - first.total_kes;
  const count = inWords(gap, lang);
  const amount = (kes: number) => amountInWords(kes, lang)!.replace(/^KES /, '');
  return (
    <Box id='debt-cost' title={word(lessEachYear ? 'payments' : 'paymentsPlain')} line={word('paymentsLine')} sideWidth={440}
      side={<>
        <h3 className={`${styles.figure} ${styles.leftNow}`} style={{ margin: 0 }}>{word('left', { left: last.left_of_100 })}</h3>
        <p style={{ margin: 0 }}>{word('leftWhy')}</p>
        {gap > 1 && <p className={money.strong}>{word('yearsEarlier', { count: count[0].toUpperCase() + count.slice(1), left: first.left_of_100 })}</p>}
        {gap > 1 && more > 0 && <p className={styles.rule}>{word('rose', { more: amountInWords(more, lang)!, count, from: amount(first.total_kes), to: amount(last.total_kes) })}</p>}
        <p style={{ margin: 0 }}>{word('borrowsAgain', { left: last.left_of_100 })}</p>
      </>}
      foot={<div className={money.foot}>
        <p>{[...years.filter(year => year.status === 'early').map(year => word('isEarly', { year: year.year })), word('noBills', { note: payments.note.replace(/\.$/, '') })].join(' ')}</p>
        <SourcePages sources={[payments.sources.table, payments.sources.revenue_and_note]} />
      </div>}>
      <Key items={[{ label: word('debtPayments'), tone: 'red' }, { label: word('leftForElse'), tone: 'green' }]} />
      <ul className={styles.payments}>
        {years.map(year => {
          const paid = roundAmount(year.total_kes)!;
          return (
            <li key={year.year}>
              <b>{year.year}</b>
              <span className={styles.onlyPhone} aria-hidden='true'>{word('leftOf100', { left: year.left_of_100 })}</span>
              <div className={styles.note}>
                <TornNote wide={{ width: 628, height: 46 }} phone={{ width: 326, height: 50 }} label={word('paymentRow', { year: year.year, amount: paid, left: year.left_of_100 })}
                  pieces={[{ share: Math.max(0, 100 - year.left_of_100), tone: 'red' }, { share: Math.max(0, year.left_of_100), text: String(year.left_of_100), tone: 'green' }]} />
                <span aria-hidden='true'>{word('toDebt', { amount: paid })}</span>
              </div>
            </li>
          );
        })}
      </ul>
    </Box>
  );
}
