'use client';

import { Box, DidNotLoad, Loading, SourceLine, TextLink, TONES, TornNote, type Tone } from '@/components/kit';
import type { DebtLenders, DebtOverview } from '@/lib/api/debtRecords';
import { HOME_MESSAGES, type HomeWord } from '@/lib/i18n/messages/home';
import { useQuery } from '@tanstack/react-query';
import { longDate, monthDate, nationalAmount, trillions } from './homeFigures';
import { homeQueries } from './homeQueries';
import styles from './home.module.css';
import ShareLink from './ShareLink';
import { useHomeWords } from './useHomeWords';

/** The bar is this many percent of the economy wide. */
const BAR = 80;
const along = (pct: number) => `${Math.min(100, (pct / BAR) * 100).toFixed(2)}%`;
const RISKS = ['low', 'moderate', 'high', 'in_debt_distress'] as const;

function Limit({ limit }: { limit: DebtOverview['limit'] }) {
  const { say } = useHomeWords();
  const [kenya, mark] = [limit.kenya_pct, limit.limit_pct];
  return (
    <div className={styles.limit} role='img' aria-label={say('limitPicture', { kenya: Math.round(kenya), limit: mark })}>
      <p style={{ right: `calc(100% - ${along(mark)} + 1.35%)` }}><b>{mark}%</b> {say('legalLimit')}</p>
      <p style={{ left: `calc(${along(Math.min(mark, kenya))} + 2.2%)` }}><b className={limit.above_limit ? styles.bad : undefined}>{Math.round(kenya)}%</b> {say('kenya')}</p>
      <div className={styles.limitBar}>
        <i style={{ width: along(Math.min(mark, kenya)) }} />
        {kenya > mark && <u style={{ left: along(mark), width: `calc(${along(kenya)} - ${along(mark)})` }} />}
        <s style={{ left: along(mark) }} />
      </div>
    </div>
  );
}

function Owed({ side, title, tone, most }: { side: DebtLenders['home']; title: string; tone: Tone; most: number }) {
  const { say } = useHomeWords();
  const top = side.groups.filter(group => group.key !== 'all_others' && group.key in HOME_MESSAGES)
    .sort((a, b) => b.amount_kes - a.amount_kes).slice(0, 3);
  return (
    <div>
      <p className={styles.owedHead}><i className={styles.dot} style={{ background: TONES[tone].fill }} />{title}<b className={styles.figure}>KES {nationalAmount(side.total_kes)}</b></p>
      <ul>
        {top.map(group => (
          <li key={group.key}><span>{say(group.key as HomeWord)}</span><b>{nationalAmount(group.amount_kes)}</b>
            <i aria-hidden='true' style={{ width: `${((group.amount_kes / most) * 100).toFixed(1)}%`, background: TONES[tone].fill }} /></li>
        ))}
      </ul>
    </div>
  );
}

function Payments() {
  const { say } = useHomeWords();
  const query = useQuery(homeQueries.payments());
  if (query.isError) return <DidNotLoad onRetry={() => void query.refetch()} retrying={query.isFetching} />;
  if (!query.data) return <Loading height={130} />;
  const years = query.data.years;
  const last = years[years.length - 1];
  const before = years[years.length - 4];
  const paid = Math.round(last.pct_of_revenue);
  const left = 100 - paid;
  const { table } = query.data.sources;
  return <>
    <h3 className={styles.sub}>{say('paymentsTitle', { paid, year: last.year })}</h3>
    <div className={styles.note}>
      <div className={styles.taped}>
      <TornNote label={say('paymentsPicture', { paid, left, before: before ? Math.round(before.pct_of_revenue) : '' })} rosettes big={52}
        wide={{ width: 290, height: 108 }} phone={{ width: 316, height: 118 }}
        pieces={[{ share: paid, text: String(paid), lines: [say('wentTo'), say('debt')], tone: 'red' }, { share: left, text: String(left), tone: 'green' }]} />
        <div aria-hidden='true'>
          <span className={`${styles.onNote} ${styles.hundredMark}`} style={{ left: '5%', top: '10%' }}>100</span>
          <span className={`${styles.onNote} ${styles.raised}`} style={{ left: '5%', bottom: '14%' }}>{say('raised')}</span>
          <span className={styles.onNote} style={{ left: `${paid + left / 2 - 1.5}%`, top: '66%', transform: 'translateX(-50%)' }}>{say('left')}</span>
          <span className={`${styles.onNote} ${styles.hundredMark}`} style={{ right: '4.5%', bottom: '14%' }}>100</span>
        </div>
      </div>
      {before && <p className={styles.noteMark}>
        <i style={{ left: `${before.pct_of_revenue}%` }} /><span style={{ left: `${before.pct_of_revenue}%` }}>{say('threeYears')} <b>{Math.round(before.pct_of_revenue)}</b></span>
      </p>}
    </div>
    <SourceLine publisher={say('debtReport')} page={table.page} detail={last.status === 'early' ? say('earlyShort') : undefined} href={table.link} />
  </>;
}

/** What Kenya owes, against the legal limit, to whom, and what paying it back takes. */
export default function DebtCard() {
  const { lang, say } = useHomeWords();
  const debt = useQuery(homeQueries.debt());
  const lenders = useQuery(homeQueries.lenders());
  const total = debt.data?.total;
  const limit = debt.data?.limit;
  const risk = debt.data?.risk;
  const most = Math.max(...(lenders.data ? [lenders.data.home, lenders.data.abroad].flatMap(side => side.groups.filter(group => group.key !== 'all_others').map(group => group.amount_kes)) : [1]));
  const date = total && longDate(total.as_of, lang);
  const pages = total && lenders.data && lenders.data.source.page !== total.source.page
    ? say('twoPages', { first: total.source.page ?? '', second: lenders.data.source.page ?? '' }) : total?.source.page;
  return (
    <Box title={say('debtTitle')} meta={date && (total.status === 'early' ? say('early', { date }) : date)} flush id='public-debt'>
      <div className={styles.debt}>
        <div className={styles.debtMain}>
          {debt.isError ? <DidNotLoad onRetry={() => void debt.refetch()} retrying={debt.isFetching} />
            : !total || !limit ? <Loading height={64} width={400} />
              : <>
                <p className={styles.debtTotal}>KES {trillions(total.amount_kes)} {lang === 'sw' ? 'trilioni' : 'trillion'}</p>
                <p className={styles.law}>{say(limit.above_margin ? 'aboveBoth' : limit.above_limit ? 'aboveLimit' : 'underLimit', { limit: limit.limit_pct, margin: limit.limit_with_margin_pct })}</p>
                <Limit limit={limit} />
              </>}
          {lenders.isError ? <DidNotLoad onRetry={() => void lenders.refetch()} retrying={lenders.isFetching} />
            : !lenders.data ? <Loading height={170} width={800} />
              : <div className={styles.owed}>
                <Owed side={lenders.data.home} title={say('home')} tone='teal' most={most} />
                <Owed side={lenders.data.abroad} title={say('abroad')} tone='gold' most={most} />
              </div>}
          <div className={styles.foot}>
            <div className={styles.links}><TextLink href='/debt'>{say('whoKenyaOwes')}</TextLink><ShareLink path='/#public-debt' title={say('debtTitle')} /></div>
            {total && <SourceLine publisher={say('treasury')} page={pages} href={total.source.link} />}
          </div>
        </div>
        <div className={styles.debtSide}>
          <div><Payments /></div>
          <div>
            <h3 className={styles.sub}>{say('riskTitle')}</h3>
            {debt.isError ? <DidNotLoad onRetry={() => void debt.refetch()} retrying={debt.isFetching} />
              : !risk ? <Loading height={60} />
                : <>
                  <p className={`${styles.figure} ${styles.riskLevel} ${risk.level === 'high' || risk.level === 'in_debt_distress' ? styles.bad : ''}`}>{say(`risk_${risk.level}`)}</p>
                  <ul className={styles.risk}>{RISKS.map(level => <li key={level} aria-current={level === risk.level ? 'true' : undefined}>{say(`step_${level}`)}</li>)}</ul>
                  <p>{say(`risk_${risk.level}_says`)}</p>
                  <SourceLine publisher={say('imfAndBank')} page={risk.source.page} detail={monthDate(risk.assessed_on, lang)} href={risk.source.link} />
                </>}
          </div>
        </div>
      </div>
    </Box>
  );
}
