'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useYears } from '@/components/YearsProvider';
import { Button, ButtonLink, FindingCard, LEVELS, LevelSwatch, Loading, NotPublished, PaperPile, TextLink, TornStrip, VerdictFile } from '@/components/kit';
import { PersonNotes } from '@/components/county/countyPictures';
import { usePeople } from '@/components/county/CountyFacts';
import {
  amount, hasFigure, isHeavy, largest, QUESTIONS, quoteAsked, quoteFrom, share, spentTone, whole, countyHref,
  type CountyFigures, type Question,
} from '@/lib/counties/figures';
import { useSay } from '@/lib/counties/words';
import { COUNTIES_WORDS } from '@/lib/i18n/messages/countyExplorer';
import { FIRST_AUDIT_YEAR } from '@/lib/years';
import { auditRecordQueries } from '@/lib/react-query/useAuditRecords';
import { RowPicture } from './CountiesList';
import { useKitWords } from '@/components/kit/useKitWords';
import styles from './Counties.module.css';

const LEVEL_WORD = { serious: 'serious', warning: 'warnings', note: 'notes' } as const;

/** One finding from the newest audit, for a county the reader picked. */
export function useQuote(county: CountyFigures) {
  const asked = quoteAsked(county);
  const answer = useQuery({ ...auditRecordQueries.findings(asked ?? {}), enabled: !!asked });
  return { finding: quoteFrom(answer.data?.findings), waiting: !!asked && answer.isPending && !answer.isError };
}

/** The chosen county, in place of the list: the question in full, and the other three in a line each. */
export default function CountyCard({ county, rows, order, question, mark, firstOrder, onQuestion, onClose, onChoose, onCompare }: {
  county: CountyFigures; rows: readonly CountyFigures[]; order: readonly CountyFigures[]; question: Question; mark: boolean; firstOrder: string;
  onQuestion: (question: Question) => void; onClose: () => void; onChoose: (id: string) => void; onCompare: () => void;
}) {
  const say = useSay(COUNTIES_WORDS);
  const people = usePeople();
  const at = order.indexOf(county);
  const step = (by: number) => onChoose(order[(at + by + order.length) % order.length].id);
  const most = largest(rows.map(row => row.findings?.total));
  return (
    <div className={styles.card} data-county={county.id}>
      <div className={styles.steps}>
        <Button onClick={onClose}><span aria-hidden='true'>←</span> {say('backToAll')}</Button>
        <div>
          <Button aria-label={say('previous')} onClick={() => step(-1)}><Arrow left /></Button>
          <Button aria-label={say('next')} onClick={() => step(1)}><Arrow /></Button>
        </div>
      </div>
      <div aria-live='polite'>
        <div className={styles.cardName}><h3>{county.name}</h3><TextLink href={county.href}>{say('openPage')}</TextLink></div>
        <p className={styles.muted}>{people(county.money?.people.people)}. {hasFigure(question, county) ? say('rank', { rank: at + 1, order: firstOrder.toLowerCase() }) : say('noRank')}</p>
      </div>
      <div className={styles.cardMain}><Picture county={county} rows={rows} question={question} mark={mark} /></div>
      <div className={styles.others}>
        {QUESTIONS.filter(other => other !== question).map(other => (
          <button key={other} type='button' onClick={() => onQuestion(other)}>
            <span>{say(other === 'person' ? 'personShort' : other)}</span>
            <OtherPicture question={other} county={county} mark={mark} most={most} />
            <OtherFigure question={other} county={county} mark={mark} />
          </button>
        ))}
      </div>
      <div className={styles.cardFoot}>
        <ButtonLink kind='main' href={countyHref(county.id, '?tab=auditor')}>{say('seeFindings', { count: county.newest?.total ?? '' })}</ButtonLink>
        <Button onClick={onCompare}>{say('compareWith')}</Button>
      </div>
    </div>
  );
}

const Arrow = ({ left = false }: { left?: boolean }) => (
  <svg width='18' height='18' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' aria-hidden='true'>
    <path d={left ? 'M20 12H4M10 6l-6 6 6 6' : 'M4 12h16M14 6l6 6-6 6'} />
  </svg>
);

function Picture({ county, rows, question, mark }: { county: CountyFigures; rows: readonly CountyFigures[]; question: Question; mark: boolean }) {
  const say = useSay(COUNTIES_WORDS);
  if (question === 'verdict') return <VerdictPicture county={county} rows={rows} />;
  if (!county.money) return <p>{say('noFigure')}</p>;
  const { spending, unpaid_bills: bills, people } = county.money;
  if (question === 'spent') {
    if (spending.spent_pct === null) return <p>{say('noFigure')}</p>;
    const percent = spending.spent_pct.toFixed(0);
    const [spent, left] = [amount(spending.spent_kes)!, amount(spending.not_spent_kes)!];
    const tone = spentTone(spending.spent_pct, mark);
    return <>
      <p className={styles.big} data-wrong={tone === 'red' ? '' : undefined}>{say('spentBig', { percent })}</p>
      <TornStrip percent={spending.spent_pct} height={64} tone={tone} text={say('amountSpent', { amount: spent })} restText={say('amountLeft', { amount: left })} label={say('spentSays', { percent })} />
      <p className={styles.muted}>{say('givenLine', { county: county.name, given: amount(spending.given_kes)!, left })}</p>
    </>;
  }
  if (question === 'bills') {
    if (bills.total_kes === null || bills.share_of_budget_pct === null) {
      return <NotPublished reason={bills.absent_reason ?? say('billsNone')} source={{ publisher: bills.source.publisher, page: bills.source.page, href: bills.source.link }} />;
    }
    const [owed, given] = [amount(bills.total_kes)!, amount(spending.given_kes)!];
    const percent = share(bills.share_of_budget_pct);
    return <>
      <div className={styles.piles}>
        {([['bills', owed, bills.total_kes, 'bills'], ['aYearsBudget', given, spending.given_kes, 'notes']] as const).map(([word, text, kes, kind]) => (
          <div key={word}>
            <b data-wrong={kind === 'bills' && isHeavy(bills.share_of_budget_pct) ? '' : undefined} data-kind={kind}>{text}</b>
            <PaperPile billions={kes / 1e9} outOf={Math.max(bills.total_kes!, spending.given_kes) / 1e9} kind={kind} maxWidth={150} label={`${say(word)}, KES ${text}`} />
            <span>{say(word)}</span>
          </div>
        ))}
      </div>
      <p className={styles.muted}>{say('twoPiles', { percent })}</p>
    </>;
  }
  if (people.budget_per_person_kes === null) return <p>{say('noFigure')}</p>;
  const each = whole(people.budget_per_person_kes);
  const given = rows.reduce((sum, row) => sum + (row.money?.spending.given_kes ?? 0), 0);
  const everyone = rows.reduce((sum, row) => sum + (row.money?.people.people ?? 0), 0);
  return <>
    <p className={styles.big}>{say('personBig', { amount: each })}</p>
    <PersonNotes kes={people.budget_per_person_kes} label={say('personSays', { amount: each })} />
    <p className={styles.muted}>{say('noteLine', { average: whole(given / Math.max(1, everyone)) })}</p>
  </>;
}

function VerdictPicture({ county, rows }: { county: CountyFigures; rows: readonly CountyFigures[] }) {
  const say = useSay(COUNTIES_WORDS);
  const { county_audit: auditYear } = useYears();
  const { finding, waiting } = useQuote(county);
  if (!county.verdict || !county.findings) return <p>{say('noFigure')}</p>;
  const { is } = county.verdict;
  const alike = rows.filter(row => row.verdict?.is === is).length;
  return <>
    <div className={styles.verdict}>
      <VerdictFile verdict={is} above={say('accountsOf')} name={county.name} year={auditYear} size='small' />
      <div>
        <p><b>{county.findings.total}</b> {say('findingsSince', { first: FIRST_AUDIT_YEAR })}</p>
        <LevelLinks county={county} />
        <p className={styles.muted}>{is === 'clean' && alike === 1 ? say('onlyClean') : say(alike < 10 ? 'onlyVerdict' : 'sameVerdict', { count: alike })}</p>
      </div>
    </div>
    {finding ? <FindingCard finding={finding} showYear /> : waiting && <Loading height={150} line={false} />}
  </>;
}

/** 28 serious, 158 warnings, 17 notes. Each opens the county's findings of that level, in every year. */
export function LevelLinks({ county }: { county: CountyFigures }) {
  const say = useSay(COUNTIES_WORDS);
  return (
    <p className={styles.levelLinks}>
      {LEVELS.map(level => (
        <Link key={level} href={countyHref(county.id, `?tab=auditor&year=all&level=${level}`)} data-level={level}>
          <LevelSwatch level={level} /><span><b>{county.findings![level]}</b> {say(LEVEL_WORD[level])}</span>
        </Link>
      ))}
    </p>
  );
}

function OtherPicture({ question, county, mark, most }: { question: Question; county: CountyFigures; mark: boolean; most: number }) {
  if (question === 'verdict') return <i className={styles.verdictBar} data-verdict={county.verdict?.is} aria-hidden='true' />;
  if (!hasFigure(question, county)) return <span />;
  return <span aria-hidden='true'><RowPicture question={question} row={county} mark={mark} most={most} /></span>;
}

function OtherFigure({ question, county, mark }: { question: Question; county: CountyFigures; mark: boolean }) {
  const say = useSay(COUNTIES_WORDS);
  const kit = useKitWords();
  if (question === 'verdict') return <strong className={styles.verdictName} data-verdict={county.verdict?.is}>{county.verdict ? kit(county.verdict.is) : say('noFigure')}</strong>;
  if (!hasFigure(question, county)) return <strong>{say('noFigure')}</strong>;
  const { spending, unpaid_bills: bills, people } = county.money!;
  if (question === 'spent') return <strong data-wrong={spentTone(spending.spent_pct, mark) === 'red' ? '' : undefined}>{say('ofHundred', { percent: spending.spent_pct!.toFixed(0) })}</strong>;
  if (question === 'bills') return <strong data-wrong={isHeavy(bills.share_of_budget_pct) ? '' : undefined}>{amount(bills.total_kes)}</strong>;
  return <strong>{whole(people.budget_per_person_kes!)}</strong>;
}

