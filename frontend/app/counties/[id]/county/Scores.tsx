'use client';

import { useQuery } from '@tanstack/react-query';
import { Fragment, type ReactNode } from 'react';
import Link from 'next/link';
import { useYears } from '@/components/YearsProvider';
import { Box, Gaps, GradeLetter, LinkButton, NotPublished } from '@/components/kit';
import { useKitWords } from '@/components/kit/useKitWords';
import InfoSheet from '@/components/ui/InfoSheet';
import { COUNTY_NAMES, countyHref } from '@/lib/counties/figures';
import { LETTERS, type CountyLetters, type Letter } from '@/lib/counties/records';
import { useLang } from '@/lib/i18n/LangProvider';
import { yearsInWords } from '@/lib/years';
import { countyQueries } from '../countyQueries';
import { viewQuery } from '../countyView';
import styles from './County.module.css';
import { AuditSlip, moneyReason, MoneySlip } from './Grades';
import { End, LETTER_WORDS, useCountySay, waiting, type TabProps } from './shared';

/** Counties with one letter, this one first and the rest by name. */
function withLetter(letters: CountyLetters, letter: Letter, own: string) {
  return Object.keys(letters).filter(id => letters[id] === letter)
    .sort((a, b) => Number(b === own) - Number(a === own) || COUNTY_NAMES[a].localeCompare(COUNTY_NAMES[b]));
}

const names = (ids: readonly string[], own: string) => ids.map((id, i) => (
  <Fragment key={id}>{i > 0 && ', '}{id === own ? <b>{COUNTY_NAMES[id]}</b> : COUNTY_NAMES[id]}</Fragment>
));

function Ladder({ letters, own }: { letters: CountyLetters; own: string }) {
  const say = useCountySay();
  const some = (ids: readonly string[], most: number) => <>{names(ids.slice(0, most), own)}{ids.length > most && ` ${say('andMore', { count: ids.length - most })}`}</>;
  return (
    <ul className={styles.ladder}>{LETTERS.map(letter => {
      const ids = withLetter(letters, letter, own);
      return (
        <li key={letter}><GradeLetter letter={letter} size='small' />
          {ids.length ? <><span className={styles.onWide}>{some(ids, 3)}</span><span className={styles.onPhone}>{some(ids, 2)}</span></> : <span className={styles.none}>{say('none')}</span>}
          <strong>{ids.length}</strong></li>
      );
    })}</ul>
  );
}

function EveryGrade({ title, letters, own }: { title: string; letters: CountyLetters; own: string }) {
  const say = useCountySay();
  return (
    <InfoSheet title={title} trigger={props => <LinkButton {...props}>{say('everyGrade')}</LinkButton>}>
      <ul className={styles.everyGrade}>{LETTERS.map(letter => {
        const ids = withLetter(letters, letter, own);
        return (
          <li key={letter}><GradeLetter letter={letter} size='small' />
            <p>{ids.length ? ids.map((id, i) => <Fragment key={id}>{i > 0 && ', '}<Link href={`${countyHref(id)}${viewQuery({ tab: 'scores' })}`} aria-current={id === own ? 'page' : undefined}>{COUNTY_NAMES[id]}</Link></Fragment>) : say('none')}</p></li>
        );
      })}</ul>
    </InfoSheet>
  );
}

function ScoreBox({ title, short, letter, score, letters, own, slip, why }: {
  title: string; short: string; letter: Letter; score: number; letters: CountyLetters; own: string; slip: ReactNode; why: ReactNode;
}) {
  const say = useCountySay();
  const better = Object.values(letters).filter(other => other && LETTERS.indexOf(other) < LETTERS.indexOf(letter)).length;
  return (
    <Box title={title} foot={<EveryGrade title={short} letters={letters} own={own} />}>
      <div className={styles.grade} data-large=''>
        <GradeLetter letter={letter} size='large' />
        <div><h3>{say('outOf', { score: score.toFixed(0) })}</h3><p className={styles.small}>{say(better === 0 ? 'betterNone' : better === 1 ? 'betterOne' : 'better', { count: better })}</p></div>
      </div>
      {slip}
      {why && <p>{why}</p>}
      <div><h3 className={styles.subhead}>{say('all47')}</h3><Ladder letters={letters} own={own} /></div>
    </Box>
  );
}

const BANDS = { A: 'bandA', B: 'bandB', C: 'bandC', D: 'bandD', F: 'bandF' } as const;

export default function Scores({ id, name }: TabProps) {
  const say = useCountySay();
  const kit = useKitWords();
  const { lang } = useLang();
  const years = useYears();
  const about = useQuery(countyQueries.about(id));
  const audit = useQuery(countyQueries.auditGrade(id));
  const budget = useQuery(countyQueries.budget(id, years));
  const moneyLetters = useQuery(countyQueries.moneyLetters());
  const auditLetters = useQuery(countyQueries.auditLetters());
  const loading = say('loading', { county: name });
  const money = about.data?.grade;
  return <>
    <div className={styles.scores}>
      {waiting([about, budget, moneyLetters], say('moneyTitle'), loading) ?? (money
        ? <ScoreBox title={say('moneyLetter', { letter: money.letter, word: say(LETTER_WORDS[money.letter]) })} short={say('moneyTitle')} letter={money.letter} score={money.score} letters={moneyLetters.data!} own={id}
          slip={<MoneySlip grade={money} />} why={moneyReason(say, name, money, budget.data!.unpaid_bills.share_of_budget_pct)} />
        : <NotPublished title={say('moneyTitle')} reason={say('noGrade')} />)}
      {waiting([audit, auditLetters], say('auditTitle'), loading) ?? (audit.data
        ? <ScoreBox title={say('auditLetter', { letter: audit.data.letter, word: say(LETTER_WORDS[audit.data.letter]) })} short={say('auditTitle')} letter={audit.data.letter} score={audit.data.score} letters={auditLetters.data!} own={id}
          slip={<AuditSlip grade={audit.data} />} why={say('howAudit')} />
        : <NotPublished title={say('auditTitle')} reason={say('noGrade')} />)}
    </div>
    <Box title={say('lettersMean')} foot={<><span>{say('own')}</span>
      <End><InfoSheet title={say('howWorked')} trigger={props => <LinkButton {...props}>{say('howWorked')}</LinkButton>}>
        <h3 className='font-semibold'>{say('moneyTitle')}</h3><p>{say('workMoney')}</p><p>{say('workBills')}</p><p>{say('workMissing')}</p>
        <h3 className='font-semibold'>{say('auditTitle')}</h3><p>{say('workAudit')}</p><p>{say('workFindings', { years: yearsInWords(years.county_audit, lang) })}</p><p>{say('workRepeated')}</p>
      </InfoSheet></End></>}>
      <ul className={styles.bands}>{LETTERS.map(letter => (
        <li key={letter}><GradeLetter letter={letter} /><span><b>{kit(`letter${letter}`)}</b><small>{say(BANDS[letter])}</small></span></li>
      ))}</ul>
    </Box>
    <Gaps items={[{ what: say('gapGrades'), why: say('gapGradesWhy') }]} />
  </>;
}
