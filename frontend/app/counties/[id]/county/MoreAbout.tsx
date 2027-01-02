'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useYears } from '@/components/YearsProvider';
import { Box, SourceLine } from '@/components/kit';
import CountyBorrowingNote from '@/components/county/CountyBorrowingNote';
import InfoSheet from '@/components/ui/InfoSheet';
import { amount, longDate } from '@/lib/counties/figures';
import type { Official } from '@/lib/counties/records';
import { useLang } from '@/lib/i18n/LangProvider';
import { countyQueries } from '../countyQueries';
import { viewQuery } from '../countyView';
import styles from './County.module.css';
import { FigureNotes, useCountySay, waiting, type TabProps } from './shared';

const Row = ({ name, says }: { name: ReactNode; says: ReactNode }) => <><b>{name}</b><span>{says}</span></>;

function Leader({ role, person }: { role: string; person: Official | null }) {
  const say = useCountySay();
  const { lang } = useLang();
  return (
    <div className={styles.leader}>
      <dt>{role}</dt>
      <dd>{person ? <>
        <b>{person.name}</b>
        <SourceLine publisher={person.publisher ?? new URL(person.url).hostname} detail={say('checked', { date: longDate(person.checked, lang) })} href={person.url} />
      </> : say('notListed')}</dd>
    </div>
  );
}

export default function MoreAbout({ id, name }: TabProps) {
  const say = useCountySay();
  const budget = useQuery(countyQueries.budget(id, useYears()));
  const about = useQuery(countyQueries.about(id));
  const title = say('more', { county: name });
  const wait = waiting([budget, about], title, say('loading', { county: name }));
  if (wait) return wait;
  const { own_income: income, stopped_projects: stopped, read_by_hand: { overdraft } } = budget.data!;
  const { governor, deputy, loans } = about.data!;
  const stoppedSays = stopped.projects === 0 ? say('stalledNone')
    : stopped.projects === null ? (stopped.cost_kes ? say('stalledCost', { amount: amount(stopped.cost_kes)! }) : stopped.absent_reason ?? say('noFigure'))
      : say(stopped.projects === 1 ? 'stalledOne' : 'stalledMany', { count: stopped.projects, amount: amount(stopped.cost_kes) ?? '' });
  return (
    <Box title={title}>
      <ul className={styles.more}>
        <li><Link href={`${viewQuery({ tab: 'money' })}#raised`}><Row name={say('raisedLocally')}
          says={income.raised_pct === null ? say('noFigure') : income.raised_pct > 100 ? say('aimedMore') : say('aimedFor', { percent: income.raised_pct.toFixed(0) })} /></Link></li>
        <li>{stopped.source
          ? <a href={stopped.source.link} target='_blank' rel='noopener noreferrer'><Row name={say('stalled')} says={stoppedSays} /></a>
          : <div><Row name={say('stalled')} says={stoppedSays} /></div>}
          <FigureNotes money={budget.data!} about={['stalled']} /></li>
        <li><InfoSheet title={say('leaders', { county: name })} trigger={props => (
          <button type='button' {...props}><Row name={say('leaders', { county: name })} says={say(governor || deputy ? 'leadersLine' : 'notListed')} /></button>
        )}><dl className={styles.leaders}><Leader role={say('governor')} person={governor} /><Leader role={say('deputy')} person={deputy} /></dl></InfoSheet></li>
        <li>{overdraft
          ? <Link href={`${viewQuery({ tab: 'money' })}#salaries`}><Row name={say('borrowing')} says={say('overdraftLine', { amount: amount(overdraft.amount_kes)! })} /></Link>
          : <InfoSheet title={say('borrowing')} trigger={props => (
            <button type='button' {...props}><Row name={say('borrowing')} says={loans.balance === null ? say('noLoans') : `KES ${amount(loans.balance)}`} /></button>
          )}><CountyBorrowingNote balance={loans.balance} absentReason={loans.absentReason} coverage={loans.coverage} asAt={loans.asAt} /></InfoSheet>}</li>
      </ul>
    </Box>
  );
}
