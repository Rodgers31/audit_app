'use client';

import { Bar, ButtonLink, DidNotLoad, FindingCard, FindingYears, GradeLetter, Key, Loading, LoadingFigure, TextLink, type Tone } from '@/components/kit';
import { COUNTY_LINKS } from '@/lib/counties/lookup';
import { normalizeCountyName } from '@/lib/counties/regions';
import type { HomeWord } from '@/lib/i18n/messages/home';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { BILLS_MARK, countyAmount, longDate, type HomeData, type Question } from './homeFigures';
import { homeQueries, letterFor, levelFor } from './homeQueries';
import styles from './home.module.css';
import { useHomeWords } from './useHomeWords';

const VERDICT_MARK = { clean: 'var(--kit-grade-good)', parts: 'var(--kit-amber)', wrong: 'var(--kit-red)', unjudged: 'rgb(var(--c-neutral-text))' } as const;
const markOf = (tone: Tone) => ({ red: 'var(--kit-red)', amber: 'var(--kit-amber)', green: 'var(--kit-grade-good)', grey: 'var(--kit-grey)' } as Partial<Record<Tone, string>>)[tone];

function Years({ id, name, counts, height = 96 }: { id: string; name: string; counts: HomeData['counts']; height?: number }) {
  const { say } = useHomeWords();
  const years = counts?.of[id]?.years;
  return (
    <div className={styles.years}>
      <h4>{say('yearByYear', { county: name })}</h4>
      {years ? <>
        <FindingYears years={years} height={height} />
        <Key items={[{ label: say('serious'), tone: 'red' }, { label: say('warning'), tone: 'amber' }, { label: say('note'), tone: 'grey' }]} />
        <p className={styles.small}>{say('seriousMeans')}</p>
      </> : <Loading height={150} />}
    </div>
  );
}
export { Years as CountyYears };

function Wrote({ id, name, data }: { id: string; name: string; data: HomeData }) {
  const { say } = useHomeWords();
  const count = data.counts?.of[id];
  const now = count?.years.at(-1);
  const all = now ? now.serious + now.warning + now.note : 0;
  const query = useQuery({ ...homeQueries.county(id, now?.year ?? '', levelFor(now?.serious ?? 0)), enabled: !!now && all > 0 });
  const link = COUNTY_LINKS.find(county => normalizeCountyName(county.name) === normalizeCountyName(name));
  const shown = query.data;
  return (
    <div className={styles.wrote}>
      <div>
        <h4>{say('wroteAbout', { county: name })}</h4>
        {now ? <p className={styles.small}>{all === 0 ? say('noneOf', { year: now.year }) : <>
          {say(shown?.length === 1 ? 'oneOf' : 'twoOf', { all, year: now.year })}
          {now.serious ? <>. <b className={styles.bad}>{now.serious === 1 ? say('oneSerious') : say('manySerious', { count: now.serious })}</b>.</> : say('noneSerious')}
        </>}</p> : <LoadingFigure width='28ch' />}
      </div>
      <div className={styles.cards}>
        {query.isError ? <DidNotLoad onRetry={() => void query.refetch()} retrying={query.isFetching} />
          : shown ? shown.map(finding => <FindingCard key={finding.key} finding={finding} action={finding.amount ? undefined : <span className={styles.small}>{say('noAmount')}</span>} />)
            : (all > 0 || !now) && <Loading height={440} width={400} />}
      </div>
      {count && link && <div><TextLink href={`/counties/${link.slug}?tab=auditor`}>{say('allFindings', { count: count.total, year: count.years[0].year })}</TextLink></div>}
    </div>
  );
}

function Grades({ name, href }: { name: string; href: string }) {
  const { say } = useHomeWords();
  const money = useQuery(homeQueries.moneyLetters());
  const audit = useQuery(homeQueries.auditLetters());
  const grade = (query: typeof money, title: HomeWord) => {
    const letter = letterFor(query.data, name);
    return (
      <div>
        {letter ? <GradeLetter letter={letter} /> : <span className={styles.quiet} aria-hidden='true'>–</span>}
        <span className={styles.gradeWords}><span>{say(title)}</span><b>{letter ? say(`letter${letter}`) : query.isPending ? <LoadingFigure /> : say('noGrade')}</b></span>
      </div>
    );
  };
  return <>
    <div className={styles.grades}>{grade(money, 'moneyManagement')}{grade(audit, 'auditRecord')}</div>
    <p className={`${styles.small} ${styles.gradesNote}`}>{say('ourGrades')} <a href={`${href}?tab=accountability`}>{say('gradesMean')}</a></p>
  </>;
}

/** One county: the answer to the chosen question first, then the rest. */
export default function CountyReport({ id, name, question, data, budgetsQuery, verdictsQuery }: {
  id: string; name: string; question: Question; data: HomeData; budgetsQuery: { isError: boolean; isFetching: boolean; refetch: () => unknown }; verdictsQuery: { isError: boolean; isFetching: boolean; refetch: () => unknown };
}) {
  const { lang, say } = useHomeWords();
  const { budgets, verdicts, counts } = data;
  const county = budgets?.counties.find(row => row.id === id);
  const verdict = verdicts?.of[id];
  const link = COUNTY_LINKS.find(row => normalizeCountyName(row.name) === normalizeCountyName(name));
  const href = `/counties/${link?.slug ?? id}`;
  const spentPct = county?.spentPct ?? null;
  const mark = budgets?.mark ?? null;
  const low = spentPct !== null && mark !== null && spentPct < mark;
  const spentTone: Tone = !low ? 'green' : spentPct < 65 ? 'red' : 'amber';
  const owedPct = county?.owedPct ?? null;
  const heavy = owedPct !== null && owedPct > BILLS_MARK;
  const billsTone: Tone = owedPct === null ? 'grey' : heavy ? 'red' : owedPct > 10 ? 'amber' : 'green';
  const asOf = budgets && longDate(budgets.billsSource.asOf, lang);
  const budgetGap = budgetsQuery.isError ? <DidNotLoad onRetry={() => void budgetsQuery.refetch()} retrying={budgetsQuery.isFetching} /> : <Loading height={70} />;

  const same = verdict && verdicts ? verdicts.counts[verdict] : 0;
  const everyone = verdicts?.counts.total ?? 47;
  const big: Record<Question, ReactNode> = {
    verdict: <div className={styles.big} style={{ '--mark': verdict ? VERDICT_MARK[verdict] : 'var(--kit-grey)' } as React.CSSProperties}>
      {verdicts ? <>
        <h4>{say('verdictYear', { year: verdicts.year })}</h4>
        <p className={`${styles.figure} ${styles.bigWords} ${verdict === 'wrong' ? styles.bad : ''}`}>{verdict ? say(`${verdict}Full`) : say('notReported')}</p>
        {verdict && <p className={styles.quiet}>{say('overall', { county: name })} {same === 1 ? say('oneGot', { all: everyone }) : say(same <= 5 ? 'fewGot' : 'manyGot', { count: same, all: everyone })}</p>}
      </> : verdictsQuery.isError ? <DidNotLoad onRetry={() => void verdictsQuery.refetch()} retrying={verdictsQuery.isFetching} /> : <Loading height={70} />}
    </div>,
    spent: <div className={styles.big} style={{ '--mark': markOf(spentTone) } as React.CSSProperties}>
      {budgets && county ? <>
        <h4>{say('spentYear', { year: budgets.year })}</h4>
        <p className={`${styles.figure} ${styles.bigFigure} ${low ? styles.bad : ''}`}>{spentPct === null ? say('notReported') : `${Math.round(spentPct)}%`}</p>
        {spentPct !== null && <div className={styles.bigBar}><Bar percent={spentPct} tone={spentTone} mark={mark ?? undefined} label={say('spentPicture', { pct: Math.round(spentPct) })} /></div>}
        <p className={styles.quiet}>{say('spentOf', { spent: countyAmount(county.spent), given: countyAmount(county.given), rest: countyAmount(county.rest) })}{mark !== null && ` ${say('ourMark', { mark })}`}</p>
      </> : budgetGap}
    </div>,
    bills: <div className={styles.big} style={{ '--mark': markOf(billsTone) } as React.CSSProperties}>
      {budgets && county ? <>
        <h4>{say('billsDate', { date: asOf ?? '' })}</h4>
        <p className={`${styles.figure} ${styles.bigFigure} ${heavy ? styles.bad : ''}`}>{county.owed === null ? say('notReported') : `KES ${countyAmount(county.owed)}`}</p>
        {owedPct === null ? <p className={styles.quiet}>{county.owedReason}</p> : <>
          <div className={styles.bigBar}><Bar percent={owedPct} tone={billsTone} mark={BILLS_MARK} label={say('billsPicture', { pct: Math.round(owedPct) })} /></div>
          <p className={styles.quiet}>{say('billsShare', { pct: Math.round(owedPct) })} {say('billsMark')}</p>
        </>}
      </> : budgetGap}
    </div>,
  };
  const small: Record<Question, ReactNode> = {
    verdict: <div><h4>{say('verdict')}</h4>{verdicts ? <p className={`${styles.verdictSmall} ${verdict === 'wrong' ? styles.bad : ''}`}>{verdict ? say(`${verdict}Full`) : say('notReported')}</p> : <LoadingFigure />}</div>,
    spent: <div><h4>{say('spent')}</h4>{county ? <>
      <p className={`${styles.figure} ${low ? styles.bad : ''}`}>{spentPct === null ? say('notReported') : `${Math.round(spentPct)}%`}</p><p className={styles.small}>{say('notSpent', { rest: countyAmount(county.rest) })}</p>
    </> : budgetsQuery.isError ? budgetGap : <LoadingFigure />}</div>,
    bills: <div><h4>{say('bills')}</h4>{county ? <>
      <p className={`${styles.figure} ${heavy ? styles.bad : ''}`}>{county.owed === null ? say('notReported') : `KES ${countyAmount(county.owed)}`}</p>
      <p className={styles.small}>{owedPct === null ? county.owedReason : say('billsShare', { pct: Math.round(owedPct) })}</p>
    </> : budgetsQuery.isError ? null : <LoadingFigure />}</div>,
  };
  const wrote = <Wrote key='wrote' id={id} name={name} data={data} />;
  const facts = <div key='facts' className={styles.facts}>{(['verdict', 'spent', 'bills'] as const).filter(other => other !== question).map(other => <div key={other}>{small[other]}</div>)}</div>;
  const grades = <div key='grades'><Grades name={name} href={href} /></div>;
  const years = <div key='years' className={`${styles.onNarrow} ${styles.yearsHere}`}><Years id={id} name={name} counts={counts} height={64} /></div>;
  return (
    <div className={styles.card}>
      <h3>{name}</h3>
      <p className={styles.small} style={{ marginTop: 6 }}>{county ? county.people >= 1e6
        ? say('peopleMillion', { people: (county.people / 1e6).toFixed(2), year: county.counted })
        : say('people', { people: county.people.toLocaleString('en-KE'), year: county.counted }) : !budgetsQuery.isError && <LoadingFigure width='20ch' />}</p>
      {big[question]}
      {question === 'verdict' ? [wrote, years, facts, grades] : [facts, grades, years, wrote]}
      <div className={styles.goes}><ButtonLink kind='main' href={href}>{say('explore', { county: name })}</ButtonLink><ButtonLink href={`/counties/compare?ids=${id}`}>{say('compare')}</ButtonLink></div>
    </div>
  );
}
