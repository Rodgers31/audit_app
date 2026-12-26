'use client';

import { Box, Swatch, TapedNote, TornNote, type Tone } from '@/components/kit';
import type { FiscalYear } from '@/lib/api/fiscalYears';
import { amountInWords, locale, roundAmount, shareAmount } from '@/lib/fiscal/say';
import { useLang } from '@/lib/i18n/LangProvider';
import { BUDGET_PAGE } from '@/lib/i18n/messages/budgetPage';
import { usePageWords } from '@/lib/i18n/pageWords';
import { People } from './People';
import { SourcePages } from './SourcePages';
import styles from './money.module.css';

const TONE: Record<string, Tone> = {
  taxes: 'green', fees: 'greenMid', other: 'greenPale', borrowing: 'red',
  interest: 'red', running_costs: 'green', development: 'greenMid', counties: 'greenPale', contingency: 'grey',
};
type Part = FiscalYear['comes_from'][number] | FiscalYear['goes_to'][number];

/** Rounded from the shillings. `of_100` is already rounded once, and rounding 13.46 to 13.5 and then to 14 would be wrong. */
export function wholeShare(parts: readonly Pick<Part, 'amount_kes'>[], part: Pick<Part, 'amount_kes'> | undefined) {
  const total = parts.reduce((sum, { amount_kes }) => sum + amount_kes, 0);
  return part && total > 0 ? Math.round((part.amount_kes / total) * 100) : 0;
}

/** Where 100 shillings came from and went, and one person's share. */
export function HundredShillings({ year }: { year: FiscalYear }) {
  const { lang } = useLang();
  const word = usePageWords(BUDGET_PAGE);
  const plan = year.status === 'planned';
  const { spending, share, sources } = year;
  const whole = (parts: readonly Part[], key: string) => wholeShare(parts, parts.find(part => part.key === key));
  // A part under half a shilling can't be seen or counted in whole shillings.
  const seen = (parts: readonly Part[]) => parts.filter(part => part.of_100 >= 0.5);
  const exact = (part: Part) => word('exactly', { name: word(part.key), share: part.of_100, amount: `KES ${roundAmount(part.amount_kes)}` });

  const list = (parts: readonly Part[]) => (
    <ul className={styles.rows}>
      {seen(parts).map(part => (
        <li key={part.key}>
          <Swatch tone={TONE[part.key]} />
          <span className={`${styles.figure} ${TONE[part.key] === 'red' ? styles.red : ''}`} aria-hidden='true'>{wholeShare(parts, part)}</span>
          <span aria-hidden='true'>{part.key === 'fees'
            ? <><span className={styles.onWide}>{word('fees')}</span><span className={styles.onPhone}>{word('feesPhone')}</span></>
            : word(part.key)}</span>
          <b aria-hidden='true'>KES {roundAmount(part.amount_kes)}</b>
          <span className='sr-only'>{exact(part)}</span>
        </li>
      ))}
    </ul>
  );
  const pieces = (parts: readonly Part[]) => seen(parts).map(part => ({ share: part.of_100, text: String(wholeShare(parts, part)), tone: TONE[part.key] }));
  const picture = { wide: { width: 560, height: 84 }, phone: { width: 326, height: 80 }, big: 38 };

  const foot = plan
    ? year.with_old_loans && word('withOldLoans', { amount: amountInWords(year.with_old_loans.amount_kes, lang)! })
    : [
      spending.target_kes !== null && spending.below_target_kes !== null && spending.below_target_kes > 0
        && word('target', { target: amountInWords(spending.target_kes, lang)!, below: amountInWords(spending.below_target_kes, lang)! }),
      year.status === 'early' && word('early'),
      spending.unexplained_kes !== null && Math.abs(spending.unexplained_kes) >= 1e9
        && word('unexplained', { amount: amountInWords(Math.abs(spending.unexplained_kes), lang)! }),
    ].filter(Boolean).join(' ');

  return (
    <Box id='budget-flow' title={word('flow')} meta={word(plan ? 'planned' : 'results', { year: year.year })}
      line={word(plan ? 'flowPlan' : 'flowDone', { borrowed: whole(year.comes_from, 'borrowing'), interest: whole(year.goes_to, 'interest') })}
      foot={<div className={styles.foot}>
        {foot && <p>{foot}</p>}
        <SourcePages sources={[sources.main, sources.income, sources.spending, sources.borrowing, sources.target, ...(year.with_old_loans?.sources ?? [])]} />
      </div>}>
      <div className={styles.flow}>
        <div>
          <h3 className={styles.heading}>{word(plan ? 'fromPlan' : 'fromDone')}</h3>
          <TapedNote {...picture} pieces={pieces(year.comes_from)} label={year.comes_from.map(exact).join('. ')} />
          {list(year.comes_from)}
        </div>
        <div>
          <h3 className={styles.heading}>{word(plan ? 'toPlan' : 'toDone')}</h3>
          <TornNote {...picture} pieces={pieces(year.goes_to)} label={year.goes_to.map(exact).join('. ')} />
          {list(year.goes_to)}
        </div>
      </div>
      <div className={styles.split}>
        <p>{word(plan ? 'splitPlan' : 'splitDone')}</p>
        <div className={styles.shares}>
          <div><People count={1} /><span><span className={styles.figure}>{shareAmount(share.per_person_kes)}</span><span className={styles.small}>{word('eachPerson')}</span></span></div>
          <div><People count={4} /><span><span className={styles.figure}>{shareAmount(share.per_household_kes)}</span><span className={styles.small}>{word('eachHousehold')}</span></span></div>
        </div>
        <ShareSources share={share} />
      </div>
    </Box>
  );
}

/** How many people the money is split between, and who counted them. */
export function ShareSources({ share }: { share: Pick<FiscalYear['share'], 'population' | 'population_year' | 'household_size' | 'household_size_year' | 'sources'> }) {
  const { lang } = useLang();
  const word = usePageWords(BUDGET_PAGE);
  return (
    <div className={styles.sources}>
      <SourcePages sources={[share.sources.people]} detail={word('people', { count: (share.population / 1e6).toLocaleString(locale(lang), { maximumFractionDigits: 1, minimumFractionDigits: 1 }), year: share.population_year })} />
      <SourcePages sources={[share.sources.household]} detail={word('household', { count: share.household_size, year: share.household_size_year })} />
    </div>
  );
}
