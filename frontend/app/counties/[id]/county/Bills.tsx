'use client';

import { BillsBesideBudget, NotPublished, type PileAge } from '@/components/kit';
import type { CountyBudget } from '@/lib/api/budgetRecords';
import { amount, billions, isHeavy, largest } from '@/lib/counties/figures';
import styles from './County.module.css';
import { CobLine, useCountySay, type CountySay } from './shared';

const AGES = [
  ['over_3_years_kes', 'over3', 3], ['from_2_to_3_years_kes', 'to3', 2], ['from_1_to_2_years_kes', 'to2', 1], ['under_1_year_kes', 'under1', 0],
] as const;

/** From the oldest up. Empty when the report gives no ages. */
export const billAges = (money: CountyBudget) => AGES.flatMap(([field, word, age]) => {
  const kes = money.unpaid_bills_by_age[field];
  return kes === null ? [] : [{ kes, word, age }];
});

export function billsTitle(say: CountySay, county: string, percent: number | null) {
  if (percent === null) return say('billsOf', { county });
  if (percent > 200) return say('billsMoreThanTwice', { county });
  if (percent >= 175) return say('billsTwice', { county });
  if (percent > 100) return say('billsMore', { county });
  const count = Math.round(percent);
  return percent < 1 ? say('billsLittle', { county }) : count === 1 ? say('billsOne', { county }) : say('billsShare', { county, count });
}

export function howOld(say: CountySay, money: CountyBudget): string | null {
  const { unpaid_bills_by_age: ages, unpaid_bills: { total_kes: total } } = money;
  if (ages.over_3_years_kes === null || !total) return ages.absent_reason;
  const percent = (ages.over_3_years_kes / total) * 100;
  if (percent > 50) return say('halfOld');
  if (ages.over_3_years_kes === 0) return say('noneOld');
  return percent < 1 ? say('littleOld') : say('partOld', { percent: percent.toFixed(0) });
}

const pileAmount = (kes: number) => amount(kes) ?? '';

/** Small counties have a few billion in all, so their sheets stand for less and the pile still shows. */
const sheetOf = (money: CountyBudget) =>
  largest([money.unpaid_bills.total_kes, money.spending.given_kes]) > 20e9 ? { kes: 1e9, word: 'oneBillion' } as const : { kes: 1e8, word: 'hundredMillion' } as const;

export function BillsPicture({ money }: { money: CountyBudget }) {
  const say = useCountySay();
  const total = money.unpaid_bills.total_kes;
  if (total === null) return <NotPublished reason={money.unpaid_bills.absent_reason ?? say('noFigure')} />;
  const given = money.spending.given_kes;
  const sheet = sheetOf(money).kes;
  // Ages that add up to more than the bills can't be parts of the pile. The words beside it say so.
  const ages = billAges(money);
  const drawn = ages.reduce((sum, { kes }) => sum + kes, 0) <= total * 1.001 ? ages.filter(({ kes }) => kes > 0) : [];
  const undated = money.unpaid_bills_by_age.no_age_given_kes ?? 0;
  const parts: PileAge[] = drawn.map(({ kes, word, age }) => ({ label: say(word), billions: kes / sheet, text: pileAmount(kes), age }));
  if (parts.length && undated > 0) parts.push({ label: say('undated'), billions: undated / sheet, text: pileAmount(undated), age: null });
  return <BillsBesideBudget label={say('billsPicture', { bills: pileAmount(total), budget: pileAmount(given) })}
    bills={{ text: billions(total), caption: say('bills'), billions: total / sheet, ages: parts }}
    budget={{ text: billions(given), caption: say('budget'), billions: given / sheet }} />;
}

export function BillsFacts({ money, sheets = true }: { money: CountyBudget; sheets?: boolean }) {
  const say = useCountySay();
  const { unpaid_bills: bills, unpaid_bills_by_age: ages, notes } = money;
  const undated = ages.no_age_given_kes ?? 0;
  const old = howOld(say, money);
  return <>
    {bills.total_kes !== null && <p className={styles.big} data-wrong={isHeavy(bills.share_of_budget_pct) ? '' : undefined}>KES {billions(bills.total_kes)}</p>}
    {old && <p>{old}</p>}
    {sheets && bills.total_kes !== null && <p>{say('oneSheet', { unit: say(sheetOf(money).word) })}</p>}
    {undated > 0 && <p className={styles.small}>{say('noDate', { amount: amount(undated)! })}</p>}
    {bills.total_kes !== null && bills.assembly_kes === null && bills.assembly_absent_reason && <p className={styles.small}>{bills.assembly_absent_reason}</p>}
    {notes.filter(note => note.about.startsWith('unpaid_bills')).map(note => <p key={note.text} className={styles.small}>{note.text}</p>)}
    <CobLine source={bills.source} />
  </>;
}
