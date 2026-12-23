'use client';

import { Fragment, useId } from 'react';
import { Box, FindingCard, SmallNotes, SourceLine, shortAmount } from '@/components/kit';
import { COUNTY_PROBLEMS, POPULAR_REPORT, YEAR, type CountyProblem } from '@/data/pages/audits';
import { AUDITS_PAGE_WORDS } from '@/lib/i18n/messages/audits';
import { asFinding, type Reports } from './reports';
import { useSay, useWords } from './words';
import styles from './audits.module.css';

const BILLION = 1e9;
/** The auditor writes 36 billion, not 36.00. */
const amount = (kes: number) => shortAmount(kes)!.replace(/\.00(?=[A-Z])/, '');

export default function CountyMoney({ chosen, onChoose, reports }: { chosen: number; onChoose: (index: number) => void; reports: Reports }) {
  const word = useWords(AUDITS_PAGE_WORDS);
  const say = useSay();
  const own = useId();
  const how = (problem: CountyProblem) => (problem.counties ? word('countiesIn', { count: problem.counties }) : say(problem.where!));
  const popular = (pages: string) => ({ publisher: word('auditor'), detail: word('popularPage', { page: pages }), href: `${POPULAR_REPORT}#page=${pages.split(' ')[0]}` });

  return (
    <Box flush title={word('moneyTitle')} line={word('moneyLine')} meta={YEAR}
      foot={<div className={styles.foot}><span>{word('dontAdd')}</span><SourceLine {...popular(word('to', { from: 26, to: 32 }))} /></div>}>
      <div className={styles.problems} style={{ gridTemplateRows: `repeat(${COUNTY_PROBLEMS.length}, max-content) 1fr` }}>
        {COUNTY_PROBLEMS.map((problem, i) => {
          const on = i === chosen;
          const total = amount(problem.kes);
          return (
            <Fragment key={problem.name}>
              <button type='button' aria-expanded={on} aria-controls={on ? `${own}-problem` : undefined} onClick={() => onChoose(i)}>
                <span className={styles.problemHead}><b>{say(problem.name)}</b><strong>{total}</strong></span>
                <span className={styles.onWide}><SmallNotes value={problem.kes / BILLION} each={1} perRow={36} tone='red' noteWidth={9} noteHeight={9} label={word('notes', { amount: total })} /></span>
                <span className={styles.onPhone}><SmallNotes value={problem.kes / BILLION} each={1} perRow={23} tone='red' noteWidth={11} noteHeight={9} label={word('notes', { amount: total })} /></span>
                <span className={styles.problemWhere}>{how(problem)}</span>
              </button>
              {on && <div id={`${own}-problem`} className={styles.problem}>
                <h3>{say(problem.name)}</h3>
                <p>{say(problem.says)}</p>
                {problem.worst ? (
                  <div role='img' className={styles.worst} aria-label={word('worstOf', { county: problem.worst.name, part: amount(problem.worst.kes), all: total })}>
                    <div style={{ width: `${((problem.worst.kes / problem.kes) * 100).toFixed(1)}%` }}><span>{problem.worst.name}</span><b>{amount(problem.worst.kes)}</b></div>
                    <b>{word('inAll', { amount: total })}</b>
                  </div>
                ) : (
                  <div className={`${styles.worst} ${styles.whole}`}><b>KES {total}</b><span>{how(problem)}</span></div>
                )}
                {(problem.worst?.line ?? problem.line) && <p><b>{say(problem.worst?.line ?? problem.line!)}</b></p>}
                <SourceLine {...popular(problem.pages.replace(/(\d+) and (\d+)/, (_, first, last) => word('and', { first, last })))} />
                <div className={styles.example}><h4>{word('example')}</h4><FindingCard showYear finding={asFinding(problem.example, reports, YEAR, 'county')} /></div>
              </div>}
            </Fragment>
          );
        })}
      </div>
    </Box>
  );
}
