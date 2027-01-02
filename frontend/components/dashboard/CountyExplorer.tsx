'use client';

import { useYears } from '@/components/YearsProvider';
import { Box, Choices, DidNotLoad, SearchField, SourceLine } from '@/components/kit';
import CountyMap, { type MapTone } from '@/components/kit/CountyMap';
import { COUNTY_SHAPES } from '@/components/kit/countyShapes';
import { normalizeCountyName } from '@/lib/counties/regions';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Pause, Play } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import CountyReport, { CountyYears } from './CountyReport';
import { billsTone, countyAmount, longDate, orderFor, QUESTIONS, spentTone, VERDICT_TONE, type HomeData, type Question } from './homeFigures';
import { FIRST_COUNTY, homeQueries, levelFor } from './homeQueries';
import styles from './home.module.css';
import { useCountyTour } from './useCountyTour';
import { useHomeWords } from './useHomeWords';

const IDS = COUNTY_SHAPES.map(county => county.id);
const NAMES = new Map(COUNTY_SHAPES.map(county => [county.id, county.name]));
const nameOf = (id: string) => NAMES.get(id) ?? id;
const RANKS = { verdict: 'rankVerdict', spent: 'rankSpent', bills: 'rankBills' } as const;

/** The county a reader is typing: the whole name, or the only one that starts that way. */
export function countyTyped(words: string): string | null {
  const typed = normalizeCountyName(words);
  if (typed.length < 2) return null;
  const starts = COUNTY_SHAPES.filter(county => normalizeCountyName(county.name).startsWith(typed));
  return (starts.find(county => normalizeCountyName(county.name) === typed) ?? (starts.length === 1 ? starts[0] : undefined))?.id ?? null;
}

/** Three questions, the map, and one county beside it. */
export default function CountyExplorer() {
  const { lang, say } = useHomeWords();
  const list = useId();
  const whole = useRef<HTMLDivElement>(null);
  const map = useRef<HTMLDivElement>(null);
  const report = useRef<HTMLDivElement>(null);
  const client = useQueryClient();
  const [question, setQuestion] = useState<Question>('verdict');
  const [chosen, setChosen] = useState(FIRST_COUNTY);
  const [words, setWords] = useState('');
  /** Read out only when the reader chose it, never while it moves by itself. */
  const [told, setTold] = useState('');

  const budgetsQuery = useQuery(homeQueries.budgets(useYears()));
  const verdictsQuery = useQuery(homeQueries.verdicts());
  const countsQuery = useQuery(homeQueries.counts());
  const data: HomeData = useMemo(() => ({ budgets: budgetsQuery.data, verdicts: verdictsQuery.data, counts: countsQuery.data }),
    [budgetsQuery.data, verdictsQuery.data, countsQuery.data]);
  const { budgets, verdicts, counts } = data;
  const orders = useMemo(() => Object.fromEntries(QUESTIONS.map(which => [which, orderFor(which, IDS, data)])) as Record<Question, string[]>, [data]);
  const order = orders[question];
  const place = order.indexOf(chosen);
  const beside = useCallback((by: number) => order[(place + by + order.length) % order.length], [order, place]);

  const wordsFor = useCallback((id: string) => {
    const now = counts?.of[id]?.years.at(-1);
    return now && now.serious + now.warning + now.note > 0 ? homeQueries.county(id, now.year, levelFor(now.serious)) : null;
  }, [counts]);
  const next = beside(1);
  // Moves on only when the next county's words are here, so nothing flickers.
  const moveOn = useCallback(() => {
    const query = wordsFor(next);
    if (!query || client.getQueryState(query.queryKey)?.status !== 'pending') setChosen(next);
  }, [client, next, wordsFor]);
  const tour = useCountyTour(whole, map, moveOn);
  const { near, playing, stop } = tour;
  useEffect(() => {
    const query = near && playing ? wordsFor(next) : null;
    if (query) void client.prefetchQuery(query);
  }, [client, near, next, playing, wordsFor]);

  // A shared address opens the same question and county.
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search);
    const which = QUESTIONS.find(each => each === asked.get('map'));
    const county = asked.get('county');
    if (which) setQuestion(which);
    if (county && NAMES.has(county)) setChosen(county);
    if (which || (county && NAMES.has(county))) queueMicrotask(stop);
  }, [stop]);

  function show(id: string, which: Question = question) {
    stop();
    setQuestion(which);
    setChosen(id);
    setTold(nameOf(id));
    const address = new URL(window.location.href);
    address.searchParams.set('map', which);
    address.searchParams.set('county', id);
    address.hash = 'county-explorer';
    window.history.replaceState(window.history.state, '', address);
  }
  function type(value: string) {
    setWords(value);
    const id = countyTyped(value);
    if (id) show(id);
  }

  const row = useMemo(() => new Map(budgets?.counties.map(county => [county.id, county])), [budgets]);
  const says = (id: string): string => {
    const county = row.get(id);
    if (question === 'verdict') { const verdict = verdicts?.of[id]; return verdict ? say(`${verdict}Full`) : say('notReported'); }
    if (question === 'spent') return county?.spentPct != null ? say('spentPicture', { pct: Math.round(county.spentPct) }) : say('notReported');
    return county?.owed != null && county.owedPct !== null ? say('owesShare', { amount: countyAmount(county.owed), pct: Math.round(county.owedPct) }) : say('notReported');
  };
  const toneOf = (id: string): MapTone => {
    if (question === 'verdict') { const verdict = verdicts?.of[id]; return verdict ? VERDICT_TONE[verdict] : 'none'; }
    return question === 'spent' ? spentTone(row.get(id)?.spentPct) : billsTone(row.get(id));
  };
  const legend: Record<Question, { tone: MapTone; label: string; value?: string }[]> = {
    verdict: (['clean', 'parts', 'wrong', 'unjudged'] as const).filter(each => verdicts?.counts[each])
      .map(each => ({ tone: VERDICT_TONE[each], label: say(each), value: String(verdicts!.counts[each]) })),
    spent: [{ tone: 'greenMid', label: say('key80') }, { tone: 'greenPale', label: say('key70') }, { tone: 'amber', label: say('key65') }, { tone: 'red', label: say('key0') }],
    bills: [{ tone: 'sand', label: say('keyUnder5') }, { tone: 'amberPale', label: say('key5') }, { tone: 'amber', label: say('key10') }, { tone: 'red', label: say('keyOver25') },
      ...(budgets?.counties.some(county => county.owedPct === null) ? [{ tone: 'none' as const, label: say('notReported') }] : [])],
  };
  const label = question === 'verdict' ? say('mapVerdict', { year: verdicts?.year ?? '' })
    : question === 'spent' ? say('mapSpent', { year: budgets?.year ?? '' }) : say('mapBills', { date: budgets ? longDate(budgets.billsSource.asOf, lang) : '' });

  const least = budgets && row.get(orders.spent[0]);
  const debtor = budgets && row.get(orders.bills[0]);
  const worst = verdicts && orders.verdict[0];
  const clean = verdicts && orders.verdict.find(id => verdicts.of[id] === 'clean');
  const picks = [
    least?.spentPct != null && { id: least.id, which: 'spent' as const, title: say('spentLeast'), line: say('ofItsBudget', { pct: Math.round(least.spentPct) }) },
    debtor?.owed != null && debtor.owedPct !== null && { id: debtor.id, which: 'bills' as const, title: say('owesMost'),
      line: say(debtor.owedPct > 200 ? 'owesOverTwice' : debtor.owedPct >= 180 ? 'owesAlmostTwice' : 'owesShare', { amount: countyAmount(debtor.owed), pct: Math.round(debtor.owedPct) }) },
    worst && { id: worst, which: 'verdict' as const, title: say('worstVerdict'), line: verdicts.of[worst] === 'wrong' ? say('saysWrong') : verdicts.of[worst] ? say(`${verdicts.of[worst]!}Full`) : say('notReported') },
    clean && { id: clean, which: 'verdict' as const, title: say('clean'), line: verdicts.counts.clean === 1 ? say('onlyOne', { all: verdicts.counts.total }) : say('oneOfClean', { count: verdicts.counts.clean }) },
  ].filter(pick => !!pick);

  const source = question === 'verdict'
    ? verdicts && <SourceLine publisher={say('auditor')} page={verdicts.pages && (verdicts.pages.from === verdicts.pages.to ? verdicts.pages.from : say('pages', verdicts.pages))} detail={verdicts.year} href={verdicts.link} />
    : budgets && (question === 'spent'
      ? <SourceLine publisher={say('controller')} page={budgets.spentSource.page} detail={say('yearTo', { date: longDate(budgets.until, lang) })} href={budgets.spentSource.link} />
      : <SourceLine publisher={say('controller')} page={budgets.billsSource.page} detail={longDate(budgets.billsSource.asOf, lang)} href={budgets.billsSource.link} />);
  const mapQuery = question === 'verdict' ? verdictsQuery : budgetsQuery;
  const name = nameOf(chosen);
  const steps = (
    <div className={styles.steps}>
      <button type='button' data-play='' aria-label={say(playing ? 'stop' : 'play')} onClick={tour.toggle}>{playing ? <Pause size={18} fill='currentColor' strokeWidth={0} aria-hidden='true' /> : <Play size={18} fill='currentColor' aria-hidden='true' />}</button>
      <button type='button' aria-label={say('previousCounty')} onClick={() => show(beside(-1))}><ArrowLeft size={20} aria-hidden='true' /></button>
      <button type='button' aria-label={say('nextCounty')} onClick={() => show(next)}><ArrowRight size={20} aria-hidden='true' /></button>
    </div>
  );
  return (
    <div ref={whole} className={styles.explorer} {...tour.stops}>
      <Box id='county-explorer' title={say('explorerTitle')} line={say('explorerLine')} flush meta={
        <div className={styles.find}>
          <SearchField label={say('findCounty')} value={words} onChange={type} list={list} autoComplete='off' />
          <datalist id={list}>{[...COUNTY_SHAPES].sort((a, b) => a.name.localeCompare(b.name)).map(county => <option key={county.id} value={county.name} />)}</datalist>
          {words.trim().length > 1 && !COUNTY_SHAPES.some(county => normalizeCountyName(county.name).startsWith(normalizeCountyName(words))) && <p role='status'>{say('noCounty')}</p>}
        </div>}>
        <p className='sr-only' role='status'>{told && `${told}. ${says(chosen)}`}</p>
        <div className={styles.explore}>
          <div className={styles.mapSide}>
            <div className={styles.questions}><Choices label={say('colorBy')} value={question} onChange={which => show(chosen, which)}
              options={QUESTIONS.map(which => ({ value: which, label: say(which) }))} /></div>
            {mapQuery.isError && <DidNotLoad onRetry={() => void mapQuery.refetch()} retrying={mapQuery.isFetching} />}
            <div ref={map} className={styles.mapFit} {...tour.holds}>
              <CountyMap label={label} chosen={chosen} onChoose={id => show(id)} maxWidth={520} legend={legend[question]}
                counties={mapQuery.data ? IDS.map(id => ({ id, tone: toneOf(id), says: says(id) })) : []} />
            </div>
            {picks.length > 0 && <div className={styles.picks}>
              {picks.map(pick => <button key={pick.title} type='button' onClick={() => show(pick.id, pick.which)}><span>{pick.title}</span><b>{nameOf(pick.id)}</b><span>{pick.line}</span></button>)}
            </div>}
            {source && <div>{source}</div>}
            <div className={`${styles.onWide} ${styles.yearsHere}`}><CountyYears id={chosen} name={name} counts={counts} /></div>
            <div className={styles.now}>
              <button type='button' className={styles.nowName} onClick={() => report.current?.scrollIntoView({
                behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}><b>{name}</b>{mapQuery.data && says(chosen)}<span className='sr-only'>. {say('seeReport', { county: name })}</span></button>
              {steps}
            </div>
          </div>
          <div ref={report} className={styles.report}>
            <div className={styles.step}><span>{mapQuery.data && say(RANKS[question], { place: place + 1, all: order.length })}</span>{steps}</div>
            <div className={styles.card} {...tour.holds}>
              <CountyReport id={chosen} name={name} question={question} data={data} budgetsQuery={budgetsQuery} verdictsQuery={verdictsQuery} />
            </div>
          </div>
        </div>
      </Box>
    </div>
  );
}
