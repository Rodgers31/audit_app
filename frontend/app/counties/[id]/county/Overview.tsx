'use client';

import { useQuery } from '@tanstack/react-query';
import { useYears } from '@/components/YearsProvider';
import {
  Box, Building, ButtonLink, FindingCard, findingTitle, FindingYears, GradeLetter, kesAmount, Key, NotPublished, reportHref, SourceLine, TextLink,
  TornStrip, VerdictFile,
} from '@/components/kit';
import { useKitWords } from '@/components/kit/useKitWords';
import type { AuditFinding } from '@/lib/api/auditRecords';
import type { CountyBudget } from '@/lib/api/budgetRecords';
import { amount, billions, longDate, SHORT_QUOTE } from '@/lib/counties/figures';
import { useLang } from '@/lib/i18n/LangProvider';
import { useFindingsPage } from '@/lib/react-query/useAuditRecords';
import { yearsInWords } from '@/lib/years';
import { countyQueries, newestAsked } from '../countyQueries';
import { viewQuery } from '../countyView';
import { BillsFacts, BillsPicture, billsTitle } from './Bills';
import styles from './County.module.css';
import { AuditSlip, MoneySlip } from './Grades';
import MoreAbout from './MoreAbout';
import { CobLine, End, FigureNotes, judged, LETTER_WORDS, useCountySay, waiting, type CountySay, type Judged, type TabProps } from './shared';

/** The biggest amounts that come with the auditor's words, and short ones before long ones. */
export function twoToShow(findings: readonly AuditFinding[]): AuditFinding[] {
  const quoted = findings.filter(finding => finding.plain?.quote);
  const short = quoted.filter(finding => finding.plain!.quote!.length <= SHORT_QUOTE);
  return Array.from(new Set([...short, ...quoted, ...findings])).slice(0, 2);
}

function verdictTitle(say: CountySay, county: string, verdict: Judged | null) {
  if (verdict?.is === 'clean') return say(verdict.same === 1 ? 'verdictClean' : 'verdictCleanToo', { county });
  return say(verdict?.is === 'wrong' ? 'verdictWrong' : verdict?.is === 'unjudged' ? 'verdictUnjudged' : 'verdictParts', { county });
}

function verdictLine(say: CountySay, verdict: Judged) {
  if (verdict.is === 'clean') return say('cleanMeans');
  const values = { year: verdict.year, count: verdict.same };
  return verdict.clean.length === 1 ? say('oneJudgement', { ...values, clean: verdict.clean[0] }) : say('oneJudgementMore', values);
}

function VerdictBox({ id, name }: TabProps) {
  const say = useCountySay();
  const kit = useKitWords();
  const { county_audit: auditYear } = useYears();
  const verdicts = useQuery(countyQueries.verdicts());
  const counts = useQuery(countyQueries.counts(id));
  const asked = newestAsked(id, counts.data, auditYear);
  const newest = useFindingsPage(asked ?? {}, asked !== null);
  const wait = waiting(asked ? [verdicts, counts, newest] : [verdicts, counts], say('wrote'), say('loading', { county: name }));
  if (wait) return wait;
  const verdict = judged(verdicts.data, id, auditYear);
  const all = counts.data?.counts?.total;
  const year = counts.data?.years.find(item => item.year === auditYear);
  const cards = twoToShow(newest.data?.findings ?? []);
  return (
    <Box title={verdictTitle(say, name, verdict)} foot={<>
      {all ? <ButtonLink kind='main' href={viewQuery({ tab: 'auditor', year: 'all' })}>{say('seeAll', { count: all })}</ButtonLink> : <span />}
      {verdict && <End><SourceLine publisher={kit('auditor')} page={verdict.report.page} detail={auditYear} href={reportHref(verdict.report.url, verdict.report.page)} /></End>}
    </>}>
      <div className={styles.verdict}>
        <div className={styles.file}>{verdict ? <VerdictFile verdict={verdict.is} above={say('executiveOf')} name={id === 'nairobi' ? 'Nairobi City' : name} year={auditYear} /> : <NotPublished reason={say('notRead')} />}</div>
        <div className={styles.stack}>
          {verdict && <p className={styles.measure}>{verdictLine(say, verdict)}</p>}
          <div>
            <h3 className={styles.subhead}>{say('wrote')}</h3>
            <p className={styles.small}>{year && cards.length
              ? say(cards.length > 1 ? 'twoOf' : 'oneOf', { count: year.total, year: auditYear, serious: year.serious ? say('someSerious', { count: year.serious }) : say('noneSerious') })
              : say('noWords', { year: auditYear })}</p>
          </div>
          {cards.length > 0 && <div className={styles.two}>{cards.map(finding => (
            <FindingCard key={finding.key} finding={{ ...finding, office: say(/assembly/i.test(finding.office) ? 'assembly' : 'executive') }} />
          ))}</div>}
        </div>
      </div>
    </Box>
  );
}

function BuildingBox({ money, name }: { money: CountyBudget; name: string }) {
  const say = useCountySay();
  const { building, salaries_and_running_costs: running, ...all } = money.spending;
  // From the shillings themselves: 28.46 is 28, though its one decimal, 28.5, would round to 29.
  const percent = (part: { spent_kes: number; given_kes: number }) => ((part.spent_kes / part.given_kes) * 100).toFixed(0);
  if (building.spent_pct === null || running.spent_pct === null || all.spent_pct === null) {
    return <NotPublished title={say('building')} reason={say('noFigure')} source={{ publisher: say('cob'), page: all.kinds_source.page, href: all.kinds_source.link }} />;
  }
  const wrong = building.spent_pct < 50;
  const strip = (part: { spent_kes: number; given_kes: number }, left: number) => (
    <TornStrip percent={(part.spent_kes / part.given_kes) * 100} tone='green' height={56} text={say('spent', { amount: billions(part.spent_kes) })} label={`${say('ofEvery', { percent: percent(part) })}: ${say('spent', { amount: billions(part.spent_kes) })}`}
      restText={left > 0 ? say('left', { amount: amount(left)! }) : undefined} />
  );
  return (
    <Box title={wrong && running.spent_pct >= 85 ? say('salariesNotBuilding') : say('buildingSpent', { county: name, percent: percent(building) })}
      meta={money.period.label} foot={<><span>{say('oneBlock')}</span><End><CobLine source={all.kinds_source} table /></End></>}>
      <div className={styles.building}>
        <Building percent={building.spent_pct} tone={wrong ? 'red' : 'green'} label={say('blocks', { percent: percent(building) })} />
        <div className={styles.stack}>
          <div>
            <p className={styles.big} data-wrong={wrong ? '' : undefined}>{say('ofEvery', { percent: percent(building) })}</p>
            <p>{say('forBuilding', { spent: billions(building.spent_kes), given: billions(building.given_kes) })}</p>
          </div>
          <div className={styles.strip}>
            <p><b>{say('ofEvery', { percent: percent(running) })}</b> {say('forSalaries')}</p>
            {strip(running, 0)}
          </div>
          <div className={styles.strip}>
            <p><b>{say('ofEvery', { percent: percent(all) })}</b> {say('inAll')}</p>
            {strip(all, all.not_spent_kes)}
          </div>
          <FigureNotes money={money} about={['budget', 'spent']} />
        </div>
      </div>
    </Box>
  );
}

function FiveYears({ id, name }: TabProps) {
  const say = useCountySay();
  const kit = useKitWords();
  const counts = useQuery(countyQueries.counts(id));
  const { county_audit: auditYear } = useYears();
  const { lang } = useLang();
  const executive = useQuery(countyQueries.executive(id));
  const biggest = useQuery(countyQueries.biggest(id));
  const asked = newestAsked(id, counts.data, auditYear);
  const newest = useFindingsPage(asked ?? {}, asked !== null);
  const wait = waiting([counts, executive, biggest], say('questioned'), say('loading', { county: name }));
  if (wait) return wait;
  const total = counts.data?.counts?.total ?? null;
  if (total === null) return <NotPublished title={say('questioned')} reason={say('notRead')} />;
  const years = [...counts.data!.years].sort((a, b) => a.year.localeCompare(b.year));
  // The two findings at the top of the page are not told twice.
  const shown = new Set(twoToShow(newest.data?.findings ?? []).map(finding => finding.key));
  const questioned = biggest.data!.findings.filter(finding => finding.level !== 'note' && finding.amount && !shown.has(finding.key)).slice(0, 3);
  const about = executive.data!.total;
  return (
    <Box title={say('raisedInYears', { count: total, years: yearsInWords(auditYear, lang) })} foot={<>
      <span>{about !== null && say('whose', { executive: about, assembly: total - about })}</span>
      <End><SourceLine publisher={kit('auditor')} detail={say('reports')} /></End>
    </>}>
      <div className={styles.fiveYears}>
        <div className={styles.stack}>
          <FindingYears years={years} height={130} />
          <Key items={[{ label: kit('serious'), tone: 'red' }, { label: kit('warning'), tone: 'amber' }, { label: kit('note'), tone: 'grey' }]} />
          <p className={styles.small}>{say('seriousMeans')}</p>
        </div>
        {questioned.length > 0 && <div>
          <h3 className={styles.subhead}>{say('questioned')}</h3>
          <ul className={styles.questioned}>{questioned.map(finding => (
            <li key={finding.key}>
              <b>{kesAmount(finding.amount!.kes)}</b>
              <div>
                <TextLink href={viewQuery({ tab: 'auditor', year: finding.year, finding: finding.key }, auditYear)}>{findingTitle(finding)}</TextLink>
                <SourceLine publisher={kit('auditor')} page={finding.report.page} detail={finding.year} href={reportHref(finding.report.copy_url ?? finding.report.url, finding.report.page)} />
              </div>
            </li>
          ))}</ul>
          <p className={styles.small}>{say('notAdded')}</p>
        </div>}
      </div>
    </Box>
  );
}

function TwoGrades({ id, name }: TabProps) {
  const say = useCountySay();
  const about = useQuery(countyQueries.about(id));
  const audit = useQuery(countyQueries.auditGrade(id));
  const title = say('addUp', { county: name });
  const wait = waiting([about, audit], title, say('loading', { county: name }));
  if (wait) return wait;
  const money = about.data!.grade;
  return (
    <Box title={title} foot={<><span>{say('bandLine')}</span><End><TextLink href={viewQuery({ tab: 'scores' })}>{say('whatTheyMean')}</TextLink></End></>}>
      <div className={styles.grades}>
        <div className={styles.stack}>
          {money ? <>
            <div className={styles.grade}><GradeLetter letter={money.letter} /><h3>{say('moneyIs', { word: say(LETTER_WORDS[money.letter]) })}</h3></div>
            <MoneySlip grade={money} />
          </> : <><h3 className={styles.subhead}>{say('moneyTitle')}</h3><NotPublished reason={say('noGrade')} /></>}
        </div>
        <div className={styles.stack}>
          {audit.data ? <>
            <div className={styles.grade}><GradeLetter letter={audit.data.letter} /><h3>{say('auditIs', { word: say(LETTER_WORDS[audit.data.letter]) })}</h3></div>
            <AuditSlip grade={audit.data} />
          </> : <><h3 className={styles.subhead}>{say('auditTitle')}</h3><NotPublished reason={say('noGrade')} /></>}
        </div>
      </div>
    </Box>
  );
}

export default function Overview({ id, name }: TabProps) {
  const say = useCountySay();
  const { lang } = useLang();
  const budget = useQuery(countyQueries.budget(id, useYears()));
  const money = budget.data;
  const wait = waiting([budget], say('billsOf', { county: name }), say('loading', { county: name }));
  return <>
    <VerdictBox id={id} name={name} />
    {wait ?? <>
      <Box title={billsTitle(say, name, money!.unpaid_bills.share_of_budget_pct)} meta={longDate(money!.unpaid_bills.source.as_of, lang)}
        side={<BillsFacts money={money!} />} sideWidth={400}><BillsPicture money={money!} /></Box>
      <BuildingBox money={money!} name={name} />
    </>}
    <FiveYears id={id} name={name} />
    <TwoGrades id={id} name={name} />
    <MoreAbout id={id} name={name} />
  </>;
}
