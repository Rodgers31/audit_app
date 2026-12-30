'use client';

import { InAndOutGrid, MoneyParts, type MoneyPart } from '@/components/county/MoneyParts';
import { Box, Building, NotPublished, SourceLine, TapedNote, TornNote, TornStrip } from '@/components/kit';
import type { BudgetSource, CountiesBudget } from '@/lib/api/budgetRecords';
import { billions, spentTone, whole } from '@/lib/counties/figures';
import { pagesOf } from '@/lib/counties/pages';
import { useSay } from '@/lib/counties/words';
import { MONEY_WORDS } from '@/lib/i18n/messages/transparency';
import styles from './FollowTheMoney.module.css';

type BoxProps = { budget: CountiesBudget };
/** 236.0B: these are all in the tens or hundreds of billions. */
const one = (kes: number) => `${(kes / 1e9).toFixed(1)}B`;
const round = (kes: number) => whole(kes / 1e9);

/** The Controller of Budget's pages that some figures are printed on. */
export function CobPages({ sources, detail }: { sources: readonly (BudgetSource | null | undefined)[]; detail?: string }) {
  const say = useSay(MONEY_WORDS);
  const { pages, link } = pagesOf(sources);
  const page = pages.length > 1 ? `${pages.slice(0, -1).join(', ')} ${say('and')} ${pages[pages.length - 1]}` : pages[0];
  return <span className={styles.source}><SourceLine publisher={say('cob')} page={page} detail={detail} href={link} /></span>;
}

export function CameInWentOut({ budget: { all_counties: { spending, money_in: got }, period } }: BoxProps) {
  const say = useSay(MONEY_WORDS);
  const { salaries_kes: salaries, running_costs_kes: running, building } = spending;
  const known = got.total_kes !== null;
  const cameIn = ([
    { label: say('national'), kes: got.from_national_kes, tone: 'green' }, { label: say('raised'), kes: got.raised_here_kes, tone: 'greenMid' },
    { label: say('grantsAndLeft'), kes: got.grants_kes !== null && got.left_from_last_year_kes !== null ? got.grants_kes + got.left_from_last_year_kes : null, tone: 'greenPale' },
    { label: say('neverCame'), kes: got.never_came_kes },
  ] as const).filter((part): part is typeof part & { kes: number } => !!part.kes);
  const wentOut = ([
    { label: say('salaries'), kes: salaries, tone: 'green' }, { label: say('running'), kes: running, tone: 'greenMid' },
    { label: say('building'), kes: building.spent_kes, tone: 'greenPale' }, { label: say(period.is_full_year ? 'notSpent' : 'notSpentYet'), kes: spending.not_spent_kes, tone: 'left' },
  ] as const).filter((part): part is typeof part & { kes: number } => !!part.kes);
  const pieces = (parts: readonly MoneyPart[]) => parts.flatMap(({ kes, tone }) => tone ? [{ share: kes, text: round(kes), tone }] : []);
  const says = (parts: readonly MoneyPart[]) => parts.map(part => `${part.label}, KES ${one(part.kes)}`).join('. ');
  const most = salaries !== null && running !== null && salaries > Math.max(running, building.spent_kes);
  return (
    <Box title={say(most ? 'salariesMost' : 'inAndOut')} line={say(known ? 'bothNotes' : 'oneNote', { amount: round(spending.given_kes) })} meta={period.label} foot={<>
      {got.grants_kes !== null && got.left_from_last_year_kes !== null && <span>
        {say('grantsWere', { grants: one(got.grants_kes), left: one(got.left_from_last_year_kes) })}{got.other_kes ? ` ${say('smaller')}` : ''}
      </span>}
      <span className={styles.end}><CobPages sources={[spending.kinds_source, spending.source, got.source]} /></span>
    </>}>
      <InAndOutGrid>
        <MoneyParts title={say('cameIn')} parts={cameIn} figure={round} value={one} picture={known
          ? <TapedNote pieces={pieces(cameIn)} gap={got.never_came_kes ? { share: got.never_came_kes, text: round(got.never_came_kes) } : undefined} label={says(cameIn)} big={38} />
          : <NotPublished reason={got.absent_reason ?? say('noFigure')} />} />
        <MoneyParts title={say('wentOut')} parts={wentOut} figure={round} value={one} picture={<TornNote pieces={pieces(wentOut)} label={says(wentOut)} big={38} />} />
      </InAndOutGrid>
    </Box>
  );
}

export function BuildingMoney({ budget: { all_counties: { spending }, period, spending_mark: mark } }: BoxProps) {
  const say = useSay(MONEY_WORDS);
  const { building, salaries_and_running_costs: running } = spending;
  const share = (part: typeof running) => (part.spent_kes / part.given_kes) * 100;
  const percent = share(building).toFixed(0);
  const half = Math.abs(share(building) - 50) <= 7;
  const wrong = spentTone(share(building), mark.applies) === 'red';
  return (
    <Box title={say(half ? 'buildingHalf' : 'buildingSpent', { percent })} meta={period.label}
      foot={<><span>{say('oneBlock')}</span><span className={styles.end}><CobPages sources={[spending.kinds_source, spending.source]} /></span></>}>
      <div className={styles.building}>
        <Building percent={share(building)} label={say('blocks', { percent })} maxWidth={430} />
        <div className={styles.shares}>
          <div><p className={styles.big} data-wrong={wrong ? '' : undefined}>{say('ofEvery', { percent })}</p>
            <p>{say('forBuilding', { spent: one(building.spent_kes), given: one(building.given_kes) })}</p></div>
          <div><p><b>{say('ofEvery', { percent: share(running).toFixed(0) })}</b> {say('forSalaries')}</p>
            <TornStrip percent={share(running)} tone='green' height={48} text={say('spent', { amount: one(running.spent_kes) })} label={`${say('ofEvery', { percent: share(running).toFixed(0) })}: ${say('spent', { amount: one(running.spent_kes) })}`} /></div>
        </div>
      </div>
    </Box>
  );
}

export function StoppedProjects({ budget: { all_counties: { stopped_projects: all, spending }, counties, period } }: BoxProps) {
  const say = useSay(MONEY_WORDS);
  if (all.cost_kes === null) {
    return <NotPublished title={say('stoppedNoCount')} reason={all.absent_reason ?? say('noFigure')} source={{ publisher: say('cob'), page: null, detail: period.label, href: (all.source ?? spending.source).url }} />;
  }
  const known = counties.flatMap(({ id, name, stopped_projects: own }) => own.cost_kes === null ? [] : [{ id, name, ...own, cost: own.cost_kes }]);
  const top = [...known].sort((a, b) => b.cost - a.cost).slice(0, 2);
  const most = Math.max(...known.map(county => county.projects ?? -1));
  const paid = (kes: number | null) => kes ? say('paidAlready', { amount: billions(kes) }) : '';
  return (
    <Box title={all.projects === null ? say('stoppedNoCount') : say('stopped', { count: all.projects })} meta={period.label}
      foot={<><span>{say('selfReported')}</span><span className={styles.end}><CobPages sources={[...counties.map(county => county.stopped_projects.source), all.source]} /></span></>}>
      <ul className={styles.stopped}>
        <li><span>{say('allCounties')}</span><p className={styles.big}>KES {billions(all.cost_kes)}</p><p>{say('meantToCost')} {paid(all.paid_kes)}</p></li>
        {top.map(county => (
          <li key={county.id}><span>{county.name}</span><p className={styles.big} data-wrong=''>KES {billions(county.cost)}</p><p>
            {county.projects !== null && county.projects === most ? say('mostStopped', { count: county.projects })
              : [county.projects !== null && say(county.projects === 1 ? 'oneStopped' : 'someStopped', { count: county.projects }), paid(county.paid_kes)].filter(Boolean).join(' ')}
          </p></li>
        ))}
      </ul>
    </Box>
  );
}
