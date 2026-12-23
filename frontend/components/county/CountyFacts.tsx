'use client';

import { Fragment, type ReactNode } from 'react';
import Link from 'next/link';
import { LEVELS, LevelSwatch, PaperPile, TornStrip, type Level } from '@/components/kit';
import type { AuditFinding } from '@/lib/api/auditRecords';
import { amount, isHeavy, spentTone, whole, type CountyFigures } from '@/lib/counties/figures';
import { useSay } from '@/lib/counties/words';
import { COUNTIES_WORDS } from '@/lib/i18n/messages/countyExplorer';
import { useKitWords } from '@/components/kit/useKitWords';
import { PersonNotes } from './countyPictures';
import styles from './CountyFacts.module.css';

/** The pieces two counties are compared by. Counties and Compare draw them the same way. */

export const Figure = ({ children, wrong = false }: { children: ReactNode; wrong?: boolean }) =>
  <p className={styles.figure} data-wrong={wrong ? '' : undefined}>{children}</p>;

export function VerdictWords({ county }: { county: CountyFigures }) {
  const kit = useKitWords();
  const say = useSay(COUNTIES_WORDS);
  if (!county.verdict) return <p>{say('noFigure')}</p>;
  const { is } = county.verdict;
  return <p className={styles.verdict}><b data-verdict={is}>{kit(is)}</b><span>{kit(`${is}Why`)}</span></p>;
}

const MANY = { serious: 'seriousMany', warning: 'warningMany', note: 'noteMany' } as const;

/** All three levels on one scale. Each line opens that county's findings of that level. */
export function LevelLines({ county, most, href }: { county: CountyFigures; most: number; href: (level: Level) => string }) {
  const kit = useKitWords();
  const say = useSay(COUNTIES_WORDS);
  if (!county.findings) return <p>{say('noFigure')}</p>;
  return (
    <div className={styles.levels}>
      {LEVELS.map(level => {
        const count = county.findings![level];
        return (
          <Link key={level} href={href(level)} data-level={level} data-none={count ? undefined : ''}>
            <LevelSwatch level={level} /><span>{kit(MANY[level])}</span>{' '}
            <s>{count > 0 && <i style={{ width: `${((count / Math.max(1, most)) * 100).toFixed(1)}%` }} />}</s>
            <b>{count}<span className='sr-only'> {say('levelIn', { county: county.name })}</span></b>
            <svg width='16' height='14' viewBox='0 0 16 14' fill='none' stroke='currentColor' strokeWidth='2' aria-hidden='true'><path d='M1 7h13M9 2l5 5-5 5' /></svg>
          </Link>
        );
      })}
    </div>
  );
}

/** Two counties side by side leave little room on a phone, so a line may end after "Kshs." and never inside the number. */
const wholeAmounts = (quote: string) =>
  quote.split(/(Kshs\.)(?=\d)/).map((part, i) => <Fragment key={i}>{part}{part === 'Kshs.' && <wbr />}</Fragment>);

export function QuoteWords({ finding, year }: { finding: AuditFinding | null; year: string }) {
  const kit = useKitWords();
  const say = useSay(COUNTIES_WORDS);
  if (!finding?.plain?.quote) return <p>{say('noQuote', { year })}</p>;
  return (
    <div className={styles.quote}>
      <p data-level={finding.level}><LevelSwatch level={finding.level} />{kit(finding.level)}</p>
      <blockquote lang='en'>“{wholeAmounts(finding.plain.quote)}”</blockquote>
      {finding.amount && <p className={styles.quoteAmount}>{finding.plain.amount_label || finding.amount.label} <b>KES {amount(finding.amount.kes)}</b></p>}
    </div>
  );
}

export function SpentStrip({ county, mark }: { county: CountyFigures; mark: boolean }) {
  const say = useSay(COUNTIES_WORDS);
  const spending = county.money?.spending;
  if (!spending || spending.spent_pct === null) return <Figure>{say('noFigure')}</Figure>;
  const percent = spending.spent_pct.toFixed(0);
  const tone = spentTone(spending.spent_pct, mark);
  return <>
    <Figure wrong={tone === 'red'}>{say('ofHundred', { percent })}</Figure>
    <div className={styles.onWide}><TornStrip percent={spending.spent_pct} height={50} tone={tone} label={say('spentSays', { percent })}
      text={say('amountSpent', { amount: amount(spending.spent_kes)! })} restText={say('amountLeft', { amount: amount(spending.not_spent_kes)! })} /></div>
    <div className={styles.onPhone}><TornStrip percent={spending.spent_pct} height={26} tone={tone} text='' label={say('spentSays', { percent })} /></div>
  </>;
}

/** `most` is the tallest pile beside this one, in billions, so all are drawn to one scale. */
export function BillsPile({ county, most }: { county: CountyFigures; most: number }) {
  const say = useSay(COUNTIES_WORDS);
  const bills = county.money?.unpaid_bills;
  if (!bills || bills.total_kes === null) return <><Figure>{say('noFigure')}</Figure><p className={styles.small}>{bills?.absent_reason}</p></>;
  const text = amount(bills.total_kes)!;
  return <>
    <Figure wrong={isHeavy(bills.share_of_budget_pct)}>KES {text}</Figure>
    <PaperPile billions={bills.total_kes / 1e9} outOf={most} maxWidth={248} label={say('sheets', { amount: text })} />
  </>;
}

export function PersonBudget({ county }: { county: CountyFigures }) {
  const say = useSay(COUNTIES_WORDS);
  const each = county.money?.people.budget_per_person_kes;
  if (each == null) return <Figure>{say('noFigure')}</Figure>;
  const label = say('personSays', { amount: whole(each) });
  return <>
    <Figure>KES {whole(each)}</Figure>
    <div className={`${styles.notes} ${styles.onWide}`}><PersonNotes kes={each} label={label} /></div>
    <div className={styles.onPhone}><PersonNotes kes={each} label={label} perRow={10} /></div>
  </>;
}

export function usePeople() {
  const say = useSay(COUNTIES_WORDS);
  return (people: number | null | undefined) => people == null ? ''
    : say('people', { people: people >= 1e6 ? say('million', { number: (people / 1e6).toFixed(2) }) : whole(people) });
}
