'use client';

import { useQueries, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo } from 'react';
import { useYears } from '@/components/YearsProvider';
import { Box, ButtonLink, DashedNote, DidNotLoad, FindingsList, FindingYears, LEVELS, LevelSwatch, Loading, reportHref, SourceLine, Sources, VerdictFile, VerdictGuide, type Level } from '@/components/kit';
import { useKitWords } from '@/components/kit/useKitWords';
import type { FindingCounts, LevelCounts } from '@/lib/api/auditRecords';
import { HOW_GIVEN } from '@/data/pages/audits';
import { CANCELLED, UNACCOUNTED } from '@/data/pages/countyNairobi';
import { amount, compareHref, COUNTY_NAMES, countyHref, whole } from '@/lib/counties/figures';
import { useLang } from '@/lib/i18n/LangProvider';
import { auditYears, FIRST_AUDIT_YEAR, yearsInWords } from '@/lib/years';
import { countyQueries, yearsAsked } from '../countyQueries';
import { viewFrom, viewQuery, type CountyView } from '../countyView';
import styles from './County.module.css';
import { judged, useCountySay, waiting, type CountySay, type Judged, type TabProps } from './shared';

const LEVEL_WORD = { serious: 'serious', warning: 'warnings', note: 'notes' } as const satisfies Record<Level, string>;
const MANY = { serious: 'seriousMany', warning: 'warningMany', note: 'noteMany' } as const;

const isAssembly = (office: string) => /assembly/i.test(office);

function verdictWords(say: CountySay, name: string, { year, is, same }: Judged) {
  const values = { county: name, count: same, year };
  if (is === 'wrong') return { title: say('verdictWrong', values), line: say('wrongMeans', values) };
  if (is === 'clean') return { title: say(same === 1 ? 'verdictClean' : 'verdictCleanToo', values), line: say('cleanMeans') };
  if (is === 'unjudged') return { title: say('verdictUnjudged', values), line: say('unjudgedMeans', values) };
  return { title: say('verdictParts', values), line: say('partsMeans', values) };
}

function Guide({ verdict }: { verdict: Judged }) {
  const say = useCountySay();
  const kit = useKitWords();
  const { url } = verdict.report;
  return (
    <div className={styles.guide}>
      <h3 className={styles.sideHead}>{say('fourVerdicts')}</h3>
      <VerdictGuide current={verdict.is} />
      <Sources items={[
        ...(verdict.pages ? [{ publisher: kit('auditor'), page: say('pages', { first: verdict.pages[0], last: verdict.pages[1] }), detail: verdict.year, href: reportHref(url, verdict.pages[0]) }] : []),
        ...(verdict.year === HOW_GIVEN.year ? [{ publisher: kit('auditor'), page: HOW_GIVEN.page, detail: say('howGiven'), href: reportHref(url, HOW_GIVEN.page) }] : []),
      ]} />
    </div>
  );
}

/** The report for the public names two counties, and this is the one it names first. */
function NotAccounted({ name }: { name: string }) {
  const say = useCountySay();
  const kit = useKitWords();
  const [own, second] = UNACCOUNTED.counties;
  return <>
    <div className={styles.unaccounted}>
      <DashedNote amount={`KES ${amount(own.kes)}`} note={say('notAccounted')} />
      <div><p>{say('popularSays', { year: UNACCOUNTED.year, second: COUNTY_NAMES[second.id], amount: amount(second.kes)! })}</p>
        <SourceLine publisher={say('popular')} page={UNACCOUNTED.source.page} href={reportHref(UNACCOUNTED.source.url, UNACCOUNTED.source.page)} /></div>
    </div>
    <hr className={styles.line} />
    <div>
      <h3 className={styles.subhead}>{say('cameBack')}</h3>
      <div className={styles.again}>{CANCELLED.map(({ year, payments, kes, page, url }) => (
        <div key={year}><p className={styles.small}>{say('cancelled', { count: whole(payments), year })}</p><p className={styles.big} data-wrong=''>KES {amount(kes)}</p>
          <SourceLine publisher={kit('auditor')} page={page} href={reportHref(url, page)} /></div>
      ))}</div>
      <p>{say('noReason', { county: name, year: CANCELLED[1].year })}</p>
    </div>
  </>;
}

function Years({ counts, view, go }: { counts: FindingCounts; view: CountyView; go: (next: Partial<CountyView>) => void }) {
  const say = useCountySay();
  const { lang } = useLang();
  const { county_audit: auditYear } = useYears();
  const years = [...counts.years].sort((a, b) => a.year.localeCompare(b.year));
  const all = counts.counts;
  const serious = years.filter(year => year.serious > 0);
  return <>
    <h3 className={styles.sideHead}>{say('eachYear')}</h3>
    <FindingYears years={years} height={76} current={view.year === 'all' ? undefined : view.year} onPick={year => go({ year, finding: null, level: 'all' })} />
    {all && <div>
      <p className={styles.levels}>{LEVELS.map(level => (
        <a key={level} href={`${viewQuery({ tab: 'auditor', year: 'all', level, beside: view.beside })}#findings`} data-level={level}
          onClick={event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey) return;
            event.preventDefault();
            go({ year: 'all', level, finding: null });
            document.getElementById('findings')?.scrollIntoView();
          }}>
          <LevelSwatch level={level} /><span><b>{all[level]}</b> {say(LEVEL_WORD[level])}</span>
        </a>
      ))}<span>{say('inYears', { years: yearsInWords(auditYear, lang) })}</span></p>
      {serious.length > 0 && serious.every(({ year }) => !auditYears(auditYear).slice(-2).includes(year)) && <p className={styles.after}>{say('noneRecent')}</p>}
    </div>}
  </>;
}

/** The way back for a reader who came from two counties side by side. */
function Beside({ id, name, view, own }: TabProps & { view: CountyView; own: LevelCounts | null }) {
  const say = useCountySay();
  const kit = useKitWords();
  const other = useQuery({ ...countyQueries.counts(view.beside ?? ''), enabled: view.beside !== null });
  if (!view.beside) return null;
  const which = view.level === 'all' ? 'total' : view.level;
  const link = (county: string, label: string, count: number | undefined, current: boolean) => (
    <a key={county} href={`${countyHref(county)}${viewQuery({ tab: 'auditor', year: 'all', level: view.level, beside: current ? view.beside : id })}`} aria-current={current ? 'page' : undefined}>
      {label} {count !== undefined && <b>{count}</b>}</a>
  );
  return (
    <nav className={styles.beside} aria-label={say('backToCompare')}>
      <span>{say('comparing', { what: view.level === 'all' ? say('allLevels') : kit(MANY[view.level]).toLowerCase(), first: FIRST_AUDIT_YEAR })}</span>
      <span>{link(id, name, own?.[which], true)}{link(view.beside, COUNTY_NAMES[view.beside], other.data?.counts?.[which], false)}</span>
      <ButtonLink href={compareHref([id, view.beside])}>{say('backToCompare')}</ButtonLink>
    </nav>
  );
}

export default function AuditorTab({ id, name }: TabProps) {
  const say = useCountySay();
  const { lang } = useLang();
  const { county_audit: auditYear } = useYears();
  const address = useSearchParams();
  const view = viewFrom(address, id, auditYear);
  const verdicts = useQuery(countyQueries.verdicts());
  const counts = useQuery(countyQueries.counts(id));
  const lists = useQueries({ queries: yearsAsked(view.year, auditYear).map(year => countyQueries.findings(id, year)) });
  const go = (next: Partial<CountyView>) => window.history.replaceState(null, '', `${window.location.pathname}${viewQuery({ ...view, tab: 'auditor', ...next }, auditYear)}${window.location.hash}`);

  // A link shared before links said the year. Its finding may be from the audit before the newest one.
  const { finding } = view;
  const before = finding && address.get('year') === null ? auditYears(auditYear).at(-2) : undefined;
  const has = (list: { data?: { findings: readonly { key: string }[] } }) => !!list.data?.findings.some(item => item.key === finding);
  const seek = before !== undefined && lists[0].data !== undefined && !has(lists[0]);
  const older = useQuery({ ...countyQueries.findings(id, before ?? auditYear), enabled: seek });
  const foundIn = seek && has(older) ? before : undefined;
  useEffect(() => { if (foundIn) go({ year: foundIn }); }, [foundIn]); // eslint-disable-line react-hooks/exhaustive-deps

  const verdict = judged(verdicts.data, id, auditYear);
  const loading = say('loading', { county: name });
  const wait = waiting([verdicts, counts], say('auditor'), loading);
  const words = verdict && verdictWords(say, name, verdict);
  const nairobi = id === UNACCOUNTED.counties[0].id;

  const reads = lists.map(list => list.dataUpdatedAt).join();
  const late = lists.filter(list => list.data === undefined);
  const failed = late.filter(list => list.isError);
  const found = useMemo(() => lists.flatMap(list => list.data?.findings ?? [])
    // An office is written several ways over the years of reports. A county has two.
    .map(finding => ({ ...finding, office: say(isAssembly(finding.office) ? 'assembly' : 'executive') })), [reads, say]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => view.office === 'whole' ? found : found.filter(finding => finding.office === say(view.office as 'executive' | 'assembly')), [found, view.office, say]);
  const count = shown.length;
  const allYears = say('allYears', { years: yearsInWords(auditYear, lang) });
  const title = view.year === 'all' ? say('allFindings', { count, years: yearsInWords(auditYear, lang) }) : view.year === auditYear ? say('newestFindings', { count }) : say('yearFindings', { count, year: view.year });
  return <>
    {view.beside && <Beside id={id} name={name} view={view} own={counts.data?.counts ?? null} />}
    {wait ?? <Box title={nairobi ? say('mostUnaccounted', { county: name }) : words?.title ?? say('auditor')} sideWidth={430}
      side={<Years counts={counts.data!} view={view} go={go} />} foot={nairobi && verdict ? <Guide verdict={verdict} /> : undefined}>
      {nairobi ? <NotAccounted name={name} /> : verdict && words ? (
        <div className={styles.judged}>
          <VerdictFile verdict={verdict.is} above={say('accountsOf')} name={name} year={verdict.year} size='small' />
          <div className={styles.stack}><p>{words.line}</p><Guide verdict={verdict} /></div>
        </div>
      ) : <p>{say('notRead')}</p>}
    </Box>}
    {failed.length ? <DidNotLoad title={say('auditor')} retrying={failed.some(list => list.isFetching)} onRetry={() => failed.forEach(list => void list.refetch())} />
      : late.length || foundIn || (seek && older.isLoading) ? <Loading title={say('auditor')} label={loading} height={420} width={1200} />
        : <FindingsList id='findings' search findings={shown} title={title} level={view.level} open={view.finding ?? undefined} onOpen={finding => go({ finding })}
          years={{ value: view.year, onChange: year => go({ year, finding: null }),
            options: [...[...auditYears(auditYear)].reverse().map(year => ({ value: year, label: year === auditYear ? say('newestYear', { year }) : year })), { value: 'all', label: allYears }] }}
          offices={{ value: view.office, onChange: office => go({ office: office as CountyView['office'], finding: null }),
            options: [{ value: 'whole', label: say('whole') }, { value: 'executive', label: say('executive') }, { value: 'assembly', label: say('assembly') }] }}
          rowNote={finding => view.year === 'all' ? finding.year : null} noReport={finding => finding.report.url_absent_reason}
          empty={lists.some(list => list.data?.absent_reason) ? say('notRead') : say('noFindings', { year: view.year === 'all' ? allYears : view.year })} foot={<p>{say('labels')}</p>} />}
  </>;
}
