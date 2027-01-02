'use client';

import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useYears } from '@/components/YearsProvider';
import { Box, DidNotLoad, Loading, reportHref, SourceLine, Stamp } from '@/components/kit';
import { useKitWords } from '@/components/kit/useKitWords';
import type { CountyVerdicts } from '@/lib/api/auditRecords';
import type { CountiesBudget } from '@/lib/api/budgetRecords';
import { whole } from '@/lib/counties/figures';
import { useSay } from '@/lib/counties/words';
import { MONEY_WORDS } from '@/lib/i18n/messages/transparency';
import styles from './FollowTheMoney.module.css';
import { CobPages } from './MoneyBoxes';
import { LeftNote, SpentNote, WholeNote } from './StepNotes';

const ICONS = {
  given: <><path d='M3 21h18M4 10h16M12 3l9 5H3z' /><path d='M6 10v8M10 10v8M14 10v8M18 10v8' /></>,
  spent: <><rect x='3' y='6' width='18' height='12' rx='1.5' /><circle cx='12' cy='12' r='2.6' /></>,
  left: <path d='M12 3v11M7.5 10L12 14.5 16.5 10M4 18h16' />,
  checked: <><path d='M6 3h8l5 5v13H6z' /><path d='M9 14l2.5 2.5L16 12' /></>,
} as const;

const Step = ({ icon, title, picture, children }: { icon: keyof typeof ICONS; title: string; picture: ReactNode; children?: ReactNode }) => (
  <li>
    <div className={styles.mark} aria-hidden='true'><i><svg width='19' height='19' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinejoin='round' strokeLinecap='round'>{ICONS[icon]}</svg></i></div>
    <h3>{title}</h3>
    <div className={styles.art}>{picture}</div>
    {children && <p>{children}</p>}
  </li>
);

export default function FourSteps({ budget, verdicts }: { budget: CountiesBudget; verdicts: UseQueryResult<CountyVerdicts> }) {
  const say = useSay(MONEY_WORDS);
  const kit = useKitWords();
  const { county_audit: auditYear } = useYears();
  const { all_counties: { spending }, counties, period } = budget;
  const percent = (spending.spent_kes / spending.given_kes) * 100;
  const billion = (kes: number) => `${whole(kes / 1e9)}B`;
  const soFar = !period.is_full_year;
  const mostBuilding = (spending.building.given_kes - spending.building.spent_kes) * 2 > spending.not_spent_kes;

  const newest = verdicts.data?.places.flatMap(place => place.verdicts.filter(item => item.year === auditYear && item.verdict).map(item => ({ ...item, name: place.name }))) ?? [];
  const clean = newest.filter(item => item.verdict === 'clean');
  const pages = newest.flatMap(item => item.report.page ?? []);
  const [first, last] = [Math.min(...pages), Math.max(...pages)];

  return (
    <Box id='transparency-flow' title={say('every100')} meta={period.label} foot={<>
      <CobPages sources={[spending.kinds_source, spending.source]} />
      {pages.length > 0 && <span className={styles.end}><SourceLine publisher={kit('auditor')} page={first === last ? first : say('pages', { first, last })} href={reportHref(newest[0].report.url, first)} /></span>}
    </>}>
      <ol className={styles.steps}>
        <Step icon='given' title={say('given')} picture={<WholeNote label={say('givenPicture')} />}>{say('givenLine', { amount: billion(spending.given_kes), count: counties.length })}</Step>
        <Step icon='spent' title={say('spentStep')} picture={<SpentNote percent={percent} label={say('spentPicture', { percent: percent.toFixed(0) })} />}>{say('spentLine', { amount: billion(spending.spent_kes) })}</Step>
        <Step icon='left' title={say(soFar ? 'leftStepPart' : 'leftStep')} picture={<LeftNote percent={percent} soFar={soFar} label={say('leftPicture', { percent: 100 - Math.round(percent) })} />}>
          {say(soFar ? 'leftLinePart' : 'leftLine', { amount: billion(spending.not_spent_kes) })}{!soFar && mostBuilding && ` ${say('leftBuilding')}`}
        </Step>
        {newest.length > 0 ? (
          <Step icon='checked' title={say('checked')} picture={<div className={styles.stamp}><Stamp tone='warning' size='large' text={say('stamp', { count: clean.length, all: newest.length })} /></div>}>
            {clean.length === 1 ? say('checkedOne', { county: clean[0].name, year: auditYear }) : say(clean.length ? 'checkedMany' : 'checkedNone', { count: clean.length, year: auditYear })}
          </Step>
        ) : <Step icon='checked' title={say('checked')} picture={verdicts.isError
          ? <DidNotLoad retrying={verdicts.isFetching} onRetry={() => void verdicts.refetch()} /> : <Loading height={60} width={200} line={false} />} />}
      </ol>
    </Box>
  );
}
