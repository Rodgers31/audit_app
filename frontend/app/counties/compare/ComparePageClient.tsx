'use client';

import { useQueries, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useYears } from '@/components/YearsProvider';
import { Box, Building, Button, DidNotLoad, Loading, Page, PageHeader, Picker, reportHref, SourceLine, VerdictTag } from '@/components/kit';
import { useKitWords } from '@/components/kit/useKitWords';
import { BillsPile, Figure, LevelLines, SpentStrip, usePeople } from '@/components/county/CountyFacts';
import ShareLink from '@/components/county/ShareLink';
import SideBySide from '@/components/county/SideBySide';
import { UNACCOUNTED } from '@/data/pages/countyNairobi';
import type { BudgetSource } from '@/lib/api/budgetRecords';
import { amount, compareHref, COUNTY_NAMES, countyFigures, countyHref, countyIdOf, largest, longDate, share, type CountyFigures } from '@/lib/counties/figures';
import { sharedSubjects } from '@/lib/counties/subjects';
import { useSay } from '@/lib/counties/words';
import { useLang } from '@/lib/i18n/LangProvider';
import { COUNTY_COMPARE_WORDS } from '@/lib/i18n/messages/countyCompare';
import { FIRST_AUDIT_YEAR } from '@/lib/years';
import { End } from '../[id]/county/shared';
import { countyQueries } from '../[id]/countyQueries';
import { countiesQueries } from '../countiesQueries';
import { readLastViewedCounty, readServerCounty, subscribeLastViewedCounty } from '../lastViewedCounty';
import styles from './Compare.module.css';
import { difference, idsFrom } from './compareView';
import Subjects from './Subjects';

const EVERY = Object.entries(COUNTY_NAMES).map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));

export default function ComparePageClient() {
  const say = useSay(COUNTY_COMPARE_WORDS);
  const kit = useKitWords();
  const { lang } = useLang();
  const people = usePeople();
  const asked = useSearchParams().get('ids');
  const last = useSyncExternalStore(subscribeLastViewedCounty, readLastViewedCounty, readServerCounty);
  const ids = useMemo(() => idsFrom(asked, last && countyIdOf(last.name)), [asked, last]);
  const [adding, setAdding] = useState(false);

  const years = useYears();
  const auditYear = years.county_audit;
  const budget = useQuery(countiesQueries.budget(years));
  const verdicts = useQuery(countiesQueries.verdicts());
  const counts = useQuery(countiesQueries.counts());
  const lists = useQueries({ queries: ids.map(id => countyQueries.findings(id, auditYear)) });
  const byId = useMemo(() => new Map(countyFigures(budget.data, verdicts.data, counts.data, auditYear).map(row => [row.id, row])), [budget.data, verdicts.data, counts.data, auditYear]);
  const rows = ids.map(id => byId.get(id)!);

  const show = (next: readonly string[]) => window.history.replaceState(null, '', compareHref(next));
  /** Picking a county that is already here swaps the two, so none is ever shown twice. */
  function pick(place: number, id: string) {
    const next = [...ids];
    const already = next.indexOf(id);
    if (already >= 0) next[already] = next[place];
    next[place] = id;
    setAdding(false);
    show(next.filter(Boolean));
  }

  const each = (cell: (row: CountyFigures) => ReactNode) => rows.map(cell);
  const names = rows.map(row => row.name);
  const title = names.length > 2 ? say('titleThree', { first: names[0], second: names[1], third: names[2] }) : say('title', { first: names[0], second: names[1] });

  /** One source line for a row, with each page the counties are on. */
  const cob = (sources: readonly (BudgetSource | undefined)[], when?: string) => {
    const known = sources.filter(source => source !== undefined);
    const pages = Array.from(new Set(known.flatMap(source => source.page ?? []))).sort((a, b) => a - b);
    return known.length > 0 && <span className={styles.source}><SourceLine publisher={say('cob')} detail={when} href={known[0].link}
      page={pages.length > 1 ? say('pagesAnd', { first: pages.slice(0, -1).join(', '), last: pages[pages.length - 1] }) : pages[0]} /></span>;
  };
  const failed = [budget, verdicts, counts].filter(answer => answer.isError && !answer.data);
  const year = budget.data?.period.label;
  const mark = budget.data?.spending_mark.applies ?? true;
  const shares = rows.flatMap(row => {
    const percent = row.money?.unpaid_bills.share_of_budget_pct;
    return percent == null ? [] : [{ county: row.name, percent: share(percent) }];
  }).map((values, i) => say(i ? 'billsNext' : 'billsShare', values)).join(', ');

  const buildingCell = (row: CountyFigures) => {
    const building = row.money?.spending.building;
    if (!building || building.spent_pct === null) return <Figure>{say('noFigure')}</Figure>;
    const percent = (building.spent_kes / building.given_kes) * 100;
    const wrong = percent < 50;
    return <><Figure wrong={wrong}>{say('ofHundred', { percent: percent.toFixed(0) })}</Figure>
      <Building percent={percent} tone={wrong ? 'red' : 'green'} maxWidth={230} label={say('blocks', { percent: percent.toFixed(0) })} /></>;
  };

  // The report for the public names two counties. No other pair has these amounts, and no other audit:
  // everything else in the box is from the newest one, so they leave it when that moves on.
  const named = UNACCOUNTED.year === auditYear && ids.length === 2 && UNACCOUNTED.counties.every(county => ids.includes(county.id));
  const mostNamed = Math.max(...UNACCOUNTED.counties.map(county => county.kes));
  const subjects = lists.every(list => list.data) ? sharedSubjects(lists.map(list => list.data!.findings)) : [];
  const mostFindings = largest(rows.flatMap(row => [row.findings?.serious, row.findings?.warning, row.findings?.note]));

  return (
    <Page header={<PageHeader title={title} line={difference(say, rows) ?? ' '} crumbs={[{ label: say('counties'), href: '/counties' }]} actions={<div className={styles.picks}>
      <Picker label={say('firstCounty')} options={EVERY} value={ids[0]} onChange={id => pick(0, id)} />
      <span className={styles.and}>{say('and')}</span>
      <Picker label={say('secondCounty')} options={EVERY} value={ids[1]} onChange={id => pick(1, id)} />
      {ids[2] || adding ? <>
        <span className={styles.and}>{say('and')}</span>
        <Picker label={say('thirdCounty')} options={ids[2] ? EVERY : [{ value: '', label: say('pick') }, ...EVERY.filter(({ value }) => !ids.includes(value))]} value={ids[2] ?? ''} onChange={id => id && pick(2, id)} />
        <Button onClick={() => { setAdding(false); show(ids.slice(0, 2)); }}>{say('remove')}</Button>
      </> : <Button onClick={() => setAdding(true)}>{say('addThird')}</Button>}
      <div className={styles.shareTop}><ShareLink /></div>
    </div>} />}>
      {failed.length ? <DidNotLoad title={title} retrying={failed.some(answer => answer.isFetching)} onRetry={() => failed.forEach(answer => void answer.refetch())} />
        : !budget.data || !verdicts.data || !counts.data ? <Loading title={title} label={say('loading')} height={760} width={1200} /> : <>
          <SideBySide counties={rows.map(row => ({ id: row.id, name: row.name, under: people(row.money?.people.people) }))} bands={[
            { id: 'spent', title: say('spent'), line: <>{say('spentLine')} {cob(rows.map(row => row.money?.spending.source), year)}</>, cells: each(row => <SpentStrip county={row} mark={mark} />) },
            { id: 'building', title: say('building'), line: <>{say('buildingLine')} {cob(rows.map(row => row.money?.spending.kinds_source), year)}</>, cells: each(buildingCell) },
            { id: 'bills', title: say('bills'), line: <>{shares} {cob(rows.map(row => row.money?.unpaid_bills.source), longDate(rows[0].money?.unpaid_bills.source.as_of, lang))}</>,
              cells: each(row => <BillsPile county={row} most={largest(rows.map(item => item.money?.unpaid_bills.total_kes)) / 1e9} />) },
          ]} />
          <Box title={say(named ? 'unaccounted' : 'auditor')} meta={auditYear} foot={<>
            <span>{say(subjects.length > 1 ? 'changes' : 'question')}</span>
            <End>{named ? <SourceLine publisher={say('popular')} page={UNACCOUNTED.source.page} href={reportHref(UNACCOUNTED.source.url, UNACCOUNTED.source.page)} />
              : rows.map(row => row.verdict && <SourceLine key={row.id} publisher={kit('auditor')} page={row.verdict.report.page} detail={row.name} href={reportHref(row.verdict.report.url, row.verdict.report.page)} />)}</End>
          </>}>
            <div className={styles.columns} data-counties={rows.length}>{rows.map(row => {
              const kes = named ? UNACCOUNTED.counties.find(county => county.id === row.id)!.kes : null;
              const text = kes && `KES ${amount(kes)}`;
              return (
                <div key={row.id} className={styles.column}>
                  <div className={styles.whoseHead}><h3>{row.name}</h3>{row.verdict && <VerdictTag verdict={row.verdict.is} />}</div>
                  {kes && <>
                    <div className={styles.missing} role='img' aria-label={say('notAccounted', { amount: text! })} data-short={kes < mostNamed ? '' : undefined}>
                      <i style={{ width: `${((kes / mostNamed) * 100).toFixed(1)}%` }} /><b>{text}</b>
                    </div>
                    <p className={styles.place}>{say(kes === mostNamed ? 'mostOf47' : 'secondOf47')}</p>
                  </>}
                  <p className={styles.small}><span className={styles.onWide}>{say('pickLine', { first: FIRST_AUDIT_YEAR })}</span><span className={styles.onPhone}>{say('since', { first: FIRST_AUDIT_YEAR })}</span></p>
                  <LevelLines county={row} most={mostFindings} href={level => countyHref(row.id, `?tab=auditor&year=all&level=${level}&with=${ids.find(id => id !== row.id)}`)} />
                </div>
              );
            })}</div>
            {lists.some(list => list.isError && !list.data) ? <DidNotLoad retrying={lists.some(list => list.isFetching)} onRetry={() => lists.forEach(list => { if (!list.data) void list.refetch(); })} />
              : !lists.every(list => list.data) ? <Loading label={say('loading')} height={260} width={1150} />
                : subjects.length > 0 && <Subjects key={ids.join()} subjects={subjects} names={names} />}
          </Box>
          <div className={styles.shareEnd}><ShareLink /></div>
        </>}
    </Page>
  );
}
