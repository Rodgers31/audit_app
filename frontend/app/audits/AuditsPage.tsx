'use client';

import { Box, Button, ButtonLink, DashedNote, DidNotLoad, FindingCard, Gaps, Loading, Page, PageHeader, SourceLine, TextLink, kesAmount, reportHref } from '@/components/kit';
import { COUNTY_EXAMPLES, COUNTY_PROBLEMS, NATIONAL_THREE, NATIONAL_VERDICT_PAGES, YEAR } from '@/data/pages/audits';
import { BUILDINGS } from '@/data/pages/buildings';
import { officeName } from '@/data/pages/ministries';
import { UNACCOUNTED } from '@/data/pages/unaccounted';
import { useLang } from '@/lib/i18n/LangProvider';
import { AUDITS_PAGE_WORDS } from '@/lib/i18n/messages/audits';
import { useAuditReportList, useCountyVerdicts, useFindingCounts, useNationalVerdicts } from '@/lib/react-query/useAuditRecords';
import { GettingBetter, MostSerious } from './Counties';
import CountyMoney from './CountyMoney';
import EveryFinding from './EveryFinding';
import Finder from './Finder';
import { county } from './places';
import { asFinding, whereIsIt } from './reports';
import SameBuilding from './SameBuilding';
import { saveTable } from './saveCsv';
import ShareButton from './ShareButton';
import { useAddress } from './useAddress';
import { useWords } from './words';
import styles from './audits.module.css';

/** The three accounts the national findings are about. */
const NATIONAL_OFFICES = ['2031', '1083', '1071'];

export default function AuditsPage() {
  const word = useWords(AUDITS_PAGE_WORDS);
  const { lang } = useLang();
  const own = lang === 'sw' ? 'sw' : 'en';
  const address = useAddress();
  const { asked, choose } = address;
  const verdictsRead = useCountyVerdicts();
  const countsRead = useFindingCounts({ scope: 'county' });
  const nationalRead = useNationalVerdicts();
  const reportsRead = useAuditReportList();
  const verdicts = verdictsRead.data, counts = countsRead.data, national = nationalRead.data, reports = reportsRead.data?.reports;
  const newest = verdicts?.years[0];

  const numbered = (name: string, last: number) => { const n = Number(asked.get(name) ?? 0) - 1; return Number.isInteger(n) && n >= 0 && n < last ? n : 0; };
  // The counts are for the newest audit, and the pages we know are in one year's report.
  const nationalYear = national?.year ?? YEAR;
  const nationalReport = reports?.find(({ scope, year }) => scope === 'national' && year === nationalYear);
  const nationalPages = nationalYear === YEAR ? NATIONAL_VERDICT_PAGES : null;
  const nationalCounts = national?.years.find(({ year }) => year === national.year)?.counts;
  const nakuru = COUNTY_EXAMPLES.nakuru;
  const nakuruAt = whereIsIt(nakuru.key, reports);
  const gone = reports?.filter(({ scope, url }) => scope === 'county' && !url) ?? [];

  function searchAll(words: string) {
    choose({ q: words, place: null, year: null, level: null, more: null, finding: null });
    const box = document.getElementById('findings');
    box?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    document.getElementById('findings-title')?.focus({ preventScroll: true });
  }

  function save() {
    if (!verdicts) return;
    const years = verdicts.years.map(({ year }) => year);
    saveTable('county-audits', ['County', ...years.map(year => `Verdict ${year}`), ...years.map(year => `Findings ${year}`), 'Serious findings, all years', 'Warnings, all years', 'Notes, all years'],
      verdicts.places.map(place => {
        const count = counts?.places.find(({ key }) => key === place.key);
        return [county(place.key)?.name ?? place.name, ...years.map(year => place.verdicts.find(item => item.year === year)?.label),
          ...years.map(year => count?.years.find(item => item.year === year)?.total), count?.counts.serious, count?.counts.warning, count?.counts.note];
      }));
  }

  const retry = { onRetry: () => { [verdictsRead, countsRead, nationalRead, reportsRead].filter(({ isError }) => isError).forEach(read => read.refetch()); } };
  const waiting = (title: string, read: { isError: boolean; isFetching: boolean }, height: number) => (read.isError
    ? <DidNotLoad title={title} {...retry} retrying={read.isFetching} /> : <Loading title={title} label={word('loading')} height={height} width={1200} />);

  return (
    <Page header={<PageHeader title={word('title')}
      line={newest && word(newest.counts.clean ? 'line' : 'lineNone', { clean: newest.counts.clean, total: newest.counts.total, year: newest.year })}
      actions={<div className={styles.actions}><ShareButton title={word('title')} /><Button onClick={save} disabled={!verdicts}>{word('download')}</Button></div>} />}>
      {verdicts ? <Finder counties={verdicts} national={national} nationalUrl={nationalReport?.url ?? null} onSearchAll={searchAll} /> : waiting(word('findTitle'), verdictsRead, 480)}
      <CountyMoney reports={reports} chosen={numbered('problem', COUNTY_PROBLEMS.length)} onChoose={i => choose({ problem: i ? String(i + 1) : null })} />
      <SameBuilding reports={reports} chosen={numbered('building', BUILDINGS.length)} onChoose={i => choose({ building: i ? String(i + 1) : null })} />

      <Box title={word('nationalTitle')} line={nationalCounts && word('nationalLine', { ...nationalCounts })}
        foot={<div className={styles.foot}><ButtonLink kind='main' href='/audits/ministries'>{word('seeMinistries')}</ButtonLink>
          <SourceLine publisher={word('auditor')} page={nationalPages && word('to', nationalPages)} detail={nationalYear} href={reportHref(nationalReport?.url, nationalPages?.from)} /></div>}>
        <div className={styles.three}>
          {NATIONAL_THREE.map((finding, i) => <FindingCard key={finding.key} showYear finding={asFinding(finding, reports, YEAR, 'national', officeName({ id: NATIONAL_OFFICES[i], name: finding.office }, lang, true))} />)}
        </div>
      </Box>

      {counts && verdicts ? <MostSerious counts={counts} verdicts={verdicts} reports={reports} /> : waiting(word('hardTitle'), countsRead.isError ? countsRead : verdictsRead, 360)}

      <section className={styles.lost} aria-labelledby='money-lost'>
        <div className={styles.lostNote}><DashedNote amount={kesAmount(nakuru.kes)!} note={word('lostAmount')} /></div>
        <div className={styles.lostWords}>
          <h2 id='money-lost'>{word('lostTitle')}</h2>
          <p>{word('lostLine', UNACCOUNTED)}</p>
          <SourceLine publisher={word('auditor')} page={nakuruAt.page} detail={YEAR} href={nakuruAt.href} />
        </div>
        <ButtonLink kind='main' href='/accountability/unaccounted-funds'>{word('seeThem')}</ButtonLink>
      </section>

      {verdicts ? <GettingBetter verdicts={verdicts} reports={reports} lang={own} /> : waiting(word('betterAsk'), verdictsRead, 260)}
      <EveryFinding address={address} years={(counts?.years ?? verdicts?.years ?? []).map(({ year }) => year)} nationalYear={national?.year} />

      <Gaps items={[
        ...(national ? [{ what: word('gapNational', { year: national.year }), why: word('gapNationalWhy') }] : []),
        ...(gone.length ? [{ what: word('gapReports'), why: word('gapReportsWhy', { count: gone.length, total: reports!.filter(({ scope }) => scope === 'county').length }) }] : []),
      ]} />
      <p className={styles.law}><b>{word('constitution')}</b><TextLink href='/learn?article=229'>{word('article')}</TextLink></p>
    </Page>
  );
}
