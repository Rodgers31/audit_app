'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Box, LinkButton, SourceLine, VerdictTag, kesAmount, reportHref } from '@/components/kit';
import { COUNTY_EXAMPLES, POPULAR_REPORT, YEAR } from '@/data/pages/audits';
import type { AuditVerdict, CountyVerdicts, FindingCounts } from '@/lib/api/auditRecords';
import { AUDITS_PAGE_WORDS } from '@/lib/i18n/messages/audits';
import { WORST } from './ministries/[group]/accounts';
import { county } from './places';
import { whereIsIt, type Reports } from './reports';
import { useSay, useWords } from './words';
import styles from './audits.module.css';

const FIRST = 6;
const verdictIn = (place: CountyVerdicts['places'][number] | undefined, year: string) => place?.verdicts.find(item => item.year === year)?.verdict ?? null;

/** The counties with a serious finding: the worst verdict first, then the most serious findings. */
export function MostSerious({ counts, verdicts, reports }: { counts: FindingCounts; verdicts: CountyVerdicts; reports: Reports }) {
  const word = useWords(AUDITS_PAGE_WORDS);
  const [all, setAll] = useState(false);
  const newest = verdicts.years[0].year;
  const rows = counts.places.filter(place => place.counts.serious > 0)
    .map(place => ({ place, verdict: verdictIn(verdicts.places.find(({ key }) => key === place.key), newest) }))
    .sort((a, b) => (a.verdict ? WORST[a.verdict] : 4) - (b.verdict ? WORST[b.verdict] : 4) || b.place.counts.serious - a.place.counts.serious);
  const since = counts.years[counts.years.length - 1]?.year;
  const files = reports?.filter(({ scope }) => scope === 'county').length;
  if (!rows.length) return null;

  return (
    <Box title={word('hardTitle')} line={word('hardLine', { since, year: YEAR })}
      foot={<div className={styles.foot}>
        {rows.length > FIRST ? <LinkButton aria-expanded={all} onClick={() => setAll(!all)}>{all ? word('fewerSerious') : word('allSerious', { count: rows.length })}</LinkButton> : <span />}
        {!!files && <SourceLine publisher={word('auditor')} detail={word('reports', { count: files })} />}
      </div>}>
      <ul className={styles.serious}>
        {(all ? rows : rows.slice(0, FIRST)).map(({ place, verdict }) => {
          const example = COUNTY_EXAMPLES[place.key];
          const at = example && whereIsIt(example.key, reports, example.page);
          const known = county(place.key);
          return (
            <li key={place.key}>
              <Link href={known?.href ?? `/counties/${place.key}?tab=auditor`}>{known?.name ?? place.name}</Link>
              <div className={styles.seriousVerdict}>{verdict && <VerdictTag verdict={verdict} />}</div>
              <div className={styles.seriousCount}><b>{place.counts.serious}</b> {word('serious')}</div>
              <p>{example?.title}</p>
              <div className={styles.seriousMoney}>{example?.kes ? <b>{kesAmount(example.kes)}</b> : example && word('noAmount')}</div>
              {at && <SourceLine publisher={word('auditor')} page={at.page} href={at.href} />}
            </li>
          );
        })}
      </ul>
    </Box>
  );
}

const PARTS = [['wrong', 'keyWrong'], ['parts', 'keyParts'], ['clean', 'keyClean'], ['unjudged', 'keyUnjudged']] as const satisfies readonly (readonly [AuditVerdict, string])[];
const NUMBERS = { en: ['', 'one', 'two', 'three', 'four', 'five'], sw: ['', 'mmoja', 'miwili', 'mitatu', 'minne', 'mitano'] };

/** Every county's verdict, year by year. */
export function GettingBetter({ verdicts, reports, lang }: { verdicts: CountyVerdicts; reports: Reports; lang: 'en' | 'sw' }) {
  const word = useWords(AUDITS_PAGE_WORDS);
  const years = [...verdicts.years].reverse();
  const newest = verdicts.years[0], oldest = years[0];
  const names = (year: string, verdict: AuditVerdict) => verdicts.places.filter(place => verdictIn(place, year) === verdict).map(({ key, name }) => county(key) ?? { id: key, name, href: `/counties/${key}` });
  // The sentence says "a little" only while the figures do.
  const better = newest.counts.wrong < oldest.counts.wrong && newest.counts.clean <= 3;
  const worst = [...verdicts.years].slice(1).sort((a, b) => b.counts.wrong - a.counts.wrong)[0];
  const shown = [worst, newest].filter((item, i, list) => item && item.counts.wrong > 0 && list.indexOf(item) === i);
  const clean = names(newest.year, 'clean');
  const noneFor = verdicts.years.slice(1).findIndex(({ counts }) => counts.clean > 0);
  const before = noneFor < 0 ? verdicts.years.length - 1 : noneFor;
  const report = worst && reports?.find(item => item.kind === 'executives' && item.year === worst.year);

  return (
    <Box title={word(better ? 'betterTitle' : 'betterAsk')} line={word('betterLine', { total: newest.counts.total })}
      foot={<div className={styles.foot}><span>{better && <b className={styles.strong}>{word('betterFoot')}</b>}</span>
        <span className={styles.sources}>
          {newest.year === YEAR && <SourceLine publisher={word('auditor')} detail={word('popularPage', { page: word('to', { from: 22, to: 25 }) })} href={`${POPULAR_REPORT}#page=22`} />}
          {report && <SourceLine publisher={word('auditor')} detail={word('yearReport', { year: report.year })} href={reportHref(report.url)} />}
        </span></div>}>
      <div className={styles.better}>
        <div>
          <ul className={styles.key}>{PARTS.filter(([verdict]) => years.some(({ counts }) => counts[verdict] > 0)).map(([verdict, label]) => <li key={verdict}><i aria-hidden='true' data-verdict={verdict} />{word(label)}</li>)}</ul>
          <ul className={styles.years}>
            {years.map(({ year, counts }) => (
              <li key={year}>
                <b>{year}</b>
                <div role='img' aria-label={word('yearSays', { year, wrong: counts.wrong, parts: counts.parts, clean: counts.clean })}>
                  {PARTS.filter(([verdict]) => counts[verdict] > 0).map(([verdict]) => (
                    <span key={verdict} data-verdict={verdict} style={{ flexGrow: counts[verdict] }}>{counts[verdict]}{verdict === 'parts' && <i> {word('withParts')}</i>}</span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className={styles.wrongNames}>
          {shown.map((item, i) => (
            <div key={item.year}>
              <h3>{word(i ? 'andIn' : 'wrongIn', { year: item.year })}</h3>
              <ul>{names(item.year, 'wrong').map(({ id, name, href }) => <li key={id}><Link href={href}>{name}</Link></li>)}</ul>
            </div>
          ))}
          {clean.length === 1 && <p><b>{clean[0].name}</b> {word('onlyClean', { year: newest.year })}{before > 1 && ` ${word('noneBefore', { count: NUMBERS[lang][before] ?? before })}`}</p>}
        </div>
      </div>
    </Box>
  );
}
