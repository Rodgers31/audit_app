'use client';

import { SourcePages } from '@/components/budget/SourcePages';
import { Box, LinkButton, TextLink } from '@/components/kit';
import type { DebtOverview } from '@/lib/api/debtRecords';
import type { Unpaid, UnpaidBills as UnpaidBillsSide } from '@/lib/debt/pageQueries';
import { fullDate, roundAmount } from '@/lib/fiscal/say';
import { useLang } from '@/lib/i18n/LangProvider';
import { serverName } from '@/lib/i18n/messages/budgetPage';
import { DEBT_PAGE, type DebtWord } from '@/lib/i18n/messages/debtPage';
import { usePageWords } from '@/lib/i18n/pageWords';
import styles from './debt.module.css';

/** Bills nobody has paid yet. They are not in the debt total. */
export function UnpaidBills({ unpaid }: { unpaid: Unpaid }) {
  const { lang } = useLang();
  const word = usePageWords(DEBT_PAGE);
  const { national, counties } = unpaid;
  const biggest = counties.biggest && counties.kes ? { name: counties.biggest.name, pct: Math.round((counties.biggest.kes / counties.kes) * 100) } : null;
  const side = (name: DebtWord, { kes, as_of, why, source }: UnpaidBillsSide, more: React.ReactNode) => (
    <div>
      <h3 className={styles.muted} style={{ margin: 0 }}>{word(name)}</h3>
      <span className={styles.figure}>{kes === null ? word('notPublished') : `KES ${roundAmount(kes, 1)}`}</span>
      <p>{kes === null ? why && serverName(why, lang) : more}</p>
      <SourcePages sources={[source]} detail={as_of ? fullDate(as_of, lang) : undefined} />
    </div>
  );
  return (
    <Box id='pending-bills' title={word('unpaid')}>
      <div className={styles.two}>
        {side('national', national, word('nationalWho'))}
        {side('counties', counties, <>
          {biggest && `${biggest.pct >= 48 && biggest.pct <= 52 ? word('half', { county: biggest.name }) : word('part', { pct: biggest.pct, county: biggest.name })} `}
          <TextLink href='/counties'>{word('seeCounties')}</TextLink>
        </>)}
      </div>
    </Box>
  );
}

/** Every other total a reader may meet, and why it differs. */
export function OtherTotals({ debt, loanTotal, onSeeLoans }: { debt: DebtOverview; loanTotal: number | null; onSeeLoans: () => void }) {
  const { lang } = useLang();
  const word = usePageWords(DEBT_PAGE);
  const others = debt.other_totals.flatMap(total => {
    const kes = total.key === 'loan_list' ? loanTotal : total.amount_kes;
    return kes === null ? [] : [{ ...total, kes, why: lang === 'sw' && total.key in DEBT_PAGE ? word(total.key as DebtWord) : total.why }];
  });
  return (
    <Box id='debt-totals' flush title={word('different')}>
      <ul className={styles.totals}>
        <li><span className={styles.figure}>{roundAmount(debt.total.amount_kes)}</span><span>{word('newest')}</span><SourcePages sources={[debt.total.source]} detail={fullDate(debt.total.as_of, lang)} /></li>
        {others.map(total => (
          <li key={total.key}><span className={styles.figure}>{roundAmount(total.kes)}</span><span>{total.why}</span>
            {total.source ? <SourcePages sources={[total.source]} detail={total.as_of ? fullDate(total.as_of, lang) : undefined} /> : <span><LinkButton onClick={onSeeLoans}>{word('seeLoans')}</LinkButton></span>}</li>
        ))}
      </ul>
    </Box>
  );
}
