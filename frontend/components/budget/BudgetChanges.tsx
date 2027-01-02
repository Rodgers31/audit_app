'use client';

import { Box, NotPublished, SmallNotes } from '@/components/kit';
import type { NationalBudget } from '@/lib/api/budgetRecords';
import { amountInWords, inWords, monthYear, roundAmount } from '@/lib/fiscal/say';
import { useLang } from '@/lib/i18n/LangProvider';
import { BUDGET_PAGE, serverName, type BudgetWord } from '@/lib/i18n/messages/budgetPage';
import { usePageWords } from '@/lib/i18n/pageWords';
import { SourcePages } from './SourcePages';
import styles from './money.module.css';

const EACH = 200e9;

/** How often Parliament changed the budget after approving it. Nothing to show when it was never changed, and the reason when we don't know. */
export function BudgetChanges({ budget, year }: { budget: NationalBudget; year: string }) {
  const { lang } = useLang();
  const word = usePageWords(BUDGET_PAGE);
  const { stages, change_kes, counts_old_loans_repaid, source, absent_reason } = budget.budget_stages;
  if (!stages.length || change_kes === null) return absent_reason ? <NotPublished title={word('changedUnknown')} reason={serverName(absent_reason, lang)} /> : null;
  const times = stages.length - 1;
  if (times < 1) return null;
  const name = (i: number) => i === 0 ? word('approved', { when: monthYear(budget.period.covers_from, lang) })
    : `change${i}` in BUDGET_PAGE ? word(`change${i}` as BudgetWord) : stages[i].name;
  const notes = (kes: number, i: number, phone: boolean) => (
    <span className={phone ? styles.onPhone : styles.onWide}>
      <SmallNotes value={kes} each={EACH} tone={i === times ? 'green' : 'greenMid'} perRow={phone ? 16 : 28}
        noteWidth={phone ? 16 : 24} noteHeight={phone ? 12 : 18} label={`KES ${roundAmount(kes)}`} />
    </span>
  );
  return (
    <Box title={word(times === 1 ? 'changedOnce' : times === 2 ? 'changedTwice' : 'changedMany', { count: inWords(times, lang) })} meta={year}
      line={[word('changedNote', { each: EACH / 1e9 }), counts_old_loans_repaid && word('changedCounts')].filter(Boolean).join(' ')}
      foot={<div className={styles.foot}>
        <p className={styles.footStrong}>{word(change_kes > 0 ? 'endedBigger' : change_kes < 0 ? 'endedSmaller' : 'endedSame', { amount: amountInWords(Math.abs(change_kes), lang)! })}</p>
        <SourcePages sources={[source]} />
      </div>}>
      <ul className={styles.changes}>
        {stages.map((stage, i) => (
          <li key={stage.stage}><span>{name(i)}</span><span>{notes(stage.amount_kes, i, false)}{notes(stage.amount_kes, i, true)}</span><span>{roundAmount(stage.amount_kes)}</span></li>
        ))}
      </ul>
    </Box>
  );
}
