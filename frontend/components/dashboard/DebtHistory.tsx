'use client';

import { Box, Choices, DidNotLoad, Loading, SourceLine, TextLink, TONES } from '@/components/kit';
import type { DebtHistory as History } from '@/lib/api/debtRecords';
import { useQuery } from '@tanstack/react-query';
import { useState, type CSSProperties } from 'react';
import { timesInWords, trillions } from './homeFigures';
import { homeQueries } from './homeQueries';
import styles from './home.module.css';
import ShareLink from './ShareLink';
import { useHomeWords } from './useHomeWords';

type Show = 'shillings' | 'share';

function Chart({ history, show }: { history: History; show: Show }) {
  const { lang, say } = useHomeWords();
  const points = history.points;
  const newest = points[points.length - 1].year;
  const [picked, setPicked] = useState(newest);
  const share = new Map(history.economy_share.points.map(point => [point.year, point.pct]));
  const inShillings = show === 'shillings';
  const most = inShillings ? Math.max(...points.map(point => point.total_kes)) / 1e12 : Math.max(...Array.from(share.values()));
  const step = inShillings ? 5 : 20;
  const top = Math.ceil(most / step) * step;
  const ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step);
  const high = (value: number): CSSProperties => ({ height: `${((value / top) * 100).toFixed(2)}%` });
  const now = points.find(point => point.year === picked)!;
  const last = points.find(point => point.year === picked - 1);
  const change = last && now.total_kes - last.total_kes;
  const pct = share.get(picked);
  const times = timesInWords(history.times_first, lang);
  const source = inShillings ? points[points.length - 1].source : history.economy_share.source;
  return (
    <div className={styles.history}>
      <dl className={styles.read}>
        {inShillings ? <>
          <div><dt>{say('totalIn', { year: picked })}</dt><dd className={styles.figure}>KES {trillions(now.total_kes)}T</dd></div>
          <div><dt><i className={styles.dot} style={{ background: TONES.teal.fill }} />{say('home')}</dt><dd className={styles.figure}>{trillions(now.domestic_kes)}T</dd></div>
          <div><dt><i className={styles.dot} style={{ background: TONES.gold.fill }} />{say('abroad')}</dt><dd className={styles.figure}>{trillions(now.external_kes)}T</dd></div>
          {change !== undefined && <div><dt>{say('changeFrom', { year: picked - 1 })}</dt><dd className={styles.figure}>{change < 0 ? '−' : '+'}{trillions(Math.abs(change))}T</dd></div>}
        </> : <>
          <div><dt>{say('shareIn', { year: picked })}</dt><dd className={styles.figure}>{pct === undefined ? say('notOut') : `${Math.round(pct)}%`}</dd></div>
          <div><dt>{say('totalDebt')}</dt><dd className={styles.figure}>KES {trillions(now.total_kes)}T</dd></div>
        </>}
      </dl>
      <div className={styles.chart} onPointerLeave={event => { if (event.pointerType !== 'touch') setPicked(newest); }}>
        {ticks.map(tick => (
          <div key={tick} className={styles.grid} aria-hidden='true' style={{ bottom: `calc(28px + (100% - 50px) * ${(tick / top).toFixed(4)})` }}>
            <span>{inShillings ? (tick ? `${tick}T` : '0') : `${tick}%`}</span>
          </div>
        ))}
        <div className={styles.columns}>
          {points.map((point, i) => {
            const part = share.get(point.year);
            const label = inShillings ? say('yearAmount', { year: point.year, amount: trillions(point.total_kes) })
              : part === undefined ? say('yearNoShare', { year: point.year }) : say('yearShare', { year: point.year, pct: Math.round(part) });
            return (
              <button key={point.year} type='button' aria-pressed={point.year === picked}
                data-mark={i === 0 || i === points.length - 1 ? '' : undefined}
                onClick={() => setPicked(point.year)} onFocus={() => setPicked(point.year)}
                onPointerEnter={event => { if (event.pointerType !== 'touch') setPicked(point.year); }}>
                <span className='sr-only'>{label}</span>
                <span className={styles.column} aria-hidden='true'>
                  {inShillings ? <>
                    <em>{trillions(point.total_kes, 1)}T</em>
                    <i style={{ ...high(point.external_kes / 1e12), background: TONES.gold.fill }} />
                    <i style={{ ...high(point.domestic_kes / 1e12), background: TONES.teal.fill }} />
                  </> : part === undefined ? <em className={styles.none}>{say('notOut')}</em> : <>
                    <em>{Math.round(part)}%</em><i style={{ ...high(part), background: TONES.teal.fill }} />
                  </>}
                </span>
                <span className={styles.yearName} aria-hidden='true'><span className={styles.yearLong}>{point.year}</span><span className={styles.yearShort}>’{String(point.year).slice(2)}</span></span>
              </button>
            );
          })}
        </div>
      </div>
      <p className={styles.small}>{inShillings
        ? `${say(times.word, { times: times.times, year: points[0].year })} ${say('pointAtYear')}` : say('economyNote')}</p>
      <div className={`${styles.foot} ${styles.rule}`}>
        <div className={styles.links}><TextLink href='/debt'>{say('whoKenyaOwes')}</TextLink><ShareLink path='/#debt-by-year' title={say('historyTitle')} /></div>
        <SourceLine publisher={say(inShillings ? 'centralBank' : 'imfFull')} page={source.page} href={source.link} />
      </div>
      <details>
        <summary>{say('byYear')}</summary>
        <div className={styles.table} tabIndex={0} role='region' aria-label={say('byYear')}>
          <table>
            <thead><tr>{(['year', 'total', 'home', 'abroad', 'ofEconomy'] as const).map(word => <th key={word} scope='col'>{say(word)}</th>)}</tr></thead>
            <tbody>{[...points].reverse().map(point => {
              const part = share.get(point.year);
              return <tr key={point.year}><th scope='row'>{point.year}</th><td>{trillions(point.total_kes)}T</td><td>{trillions(point.domestic_kes)}T</td><td>{trillions(point.external_kes)}T</td><td>{part === undefined ? say('notOut') : `${Math.round(part)}%`}</td></tr>;
            })}</tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

/** Debt at the end of each June. Pointing at a year prints its amount on it. */
export default function DebtHistory() {
  const { say } = useHomeWords();
  const [show, setShow] = useState<Show>('shillings');
  const query = useQuery(homeQueries.history());
  const points = query.data?.points;
  return (
    <Box id='debt-by-year' title={say('historyTitle')} line={points && say('historyLine', { from: points[0].year, to: points[points.length - 1].year })}
      meta={<div className={styles.chooser}><Choices label={say('showDebtAs')} value={show} onChange={setShow}
        options={[{ value: 'shillings', label: say('inShillings') }, { value: 'share', label: say('ofEconomy') }]} /></div>}>
      {query.isError ? <DidNotLoad onRetry={() => void query.refetch()} retrying={query.isFetching} />
        : !query.data ? <Loading height={380} width={820} />
          : <Chart history={query.data} show={show} />}
    </Box>
  );
}
