'use client';

import { useYears } from '@/components/YearsProvider';
import { ButtonLink, DidNotLoad, Loading, SourceLine, TapedNote, TextLink, TONES } from '@/components/kit';
import { KenyaFlag } from '@/components/ui/KenyaFlag';
import type { FiscalYear } from '@/lib/api/fiscalYears';
import { useQuery } from '@tanstack/react-query';
import { nationalAmount, trillions } from './homeFigures';
import { homeQueries } from './homeQueries';
import styles from './home.module.css';
import { useHomeWords } from './useHomeWords';

const borrowedShare = (plan: FiscalYear) => plan.comes_from.find(part => part.key === 'borrowing');

function Plan({ plan }: { plan: FiscalYear }) {
  const { say } = useHomeWords();
  const all = plan.spending.amount_kes;
  const taxes = plan.comes_from.find(part => part.key === 'taxes');
  const loans = borrowedShare(plan);
  const rows = [
    { word: 'taxes', kes: taxes?.amount_kes }, { word: 'fees', kes: plan.fees_and_other_income_kes },
    { word: 'borrowing', kes: loans?.amount_kes }, { word: 'grants', kes: plan.grants_kes },
  ] as const;
  const borrowed = loans && Math.round(loans.of_100);
  const source = plan.sources.main;
  return <>
    <div>
      <p className={`${styles.figure} ${styles.budgetTotal}`}>KES {nationalAmount(all)}</p>
      <p className={styles.small} style={{ marginTop: 6 }}>{plan.with_old_loans
        ? say('planned', { year: plan.year, all: nationalAmount(plan.with_old_loans.amount_kes) }) : say('plannedOnly', { year: plan.year })}</p>
    </div>
    <div className={styles.rows}>
      <h3 className={styles.sub}>{say('comesFrom')}</h3>
      {rows.map(({ word, kes }) => kes !== undefined && (
        <div key={word}><span>{say(word)}</span><b className={word === 'borrowing' ? styles.bad : undefined}>{nationalAmount(kes)}</b>
          <span className={styles.track} aria-hidden='true'><i style={{ width: `${((kes / all) * 100).toFixed(1)}%`, background: TONES[word === 'borrowing' ? 'red' : 'green'].fill }} /></span></div>
      ))}
    </div>
    {borrowed !== undefined && <div className={styles.borrowed}>
      <h3 className={styles.sub}>{say('borrowedTitle', { share: borrowed })}</h3>
      <div className={styles.taped}><TapedNote label={say('borrowedPicture', { raised: 100 - borrowed, borrowed })} big={44} wide={{ width: 298, height: 84 }} phone={{ width: 298, height: 84 }}
        pieces={[{ share: 100 - borrowed, text: String(100 - borrowed), lines: [say('fromTaxes1'), say('fromTaxes2')], tone: 'green' }, { share: borrowed, text: String(borrowed), tone: 'red' }]} />
        <span aria-hidden='true' className={styles.onNote} style={{ left: `${(100 - borrowed / 2) * 0.965}%`, bottom: '23%', fontSize: 13, transform: 'translateX(-50%)' }}>{say('borrowed')}</span></div>
      {source && <SourceLine publisher={say('budgetSummary')} page={source.page} href={source.link} />}
    </div>}
    <ButtonLink kind='main' wide href='/budget'>{say('exploreBudget')}</ButtonLink>
  </>;
}

/** The plan for this year, and how much of it is borrowed. */
export default function BudgetCard() {
  const { say } = useHomeWords();
  const query = useQuery(homeQueries.plan(useYears()));
  return (
    <section className={styles.budget} aria-labelledby='home-budget-heading'>
      <header className={styles.budgetHead}><KenyaFlag className='size-[34px] flex-none' /><h2 id='home-budget-heading'>{say('budgetTitle')}</h2></header>
      <div className={styles.budgetIn}>
        {query.isError ? <DidNotLoad onRetry={() => void query.refetch()} retrying={query.isFetching} />
          : !query.data ? <Loading height={420} /> : <Plan plan={query.data} />}
      </div>
    </section>
  );
}

const PARTS = ['interest', 'running_costs', 'development', 'counties'] as const;

/** Where every 100 shillings of the plan go. */
export function HundredShillings() {
  const { say } = useHomeWords();
  const query = useQuery(homeQueries.plan(useYears()));
  const plan = query.data;
  const interest = plan?.goes_to.find(part => part.key === 'interest');
  return (
    <section className={styles.low} aria-labelledby='home-hundred'>
      <h2 id='home-hundred'>{interest ? say('hundredTitle', { share: Math.round(interest.of_100) }) : say('interest')}</h2>
      {plan && <p className={styles.quiet}>{say('hundredLine', { year: plan.year, amount: trillions(plan.spending.amount_kes) })}</p>}
      <div className={styles.panel}>
        {query.isError ? <DidNotLoad onRetry={() => void query.refetch()} retrying={query.isFetching} />
          : !plan ? <Loading height={150} width={1160} />
            : <ul className={styles.hundred}>
              {PARTS.flatMap(key => plan.goes_to.filter(part => part.key === key)).map(part => {
                const red = part.key === 'interest';
                return (
                  <li key={part.key}><b className={`${styles.figure} ${red ? styles.bad : ''}`}>{Math.round(part.of_100)}</b><span>{say(part.key as typeof PARTS[number])}</span>
                    <div className={styles.track} aria-hidden='true'><i style={{ width: `${part.of_100}%`, background: TONES[red ? 'red' : 'green'].fill }} /></div>
                    <em>KES {nationalAmount(part.amount_kes)}</em></li>
                );
              })}
            </ul>}
        <div className={styles.panelFoot}>
          <TextLink href='/budget'>{say('ministriesSpend')}</TextLink>
          {plan?.sources.main && <SourceLine publisher={say('budgetSummary')} page={plan.sources.main.page} detail={say('plannedShort')} href={plan.sources.main.link} />}
        </div>
      </div>
    </section>
  );
}
