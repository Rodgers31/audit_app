'use client';

import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Box, Button, DashedNote, Gaps, Key, NotPublished, SmallNotes, SourceLine, Swatch, TapedNote, TillSlip, TornNote, type NotePiece } from '@/components/kit';
import { useKitWords } from '@/components/kit/useKitWords';
import type { CountyBudget } from '@/lib/api/budgetRecords';
import { amount, billions, longDate, whole } from '@/lib/counties/figures';
import { useLang } from '@/lib/i18n/LangProvider';
import type { Lang } from '@/lib/i18n/messages';
import { countyQueries } from '../countyQueries';
import { billAges, BillsFacts } from './Bills';
import styles from './County.module.css';
import { CobLine, End, useCountySay, waiting, type TabProps } from './shared';

type BoxProps = { money: CountyBudget; name: string };
const one = (kes: number) => (kes / 1e9).toFixed(1);

/* ── What came in, and what went out ── */

type Part = { label: string; kes: number; tone?: NotePiece['tone'] };

const Parts = ({ title, picture, parts }: { title: string; picture: ReactNode; parts: readonly Part[] }) => (
  <div className={styles.parts}>
    <h3 className={styles.subhead}>{title}</h3>
    {picture}
    <ul>{parts.map(({ label, kes, tone }) => (
      <li key={label}><Swatch tone={tone} dashed={!tone} /><b>{one(kes)}</b><span>{label}</span><strong><i>KES </i>{billions(kes)}</strong></li>
    ))}</ul>
  </div>
);

function InAndOut({ money, name }: BoxProps) {
  const say = useCountySay();
  const { spending, money_in: got } = money;
  const other = [got.left_from_last_year_kes, got.grants_kes, got.other_kes].map(kes => kes ?? 0);
  const otherTotal = other.reduce((sum, kes) => sum + kes, 0);
  const cameIn: Part[] = ([
    { label: say('national'), kes: got.from_national_kes ?? 0, tone: 'green' }, { label: say('raisedIn', { county: name }), kes: got.raised_here_kes ?? 0, tone: 'greenMid' },
    { label: say('other'), kes: otherTotal, tone: 'greenPale' }, { label: say('neverCame'), kes: got.never_came_kes ?? 0 },
  ] satisfies Part[]).filter(part => part.kes > 0);
  const wentOut: Part[] = ([
    { label: say('salaries'), kes: spending.salaries_kes ?? 0, tone: 'green' }, { label: say('running'), kes: spending.running_costs_kes ?? 0, tone: 'greenMid' },
    { label: say('building'), kes: spending.building.spent_kes, tone: 'greenPale' }, { label: say('notSpent'), kes: spending.not_spent_kes, tone: 'left' },
  ] satisfies Part[]).filter(part => part.kes > 0);
  const pieces = (parts: readonly Part[]) => parts.flatMap(({ kes, tone }) => tone ? [{ share: kes, text: one(kes), tone }] : []);
  const says = (parts: readonly Part[]) => parts.map(part => `${part.label}, KES ${billions(part.kes)}`).join('. ');
  const never = got.never_came_kes ?? 0;
  // More came in than was planned in two counties, so their notes are not the plan's size.
  const asPlanned = got.total_kes !== null && got.total_kes + never <= spending.given_kes * 1.005;
  const otherParts = [
    other[0] > 0 && say('otherLeft', { amount: short(other[0]) }), other[1] > 0 && say('otherGrants', { amount: short(other[1]) }), other[2] > 0 && say('otherMore', { amount: short(other[2]) }),
  ].filter((part): part is string => !!part);
  const joined = otherParts.length > 2 ? `${otherParts.slice(0, -1).join(', ')} ${say('and')} ${otherParts[otherParts.length - 1]}` : otherParts.join(` ${say('and')} `);
  return (
    <Box title={got.total_kes === null ? say('plannedOnly', { county: name, planned: amount(spending.given_kes)!, spent: amount(spending.spent_kes)! })
      : say('planned', { county: name, planned: amount(spending.given_kes)!, got: amount(got.total_kes)!, spent: amount(spending.spent_kes)! })}
      line={say(asPlanned ? 'sameSize' : 'inBillions')} meta={money.period.label} foot={<>
        <span>{joined && say('otherIs', { parts: joined })}</span>
        <End>{got.source && <CobLine source={got.source} />}<CobLine source={spending.kinds_source} /></End>
      </>}>
      <div className={styles.inAndOut}>
        {got.total_kes === null ? <div className={styles.parts}><h3 className={styles.subhead}>{say('cameIn')}</h3><NotPublished reason={got.absent_reason ?? say('noFigure')} /></div>
          : <Parts title={say('cameIn')} parts={cameIn} picture={<TapedNote pieces={pieces(cameIn)} gap={never > 0 ? { share: never, text: one(never) } : undefined} label={says(cameIn)} big={38} />} />}
        <Parts title={say('wentOut')} parts={wentOut} picture={<TornNote pieces={pieces(wentOut)} label={says(wentOut)} big={38} />} />
      </div>
    </Box>
  );
}

/** KES 737.8M and 1.51B, as in a sentence. An amount too small for that is written out. */
const short = (kes: number) => kes >= 999.95e6 ? `${(kes / 1e9).toFixed(2)}B` : kes >= 1e5 ? `${(kes / 1e6).toFixed(1)}M` : whole(kes);

/* ── What the county raises itself ── */

const FEW = 8;
const UNITS = [500e6, 250e6, 100e6, 50e6, 25e6, 10e6, 5e6, 2.5e6, 1e6, 0.5e6];
/** The smallest round note that still puts the longest row in one line. */
export const noteUnit = (most: number) => [...UNITS].reverse().find(unit => most / unit <= 27) ?? UNITS[0];

function Raised({ money, name }: BoxProps) {
  const say = useCountySay();
  const kit = useKitWords();
  const { lang } = useLang();
  const [all, setAll] = useState(false);
  const { own_income: income, income_streams: list, owed_to_county: owed, notes } = money;
  const streams = list.groups.flatMap(group => group.key === 'hospital' && group.received_kes !== null && !group.absent_reason
    // Many lines make up one county's hospital fees. Readers know them as one.
    ? [{ name: say('hospital'), aim: group.aim_kes, got: group.received_kes }]
    : group.streams.map(stream => ({ name: stream.name, aim: stream.aim_kes, got: stream.received_kes })))
    .flatMap(stream => stream.got === null || (stream.got === 0 && !stream.aim) ? [] : [{ ...stream, got: stream.got }])
    .sort((a, b) => b.got - a.got);
  const reasons = Array.from(new Set([list.absent_reason, ...list.groups.map(group => group.absent_reason)].filter((reason): reason is string => !!reason)));
  const shown = all ? streams : streams.slice(0, streams.length === FEW + 1 ? FEW + 1 : FEW);
  const unit = noteUnit(Math.max(1, ...shown.map(({ aim, got }) => Math.max(aim ?? 0, got))));
  const about = { raised: billions(income.raised_kes ?? 0), aim: billions(income.aim_kes ?? 0) };
  const known = income.raised_kes !== null && income.aim_kes !== null;
  const says = (aim: number | null, got: number) => {
    if (!aim) return { text: say('streamNoAim'), wrong: false };
    const percent = (got / aim) * 100;
    return { text: percent > 200 ? say('streamTwice') : percent >= 100 ? say('streamMet') : say('streamAimed', { percent: percent.toFixed(0) }), wrong: percent < 25 };
  };
  return (
    <Box id='raised' meta={money.period.label}
      title={income.raised_pct === null ? say('raisedLocally') : income.raised_pct > 100 ? say('raisedMore', { county: name }) : say('raisedTitle', { county: name, percent: income.raised_pct.toFixed(0) })}
      line={!known ? undefined : streams.length ? say('raisedLine', { ...about, unit: say('millions', { number: unit / 1e6 }) }) : say('raisedLineShort', about)}
      sideWidth={340}
      side={<div className={styles.stack}>
        <h3 className={styles.sideHead}>{say('stillOwe', { county: name })}</h3>
        {owed.total_kes === null ? <NotPublished reason={owed.absent_reason ?? say('noFigure')} /> : <>
          <p className={styles.big}>KES {billions(owed.total_kes)}</p>
          <p>{say(owed.total_kes > money.spending.given_kes ? 'inFees' : 'inFeesOnly')}</p>
          {owed.lines.length > 0 && <TillSlip title={say('owedTo', { county: name })} total={{ label: say('total'), value: billions(owed.total_kes) }}
            lines={[...owed.lines.map(line => ({ label: line.name, value: billions(line.amount_kes) })), ...(owed.everything_else_kes ? [{ label: say('everythingElse'), value: billions(owed.everything_else_kes) }] : [])]} />}
        </>}
        {(owed.lines_source ?? owed.source) && <CobLine source={(owed.lines_source ?? owed.source)!} dated />}
      </div>}
      foot={<><span>{streams.length > shown.length && say('smaller')}</span><End><CobLine source={list.groups[0]?.source ?? income.source} /></End></>}>
      {streams.length > 0 && <>
        <Key items={[{ label: say('raised'), tone: 'green' }, { label: say('missed'), dashed: true }]} />
        <ul className={styles.streams}>{shown.map((stream, i) => {
          const { text, wrong } = says(stream.aim, stream.got);
          const label = say('streamSays', { name: stream.name, got: short(stream.got), aim: stream.aim ? short(stream.aim) : say('noFigure') });
          const notesOf = { value: Math.max(stream.aim ?? 0, stream.got), unspent: Math.max(0, (stream.aim ?? 0) - stream.got), each: unit, label };
          return (
            <li key={`${stream.name}${i}`}>
              <b>{stream.name}</b>
              <div className={styles.streamWide}><SmallNotes {...notesOf} perRow={27} noteWidth={12} noteHeight={9} /></div>
              <div className={styles.streamPhone}><SmallNotes {...notesOf} perRow={18} noteWidth={14} noteHeight={9} /></div>
              <strong>{billions(stream.got)}</strong>
              <span data-wrong={wrong ? '' : undefined}>{text}</span>
            </li>
          );
        })}</ul>
        {streams.length > shown.length && <div><Button onClick={() => setAll(true)}>{kit('showMore', { count: streams.length - shown.length })}</Button></div>}
      </>}
      {reasons.map(reason => <p key={reason}>{reason}</p>)}
      {notes.filter(note => note.about === 'own_income').map(note => (
        <div key={note.text}><p>{note.text}</p><SourceLine publisher={say('cob')} page={note.source.page} detail={longDate(note.source.as_of, lang)} href={note.source.link} /></div>
      ))}
    </Box>
  );
}

/* ── What only Nairobi's own chapter has been read for ── */

function monthOf(month: string, lang: Lang, style: 'short' | 'long') {
  const name = new Intl.DateTimeFormat(lang === 'sw' ? 'sw-KE' : 'en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));
  return style === 'short' ? name.slice(0, 3) : name;
}

/** Twelve months from the first one paid. */
function monthsFrom(first: string, count: number) {
  const [year, month] = first.split('-').map(Number);
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(year, month - 1 + i, 1)).toISOString().slice(0, 7));
}

function Salaries({ money, name }: BoxProps) {
  const say = useCountySay();
  const { lang } = useLang();
  const { salaries, overdraft } = money.read_by_hand;
  if (!salaries) return null;
  const late = salaries.months_unpaid;
  return (
    <Box id='salaries' title={say('paidMonths', { county: name, paid: salaries.months_paid, months: salaries.months_in_year })} meta={money.period.label} sideWidth={340}
      side={<>
        <h3 className={styles.sideHead}>{say('owedToStaff')}</h3>
        <p className={styles.big} data-wrong=''>KES {billions(salaries.owed_kes)}</p>
        {overdraft && <p className={styles.small} data-ink=''>{say('overdraft', { amount: billions(overdraft.amount_kes), date: longDate(overdraft.source.as_of, lang) })}</p>}
      </>}
      foot={<><span>{say('oneSlip')}</span><End><CobLine source={overdraft?.source ?? salaries.source} pages={overdraft?.source.page && salaries.source.page ? say('pagesAnd', { first: overdraft.source.page, last: salaries.source.page }) : undefined} /></End></>}>
      <ul className={styles.slips}>{monthsFrom(salaries.paid_from, salaries.months_in_year).map(month => {
        const missed = late.includes(month);
        return (
          <li key={month} data-missed={missed ? '' : undefined}>
            <span className='sr-only'>{say(missed ? 'unpaid' : 'paid', { month: monthOf(month, lang, 'long') })}</span>
            <b aria-hidden='true'>{monthOf(month, lang, 'short')}</b>
            {missed ? <em aria-hidden='true'>{say('notPaid')}</em> : <>
              <i aria-hidden='true' /><i aria-hidden='true' /><i aria-hidden='true' />
              <svg width='20' height='15' viewBox='0 0 20 15' fill='none' stroke='currentColor' strokeWidth='3' aria-hidden='true'><path d='M1 7l6 6L19 1' /></svg>
            </>}
          </li>
        );
      })}</ul>
      {late.length > 1 && <p className={styles.measure}>{say('notProcessed', { first: monthOf(late[0], lang, 'long'), last: `${monthOf(late[late.length - 1], lang, 'long')} ${late[late.length - 1].slice(0, 4)}` })}</p>}
    </Box>
  );
}

function OtherSpending({ money, name }: BoxProps) {
  const say = useCountySay();
  const { other_spending: other, travel } = money.read_by_hand;
  if (!other) return null;
  const [course, games] = travel?.trips ?? [];
  const place = (trip: { place: string }) => trip.place.split(',')[0];
  const rows = travel ? [
    [say('inside'), travel.inside_kenya_kes], [say('abroad'), travel.abroad_kes],
    ...(course ? [[say('staffTrip', { people: course.people, place: place(course) }), course.amount_kes]] : []),
    ...(games ? [[say('gamesTrip', { people: games.people, place: place(games) }), games.amount_kes]] : []),
  ] as [string, number][] : [];
  const last = travel?.source.page ?? other.source.page;
  return (
    <Box title={say('otherTitle', { amount: say('billion', { number: (other.not_explained_kes / 1e9).toFixed(2) }) })}
      foot={<CobLine source={other.source} pages={last === other.source.page ? undefined : say('pagesAnd', { first: other.source.page!, last: last! })} />}>
      <div className={styles.otherTop}><DashedNote amount={`KES ${billions(other.not_explained_kes)}`} note={say('noBreakdown')} /><p>{say('otherLine', { county: name, total: billions(other.total_kes) })}</p></div>
      {rows.length > 0 && <div>
        <h3 className={styles.subhead}>{say('travel')}</h3>
        <ul className={styles.travel}>{rows.map(([label, kes]) => <li key={label}><span>{label}</span><b>{short(kes)}</b></li>)}</ul>
        {travel!.trips.filter(trip => trip.note).map(trip => <p key={trip.place} className={styles.small}>{place(trip)}: {trip.note}</p>)}
      </div>}
    </Box>
  );
}

function Ages({ money, alone }: { money: CountyBudget; alone: boolean }) {
  const say = useCountySay();
  const { unpaid_bills: bills, unpaid_bills_by_age: ages } = money;
  const lines = billAges(money);
  const old = (ages.over_3_years_kes ?? 0) / (bills.total_kes || 1) > 0.5;
  const from = ages.executive?.source ?? bills.source;
  const to = ages.assembly && ages.assembly.absent_reason === null ? ages.assembly.source.page : null;
  const title = say(old ? 'agesOld' : 'ages');
  if (!lines.length) return <NotPublished title={title} reason={ages.absent_reason ?? bills.absent_reason ?? say('noFigure')} source={{ publisher: say('cob'), page: from.page, href: from.link }} />;
  const undated = ages.no_age_given_kes ?? 0;
  const slip = <TillSlip title={say('ages')} total={bills.total_kes === null ? undefined : { label: say('total'), value: amount(bills.total_kes)! }} lines={[
    ...lines.map(({ kes, word, age }) => ({ label: say(word), value: amount(kes)!, wrong: age === 3 && kes > 0 && old })),
    ...(undated > 0 ? [{ label: say('undated'), value: amount(undated)! }] : []),
  ]} />;
  return (
    <Box title={title} foot={<CobLine source={from} dated pages={to && to !== from.page ? say('pagesAnd', { first: from.page!, last: to }) : undefined} />}
      side={alone ? <BillsFacts money={money} sheets={false} /> : undefined} sideWidth={440}>
      <div className={alone ? styles.slipAlone : undefined}>{slip}</div>
    </Box>
  );
}

export default function MoneyTab({ id, name }: TabProps) {
  const say = useCountySay();
  const budget = useQuery(countyQueries.budget(id));
  const wait = waiting([budget], say('money'), say('loading', { county: name }));
  if (wait) return wait;
  const money = budget.data!;
  const byHand = money.read_by_hand;
  return <>
    <InAndOut money={money} name={name} />
    <Raised money={money} name={name} />
    <Salaries money={money} name={name} />
    {byHand.other_spending ? <div className={styles.otherAndAges}><OtherSpending money={money} name={name} /><Ages money={money} alone={false} /></div> : <Ages money={money} alone />}
    <Gaps items={[
      { what: say('gapDepartments'), why: say('gapDepartmentsWhy') },
      ...(byHand.salaries || !byHand.absent_reason ? [] : [{ what: say('gapSalaries'), why: byHand.absent_reason }]),
    ]} />
  </>;
}
