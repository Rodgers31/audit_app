'use client';

import { useSearchParams } from 'next/navigation';
import { useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useYears } from '@/components/YearsProvider';
import ShareLink from '@/components/county/ShareLink';
import {
  Button, ButtonLink, Choices, DidNotLoad, Gaps, Loading, Page, PageHeader, Picker, reportHref, SearchField, SourceLine, type SourceProps,
} from '@/components/kit';
import CountyMap from '@/components/kit/CountyMap';
import { useKitWords } from '@/components/kit/useKitWords';
import {
  amount, countyFigures, countyHref, countyIdOf, hasFigure, inOrder, longDate, MAP_STEPS, mapTone, moreThanTheRest,
  QUESTIONS, share, whole, type CountyFigures, type Question,
} from '@/lib/counties/figures';
import { findCountyLinks } from '@/lib/counties/lookup';
import { pagesOf } from '@/lib/counties/pages';
import { REGION_COUNTIES, type CountyRegion } from '@/lib/counties/regions';
import { useSay } from '@/lib/counties/words';
import { useLang } from '@/lib/i18n/LangProvider';
import { COUNTIES_WORDS, NUMBER_WORDS } from '@/lib/i18n/messages/countyExplorer';
import { useCountiesBudget } from '@/lib/react-query/useBudgetRecords';
import { useCountyVerdicts, useFindingCounts } from '@/lib/react-query/useAuditRecords';
import type { BudgetSource } from '@/lib/api/budgetRecords';
import { FIRST_AUDIT_YEAR } from '@/lib/years';
import CountiesList from './CountiesList';
import CountyCard from './CountyCard';
import { FIRST_PAIR } from './countiesQueries';
import { viewFrom, withView, type CountiesView } from './countiesView';
import { readLastViewedCounty, readServerCounty, subscribeLastViewedCounty } from './lastViewedCounty';
import SideBySideBox from './SideBySideBox';
import StandOuts from './StandOuts';
import { countiesCsv } from './countiesCsv';
import styles from './Counties.module.css';

type Word = keyof typeof COUNTIES_WORDS;

/** What each question says, apart from its headline. */
const ASKED: Record<Question, { map: Word; list: Word; orders: readonly [Word, Word]; steps: readonly Word[] }> = {
  verdict: { map: 'verdictMap', list: 'verdictList', orders: ['worstFirst', 'bestFirst'], steps: ['stepWrong', 'stepTwenty', 'stepSome', 'stepNone', 'stepClean'] },
  spent: { map: 'spentMap', list: 'spentList', orders: ['lowestFirst', 'highestFirst'], steps: ['below65', 'to69', 'to79', 'from80'] },
  bills: { map: 'billsMap', list: 'billsList', orders: ['heaviestFirst', 'lightestFirst'], steps: ['above25', 'to25', 'to10', 'under5', 'notReported'] },
  person: { map: 'personMap', list: 'personList', orders: ['leastFirst', 'mostFirst'], steps: ['under12', 'to16', 'to20', 'from20'] },
};

const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const show = (node: HTMLElement | null, block: ScrollLogicalPosition = 'start') =>
  node?.scrollIntoView?.({ behavior: calm() ? 'auto' : 'smooth', block });

export default function CountiesPageClient() {
  const say = useSay(COUNTIES_WORDS);
  const kit = useKitWords();
  const { lang } = useLang();
  const searchParams = useSearchParams();
  const view = useMemo(() => viewFrom(searchParams), [searchParams]);
  const { question, region, county: chosenId } = view;

  const { county_spending: spendingYear, county_audit: auditYear } = useYears();
  const budget = useCountiesBudget({ year: spendingYear });
  const verdicts = useCountyVerdicts();
  const counts = useFindingCounts({ scope: 'county' });
  const rows = useMemo(() => countyFigures(budget.data, verdicts.data, counts.data, auditYear), [budget.data, verdicts.data, counts.data, auditYear]);
  const byId = useMemo(() => new Map(rows.map(row => [row.id, row])), [rows]);

  const [reversed, setReversed] = useState(false);
  const [words, setWords] = useState('');
  const [picking, setPicking] = useState<string | null>(null);
  const [pair, setPair] = useState<readonly [string, string]>(() => {
    const [first, second] = FIRST_PAIR;
    return !chosenId || chosenId === first ? [first, second] : chosenId === second ? [second, first] : [chosenId, second];
  });
  const box = useRef<HTMLElement>(null);
  const map = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLDivElement>(null);
  const beside = useRef<HTMLDivElement>(null);
  const last = useSyncExternalStore(subscribeLastViewedCounty, readLastViewedCounty, readServerCounty);

  const mark = budget.data?.spending_mark.applies ?? true;
  const order = useMemo(() => inOrder(question, rows), [question, rows]);
  const listed = useMemo(() => inOrder(question, rows, reversed).filter(row => !region || row.region === region), [question, rows, reversed, region]);
  const chosen = chosenId ? byId.get(chosenId) ?? null : null;

  // Which answers this question needs. The others can be late, or missing, without hiding it.
  const needs = question === 'verdict' ? [verdicts, counts] : [budget];
  const failed = needs.some(answer => answer.isError && !answer.data);
  const ready = needs.every(answer => answer.data);

  function go(next: Partial<CountiesView>) {
    const to = { ...view, ...next };
    window.history.replaceState(null, '', `${window.location.pathname}${withView(window.location.search, to)}${window.location.hash}`);
  }

  function choose(id: string) {
    if (picking) {
      if (id === picking) return;
      setPair([picking, id]);
      setPicking(null);
      requestAnimationFrame(() => show(beside.current));
      return;
    }
    // The chosen county is always the one on the left.
    setPair(([first, second]) => id === first ? [first, second] : id === second ? [id, first] : [id, second]);
    go({ county: id, region: region && byId.get(id)?.region !== region ? null : region });
  }

  function look(text: string) {
    setWords(text);
    const found = findCountyLinks(text);
    const exact = found.filter(link => countyIdOf(link.name) === countyIdOf(text));
    const start = text.trim().length < 2 ? [] : found.filter(link => link.name.toLowerCase().replace(/[’']/g, '').startsWith(text.trim().toLowerCase().replace(/[’']/g, '')));
    const only = exact[0] ?? (start.length === 1 ? start[0] : undefined);
    const id = only && countyIdOf(only.name);
    if (id && id !== chosenId) { setPicking(null); choose(id); }
  }

  const asked = ASKED[question];
  const { headline, line } = useHeadline(question, rows, order, mark, budget.data?.all_counties.unpaid_bills.source.as_of, budget.data?.period);
  const source = sourceOf(question, budget.data, say, kit('auditor'), auditYear, verdicts.data);
  const legend = MAP_STEPS[question].map((tone, i) => ({
    tone, label: say(asked.steps[i]), value: String(rows.filter(row => mapTone(question, row, mark) === tone).length),
  })).filter(step => step.tone !== 'none' || step.value !== '0');

  function download() {
    const file = new Blob(['\uFEFF', countiesCsv(rows, budget.data, auditYear)], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = `auditgava-counties-${spendingYear}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  const actions = <>
    {last && <ButtonLink href={countyHref(last.slug)}>{say('yourCounty', { county: last.name })}</ButtonLink>}
    <ShareLink />
    <Button onClick={download} disabled={!budget.data || !verdicts.data || !counts.data}>{say('download')}</Button>
  </>;

  return (
    <Page header={<PageHeader title={say('title')} line={say('line')} actions={<div className={styles.headerActions}>{actions}</div>} />}>
      <section ref={box} className={styles.box} aria-labelledby='counties-headline'>
        <div className={styles.top}>
          <div className={styles.questions}><Choices label={say('question')} value={question} options={QUESTIONS.map(value => ({ value, label: say(value) }))}
            onChange={value => { setReversed(false); go({ question: value }); }} /></div>
          <div className={styles.find}>
            <SearchField label={say('find')} value={words} onChange={look} list='county-names' autoComplete='off'
              onKeyDown={event => { const [first] = findCountyLinks(words); const id = first && countyIdOf(first.name); if (event.key === 'Enter' && id) { event.preventDefault(); setPicking(null); choose(id); } }} />
            <datalist id='county-names'>{rows.map(row => <option key={row.id} value={row.name} />)}</datalist>
            <p role='status' className={styles.small}>{words.trim().length > 1 && !findCountyLinks(words).length ? say('notFound') : ''}</p>
          </div>
          <div className={styles.region}><Picker label={say('part')} value={region ?? ''} onChange={value => go({ region: (value || null) as CountyRegion | null, county: null })}
            options={[{ value: '', label: say('allKenya') }, ...(Object.keys(REGION_COUNTIES) as CountyRegion[]).map(value => ({ value, label: say(value) }))]} /></div>
        </div>
        {failed ? <div className={styles.state}><DidNotLoad onRetry={() => needs.forEach(answer => answer.isError && answer.refetch())} retrying={needs.some(answer => answer.isFetching)} /></div>
          : !ready ? <div className={styles.state}><Loading label={say('loading')} height={560} width={1200} /></div>
            : <div className={styles.split}>
              <div ref={map} className={styles.map}>
                <div><h2 id='counties-headline'>{headline}</h2><p className={styles.muted}>{line}</p></div>
                <div className={styles.land}>
                  <CountyMap label={say(asked.map, { year: auditYear })} region={region} maxWidth={405} chosen={chosenId} onChoose={choose} legend={legend}
                    counties={rows.map(row => ({ id: row.id, tone: mapTone(question, row, mark), says: says(question, row, say, kit) }))} />
                  {picking && <div className={styles.picking} role='status'>
                    <span>{say('pickToCompare', { county: byId.get(picking)!.name })}</span>
                    <button type='button' onClick={() => setPicking(null)}>{say('cancel')}</button>
                  </div>}
                </div>
                {chosen && !picking && <button type='button' className={styles.see} onClick={() => show(side.current)}>
                  <span><b>{chosen.name}</b>{says(question, chosen, say, kit)}</span><u>{say('seeMore')}</u>
                </button>}
                <SourceLine {...source} />
              </div>
              <div ref={side} className={styles.side}>
                {chosen && !picking
                  ? <CountyCard county={chosen} rows={rows} order={order} question={question} mark={mark} firstOrder={say(asked.orders[0])}
                    onQuestion={value => { setReversed(false); go({ question: value }); }} onClose={() => go({ county: null })} onChoose={choose}
                    onCompare={() => { setPicking(chosen.id); show(map.current, 'nearest'); }} />
                  : <CountiesList question={question} rows={listed} order={order} mark={mark} title={say(asked.list, { first: FIRST_AUDIT_YEAR })}
                    sort={say(asked.orders[reversed ? 1 : 0])} onSort={() => setReversed(!reversed)} onChoose={choose} />}
              </div>
            </div>}
      </section>

      {budget.data && verdicts.data && counts.data && <StandOuts rows={rows} mark={mark} onPick={(id, about) => {
        setPicking(null); setReversed(false);
        setPair(([first, second]) => id === first ? [first, second] : id === second ? [id, first] : [id, second]);
        go({ question: about, region: null, county: id });
        show(box.current);
      }} />}

      <div ref={beside}><SideBySideBox pair={pair} onPair={setPair} byId={byId} rows={rows} mark={mark} billsDate={budget.data?.all_counties.unpaid_bills.source.as_of}
        spendingYear={budget.data?.period.label ?? ''} ready={!!budget.data && !!verdicts.data && !!counts.data} sources={[
          sourceOf('verdict', budget.data, say, kit('auditor'), auditYear, verdicts.data), sourceOf('sides', budget.data, say, kit('auditor'), auditYear, verdicts.data)]} /></div>

      {/* On a phone the map comes first, so these are at the end. */}
      <div className={styles.phoneActions}>{actions}</div>
      <Gaps items={[{ what: say('gapLoans'), why: say('gapLoansWhy') }]} />
    </Page>
  );
}

/** The sentence over the map, worked out from the figures under it. */
function useHeadline(question: Question, rows: readonly CountyFigures[], order: readonly CountyFigures[], mark: boolean, billsDate?: string | null,
  period?: { label: string; covers_to: string }) {
  const say = useSay(COUNTIES_WORDS);
  const { lang } = useLang();
  const { county_audit: auditYear } = useYears();
  const inWords = (count: number) => NUMBER_WORDS[lang][count] ?? String(count);
  if (question === 'verdict') {
    const clean = rows.filter(row => row.verdict?.is === 'clean').length;
    return {
      headline: say(clean === 1 ? 'cleanOne' : clean ? 'cleanMany' : 'cleanNone', { count: clean }),
      line: say('verdictLine', { year: auditYear, first: FIRST_AUDIT_YEAR }),
    };
  }
  if (question === 'spent') {
    const below = rows.filter(row => (row.money?.spending.spent_pct ?? 100) < 70).length;
    return {
      headline: !mark ? say('spentNoMark') : say(below > 1 ? 'belowMany' : below ? 'belowOne' : 'belowNone', { count: inWords(below) }),
      line: say('spentLine', { date: longDate(period?.covers_to, lang) }),
    };
  }
  if (question === 'bills') {
    const first = order.find(row => hasFigure('bills', row));
    if (!first) return { headline: '', line: '' };
    const most = moreThanTheRest(rows);
    return {
      headline: most ? say('owesMost', { county: most.name })
        : say('owesSome', { county: first.name, percent: share(first.money!.unpaid_bills.share_of_budget_pct!) }),
      line: say('billsLine', { date: longDate(billsDate, lang) }),
    };
  }
  const ranked = order.filter(row => hasFigure('person', row));
  if (!ranked.length) return { headline: '', line: '' };
  const [least, most] = [ranked[0], ranked[ranked.length - 1]];
  const times = Math.floor(most.money!.people.budget_per_person_kes! / least.money!.people.budget_per_person_kes!);
  return {
    headline: times > 1 ? say('personTimes', { most: most.name, least: least.name, times: inWords(times).toLowerCase() }) : say('personMore', { most: most.name }),
    line: say('personLine', { year: period?.label ?? '' }),
  };
}

type Say = ReturnType<typeof useSay<typeof COUNTIES_WORDS>>;

/** One county's answer to the question, in a sentence. Heard on the map, and shown under it on a phone. */
export function says(question: Question, row: CountyFigures, say: Say, kit: ReturnType<typeof useKitWords>): string {
  if (question === 'verdict') {
    if (!row.verdict || !row.findings) return say('noFigure');
    const { serious } = row.findings;
    return say(serious > 1 ? 'verdictSays' : serious ? 'verdictSaysOne' : 'verdictSaysNone', { verdict: kit(row.verdict.is), serious });
  }
  if (question === 'bills' && row.money?.unpaid_bills.total_kes === null) return say('billsNone');
  if (!hasFigure(question, row)) return say('noFigure');
  const { spending, unpaid_bills: bills, people } = row.money!;
  if (question === 'spent') return say('spentSays', { percent: spending.spent_pct!.toFixed(0) });
  if (question === 'bills') return say('billsSays', { amount: amount(bills.total_kes)!, percent: share(bills.share_of_budget_pct!) });
  return say('personSays', { amount: whole(people.budget_per_person_kes!) });
}

function sourceOf(question: Question | 'sides', budget: ReturnType<typeof useCountiesBudget>['data'], say: Say, auditor: string, auditYear: string,
  verdicts: ReturnType<typeof useCountyVerdicts>['data']): SourceProps {
  if (question === 'verdict') {
    // The report lists every county's verdict together, on these pages.
    const reports = verdicts?.places.flatMap(place => place.verdicts.filter(item => item.year === auditYear).map(item => item.report)) ?? [];
    const pages = reports.flatMap(report => report.page ?? []);
    const [first, last] = [Math.min(...pages), Math.max(...pages)];
    return pages.length ? { publisher: auditor, page: first === last ? first : say('pages', { first, last }), href: reportHref(reports[0].url, first) } : { publisher: auditor };
  }
  // The page of the counties' own lines. The line for all of them can be a page later.
  const at = (sources: readonly BudgetSource[] = []) => ({ publisher: sources[0]?.publisher ?? '', ...pagesOf(sources) });
  const spending = at(budget?.counties.map(row => row.spending.source));
  const bills = at(budget?.counties.map(row => row.unpaid_bills.source));
  const list = (pages: readonly number[]) => pages.join(` ${say('and')} `);
  if (question === 'bills') return { publisher: bills.publisher, page: list(bills.pages), href: bills.link };
  if (question === 'sides') return { publisher: spending.publisher, page: list([...spending.pages, ...bills.pages]), href: spending.link };
  return { publisher: spending.publisher, page: list(spending.pages), href: spending.link, detail: question === 'person' ? say('census') : undefined };
}
