'use client';

import { useState } from 'react';
import { Button, TornStrip } from '@/components/kit';
import { BillMarks, FindingsBar, PersonNotes } from '@/components/county/countyPictures';
import { amount, hasFigure, isHeavy, largest, share, spentTone, whole, type CountyFigures, type Question } from '@/lib/counties/figures';
import { useSay } from '@/lib/counties/words';
import { COUNTIES_WORDS } from '@/lib/i18n/messages/countyExplorer';
import styles from './Counties.module.css';

/** How many show on a phone before "Show all". */
const FIRST = 8;

export default function CountiesList({ question, rows, order, mark, title, sort, onSort, onChoose }: {
  question: Question; rows: readonly CountyFigures[]; order: readonly CountyFigures[]; mark: boolean;
  title: string; sort: string; onSort: () => void; onChoose: (id: string) => void;
}) {
  const say = useSay(COUNTIES_WORDS);
  const [all, setAll] = useState(false);
  const most = largest(order.map(row => row.findings?.total));
  return <>
    <div className={styles.listHead}>
      <div><h3>{rows.length === order.length ? say('allCounties') : say('someCounties', { count: rows.length })}</h3><p>{title}</p></div>
      <Button onClick={onSort}>{sort} <span aria-hidden='true'>⇅</span></Button>
    </div>
    <ol className={styles.rows} data-all={all ? '' : undefined} aria-label={`${title}, ${sort}`}>
      {rows.map(row => (
        <li key={row.id}>
          <button type='button' onClick={() => onChoose(row.id)}>
            <span className={styles.place}>{hasFigure(question, row) ? order.indexOf(row) + 1 : ''}</span>
            <b>{row.name}</b>
            <RowPicture question={question} row={row} mark={mark} most={most} />
            <RowFigure question={question} row={row} mark={mark} />
          </button>
        </li>
      ))}
    </ol>
    {rows.length > FIRST && !all && <div className={styles.more}><Button wide onClick={() => setAll(true)}>{say('showAll', { count: rows.length })}</Button></div>}
  </>;
}

export function RowPicture({ question, row, mark, most }: { question: Question; row: CountyFigures; mark: boolean; most: number }) {
  const say = useSay(COUNTIES_WORDS);
  if (!hasFigure(question, row)) return <span className={styles.muted}>{question === 'bills' ? say('notReported') : ''}</span>;
  if (question === 'verdict') {
    const { serious, total } = row.findings!;
    return <FindingsBar serious={serious} total={total} most={most} label={say('seriousOf', { serious, total })} />;
  }
  const { spending, unpaid_bills: bills, people } = row.money!;
  if (question === 'spent') {
    return <TornStrip percent={spending.spent_pct!} text='' height={18} tone={spentTone(spending.spent_pct, mark)} label={say('spentSays', { percent: spending.spent_pct!.toFixed(0) })} />;
  }
  if (question === 'bills') return <BillMarks percent={bills.share_of_budget_pct!} label={say('billsSays', { amount: amount(bills.total_kes)!, percent: share(bills.share_of_budget_pct!) })} />;
  return <PersonNotes kes={people.budget_per_person_kes!} label={say('personSays', { amount: whole(people.budget_per_person_kes!) })} />;
}

function RowFigure({ question, row, mark }: { question: Question; row: CountyFigures; mark: boolean }) {
  const say = useSay(COUNTIES_WORDS);
  if (!hasFigure(question, row)) return <span className={styles.value}><small>{say('noFigure')}</small></span>;
  const wrong = (is: boolean) => is ? '' : undefined;
  if (question === 'verdict') {
    const { serious, total } = row.findings!;
    return <span className={styles.value} data-wrong={wrong(serious > 0)}>{serious}<small>{say('of', { total })}</small></span>;
  }
  const { spending, unpaid_bills: bills, people } = row.money!;
  if (question === 'spent') return <span className={styles.value} data-wrong={wrong(spentTone(spending.spent_pct, mark) === 'red')}>{spending.spent_pct!.toFixed(0)}</span>;
  if (question === 'bills') return <span className={styles.value} data-wrong={wrong(isHeavy(bills.share_of_budget_pct))}>{share(bills.share_of_budget_pct!)}<small>{amount(bills.total_kes)}</small></span>;
  return <span className={styles.value}>{whole(people.budget_per_person_kes!)}</span>;
}
