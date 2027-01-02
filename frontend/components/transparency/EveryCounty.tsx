'use client';

import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { Box, Button, Picker, SearchField, TornStrip } from '@/components/kit';
import { useKitWords } from '@/components/kit/useKitWords';
import type { CountiesBudget } from '@/lib/api/budgetRecords';
import { amount, billions, countyIdOf, inOrder, spentTone, type CountyFigures } from '@/lib/counties/figures';
import { FIRST_AUDIT_YEAR } from '@/lib/years';
import { findCountyLinks } from '@/lib/counties/lookup';
import { useSay } from '@/lib/counties/words';
import { MONEY_WORDS } from '@/lib/i18n/messages/transparency';
import styles from './FollowTheMoney.module.css';
import { CobPages } from './MoneyBoxes';

const ORDERS = ['lowest', 'highest', 'biggest'] as const;
type Order = typeof ORDERS[number];
/** Six show first, and four on a phone. Each press shows ten more. */
const [WIDE, PHONE, STEP] = [6, 4, 10];

/** 13.4B, 5.87B, 0.85B */
const short = (kes: number) => kes >= 9.995e9 ? amount(kes)! : billions(kes);

export default function EveryCounty({ rows, budget }: { rows: readonly CountyFigures[]; budget: CountiesBudget }) {
  const say = useSay(MONEY_WORDS);
  const kit = useKitWords();
  const [order, setOrder] = useState<Order>('lowest');
  const [words, setWords] = useState('');
  const [steps, setSteps] = useState(0);
  const list = useRef<HTMLOListElement>(null);

  const ranked = useMemo(() => order === 'biggest'
    ? [...rows].filter(row => row.money).sort((a, b) => b.money!.spending.given_kes - a.money!.spending.given_kes)
    : inOrder('spent', rows, order === 'highest').filter(row => row.money), [rows, order]);
  const looking = words.trim().length > 0;
  const found = useMemo(() => new Set(findCountyLinks(words).map(link => countyIdOf(link.name))), [words]);
  const matches = looking ? ranked.filter(row => found.has(row.id)) : ranked;
  const [wide, phone] = looking ? [matches.length, matches.length] : [WIDE + steps * STEP, PHONE + steps * STEP];
  const more = (shown: number) => Math.min(STEP, matches.length - shown);

  function showMore() {
    const before = window.matchMedia?.('(max-width: 700px)').matches ? phone : wide;
    setSteps(steps + 1);
    // Where the reader was: the first of the new ones, not a button that has moved.
    requestAnimationFrame(() => list.current?.querySelectorAll('a')[before]?.focus({ preventScroll: true }));
  }

  return (
    <Box id='county-spending-heading' title={say('everyCounty', { order: say(order).toLowerCase() })} line={say('eachNote')} meta={<div className={styles.find}>
      <SearchField label={say('find')} value={words} onChange={setWords} autoComplete='off' />
      <Picker label={say('order')} value={order} onChange={value => { setOrder(value as Order); setSteps(0); }} options={ORDERS.map(value => ({ value, label: say(value) }))} />
    </div>} foot={<>
      <CobPages sources={rows.map(row => row.money?.spending.source)} detail={budget.period.label} />
      <span className={styles.end}>{say('since', { first: FIRST_AUDIT_YEAR })}</span>
    </>}>
      <p role='status' className={styles.none}>{looking && !matches.length ? say('notFound') : ''}</p>
      <ol ref={list} className={styles.counties} data-odd={matches.slice(0, wide).length % 2 ? '' : undefined}>
        {matches.slice(0, wide).map((row, i) => <Row key={row.id} row={row} place={ranked.indexOf(row) + 1} mark={budget.spending_mark.applies} late={i >= phone} />)}
      </ol>
      {more(wide) > 0 && <div className={styles.onWide}><Button wide onClick={showMore}>{kit('showMore', { count: more(wide) })}</Button></div>}
      {more(phone) > 0 && <div className={styles.onPhone}><Button wide onClick={showMore}>{kit('showMore', { count: more(phone) })}</Button></div>}
    </Box>
  );
}

function Row({ row, place, mark, late }: { row: CountyFigures; place: number; mark: boolean; late: boolean }) {
  const say = useSay(MONEY_WORDS);
  const { spending, unpaid_bills: bills } = row.money!;
  const tone = spentTone(spending.spent_pct, mark);
  const share = (spending.spent_kes / spending.given_kes) * 100;
  const strip = (rest: string) => <TornStrip percent={share} tone={tone} text={say('spent', { amount: short(spending.spent_kes) })} restText={rest}
    label={`${say('spent', { amount: short(spending.spent_kes) })}, ${rest}`} />;
  const left = { amount: short(spending.not_spent_kes) };
  return (
    <li className={late ? styles.late : undefined}>
      <div className={styles.name}>
        <span>{place}</span><Link href={row.href} prefetch={false}>{row.name}</Link>
        <p data-tone={tone}><b>{share.toFixed(0)}</b> {say('ofHundred')}</p>
      </div>
      <div className={styles.onWide}>{strip(say('rowNotSpent', left))}</div>
      <div className={styles.onPhone}>{strip(say('rowLeft', left))}</div>
      <dl>
        <div><dt>{say('rowGiven')}</dt><dd>{short(spending.given_kes)}</dd></div>
        {row.findings && <div><dt>{say('rowFindings')}</dt><dd>{row.findings.total}</dd></div>}
        <div><dt>{say('rowBills')}</dt><dd>{bills.total_kes === null ? say('notReported') : short(bills.total_kes)}</dd></div>
      </dl>
      {row.money!.notes.filter(note => ['spent', 'budget', 'unpaid_bills'].includes(note.about)).map(note => <p key={note.text}>{note.text}</p>)}
    </li>
  );
}
