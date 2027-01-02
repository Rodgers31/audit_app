'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import {
  Box, Button, DidNotLoad, FindingsList, GrowingBars, Loading, Page, PageHeader, Picker, SourceLine, TextLink, VerdictStamp, VerdictTag, kesAmount, reportHref,
} from '@/components/kit';
import { mendHeading, oldProblems, sameIssue } from '@/data/pages/issues';
import { MINISTRY_GROUPS, ministryGroup, namesOffice, officeName, officeOf, officeWithin } from '@/data/pages/ministries';
import { FACTS_YEAR, GROWING_DEBTS, PROJECT_FACTS } from '@/data/pages/ministryFacts';
import type { AuditAccount, AuditFinding, MinistryGroup } from '@/lib/api/auditRecords';
import { useLang } from '@/lib/i18n/LangProvider';
import type { Lang } from '@/lib/i18n/messages';
import { MINISTRY_AUDIT_WORDS } from '@/lib/i18n/messages/audits';
import { auditRecordQueries, useEveryFinding, useMinistryGroup } from '@/lib/react-query/useAuditRecords';
import { biggestPieceFirst } from '../../pieces';
import { saveFindings } from '../../saveCsv';
import { useWords, yearEnds } from '../../words';
import { FIRST, chosenAccount, firstRows, namedOffice, officeCards, worstFirst } from './accounts';
import styles from './group.module.css';

const accountLabel = (account: AuditAccount, lang: Lang) => PROJECT_FACTS[account.id]?.name ?? officeName(account, lang);
/** "Health’s", "Schools’", "the Judiciary’s". Kiswahili needs only the name. */
const whose = (name: string, lang: Lang) => lang === 'sw' ? name : `${name.replace(/^The /, 'the ')}${/s$/i.test(name) ? '’' : '’s'}`;
const address = (slug: string, office: string, finding?: string) =>
  `/audits/ministries/${slug}?office=${encodeURIComponent(office)}${finding ? `&finding=${encodeURIComponent(finding)}` : ''}`;

/** What to say when the server holds no findings yet. */
function useAbsentWords() {
  const word = useWords(MINISTRY_AUDIT_WORDS);
  return (reason: string | null, year: string) => word(reason === 'report_not_read_to_the_end' ? 'stillReading' : 'notRead', { year });
}

/** A link that changes the page's address without loading the page again. */
function Pick({ href, onPick, current, className, children }: {
  href: string; onPick: () => void; current?: boolean; className?: string; children: ReactNode;
}) {
  const click = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onPick();
  };
  return <a href={href} onClick={click} aria-current={current ? 'true' : undefined} className={className}>{children}</a>;
}

function OfficeCards({ group, chosen, onPick }: { group: MinistryGroup; chosen: AuditAccount; onPick: (id: string) => void }) {
  const word = useWords(MINISTRY_AUDIT_WORDS);
  const { lang } = useLang();
  const cards = officeCards(group);
  const at = cards.findIndex(({ id }) => id === officeOf(chosen.id));
  const [all, setAll] = useState(false);
  const every = all || at >= FIRST;
  const shown = every ? cards : cards.slice(0, FIRST);
  return (
    <section aria-label={word('offices')} className={styles.offices}>
      <ul className={styles.cards} style={{ '--cards': Math.min(FIRST, cards.length) } as React.CSSProperties}>
        {shown.map(office => {
          const total = office.counts?.total;
          const most = kesAmount(office.largest_finding?.amount?.kes);
          return (
            <li key={office.id}>
              <Pick href={address(group.slug, office.id)} onPick={() => onPick(office.id)} current={office.id === officeOf(chosen.id)} className={styles.card}>
                <span className={styles.cardTop}>
                  <b>{officeName(office, lang)}</b>
                  {office.verdict && <VerdictStamp verdict={office.verdict} />}
                </span>
                {total !== undefined && <span className={styles.cardCount}>{total === 0 ? word('noFindings') : total === 1 ? word('oneFinding') : word('findings', { count: total })}</span>}
                {!!total && <span className={styles.cardMost}>{most ? word('biggest', { amount: most }) : word('noAmount')}</span>}
              </Pick>
            </li>
          );
        })}
      </ul>
      {cards.length > FIRST && at < FIRST && (
        <Button wide aria-expanded={every} onClick={() => setAll(!all)}>{all ? word('fewerOffices') : word('seeAllOffices', { count: cards.length })}</Button>
      )}
    </section>
  );
}

function NotFixed({ group, account, findings, onFinding }: {
  group: MinistryGroup; account: AuditAccount; findings: readonly AuditFinding[]; onFinding: (key: string) => void;
}) {
  const word = useWords(MINISTRY_AUDIT_WORDS);
  const { lang } = useLang();
  const [all, setAll] = useState(false);
  const held = group.not_yet_fixed.find(item => item.account === account.id);
  if (!held) return null;
  const lines = oldProblems(account.id, held.issues, lang, group.year);
  const count = held.count ?? (lines.length || null);
  const shown = all || lines.length <= 12 ? lines : lines.slice(0, 10);
  const owner = group.offices.some(({ id }) => id === account.id) ? whose(officeName(account, lang), lang) : word('thisAccount');
  const again = (line: typeof lines[number]) => {
    if (!line.again) return null;
    const finding = findings.find(({ key }) => line.finding && key.endsWith(`:${line.finding}`))
      ?? findings.find(item => sameIssue(item.heading, line.heading ?? line.title));
    return finding
      ? <Pick href={address(group.slug, account.id, finding.key)} onPick={() => onFinding(finding.key)} className={styles.again}>{word('again')}</Pick>
      : <span className={styles.again}>{word('again')}</span>;
  };
  return (
    <Box title={count === null ? word('notFixedSome', { whose: owner }) : count === 1 ? word('notFixedOne', { whose: owner }) : word('notFixed', { count, whose: owner })} line={word('onDate', { year: yearEnds(group.year) })}
      foot={<SourceLine publisher={word('auditor')} page={held.report.page} detail={group.year} href={reportHref(held.report.url, held.report.page)} />}>
      {lines.length ? <ul className={styles.problems}>
        {shown.map((line, i) => <li key={`${line.title}${i}`}><i aria-hidden='true' /><div><b>{line.title}</b>{again(line)}</div></li>)}
      </ul> : <blockquote lang='en' className={styles.said}>{mendHeading(held.text.replace(/^Unresolved Prior Years?.{0,8}? Matters?\s+/i, ''))}</blockquote>}
      {shown.length < lines.length && <Button wide onClick={() => setAll(true)}>{word('showMore', { count: lines.length - shown.length })}</Button>}
    </Box>
  );
}

function Accounts({ group, accounts, title, line, onPick, chosen, first = firstRows(accounts) }: {
  group: MinistryGroup; accounts: readonly AuditAccount[]; title: string; line: string; onPick: (id: string) => void; chosen: string;
  /** Rows before the button */
  first?: number;
}) {
  const word = useWords(MINISTRY_AUDIT_WORDS);
  const { lang } = useLang();
  const [all, setAll] = useState(false);
  if (!accounts.length) return null;
  const shown = all ? accounts : accounts.slice(0, first);
  return (
    <Box title={title} line={line}>
      <ul className={styles.accounts}>
        {shown.map(account => {
          // What it says is about one year's audit. Its name is the same every year.
          const fact = group.year === FACTS_YEAR ? PROJECT_FACTS[account.id] : undefined;
          const most = account.largest_finding;
          const page = fact?.page ?? most?.report.page ?? account.chapter_page;
          const total = account.counts?.total;
          const name = accountLabel(account, lang);
          const office = namedOffice(group, account);
          const officeIs = office && officeName(office, lang, true);
          // Not twice, as in "Revenue commission’s staff car loans".
          const officeSays = office && officeIs && !namesOffice(name, office.name) && !name.toLowerCase().includes(officeIs.replace(/\s*\(.*\)$/, '').toLowerCase()) && officeIs;
          return (
            <li key={account.id}>
              <div className={styles.accountTop}>
                <div className={styles.accountWho}>
                  <Pick href={address(group.slug, account.id)} onPick={() => onPick(account.id)} current={account.id === chosen} className={styles.accountName}>{name}</Pick>
                  {officeSays && <span className={styles.accountOffice}>{officeSays}</span>}
                </div>
                {account.verdict && <VerdictTag verdict={account.verdict} />}
              </div>
              <div className={styles.accountSays}>
                <span>{fact?.says ?? (most ? `${most.plain?.title ?? mendHeading(most.heading)}.` : total === 0 ? word('foundNothing', { year: account.report.title.slice(-7) }) : total ? word(total === 1 ? 'oneFinding' : 'findings', { count: total }) : null)}</span>
                <SourceLine publisher={word('auditor')} page={page} href={reportHref(account.report.url, page)} />
              </div>
            </li>
          );
        })}
      </ul>
      {shown.length < accounts.length && <Button wide onClick={() => setAll(true)}>{word('showMore', { count: accounts.length - shown.length })}</Button>}
    </Box>
  );
}

function Download({ slug, year }: { slug: string; year: string }) {
  const word = useWords(MINISTRY_AUDIT_WORDS);
  const client = useQueryClient();
  const [state, setState] = useState<'idle' | 'busy' | 'failed' | number>('idle');
  const save = async () => {
    setState('busy');
    try {
      const { findings, total } = await client.fetchQuery(auditRecordQueries.everyFinding({ scope: 'national', group: slug, year }));
      if (total === null) throw new Error('No findings are held for this year.');
      saveFindings(`${slug}-${year.replace('/', '-')}`, findings);
      setState(total);
    } catch {
      setState('failed');
    }
  };
  return <>
    <Button onClick={save} disabled={state === 'busy'}>{word('download')}</Button>
    <p role='status' className={state === 'idle' ? 'sr-only' : styles.status}>
      {state === 'busy' ? word('downloading') : state === 'failed' ? word('notDownloaded') : typeof state === 'number' ? word('downloaded', { count: state }) : ''}
    </p>
  </>;
}

/** A debt that grew, drawn only while the report we serve still says each amount. */
function Growing({ finding }: { finding: Pick<AuditFinding, 'key' | 'text'> }) {
  const { lang } = useLang();
  const debt = GROWING_DEBTS[finding.key];
  const own = lang === 'sw' ? 'sw' : 'en';
  const text = finding.text.replace(/\s+/g, ' ');
  if (!debt?.steps.every(({ quote }) => text.includes(quote))) return null;
  return <GrowingBars label={debt.about[own]} steps={debt.steps.map(({ label, kes }) => ({ label: label[own], kes }))} />;
}

/** How many projects went wrong, so the ones behind the button aren't missed. Says nothing when a verdict isn't known. */
function useProjectsLine(projects: readonly AuditAccount[]) {
  const word = useWords(MINISTRY_AUDIT_WORDS);
  const count = projects.length;
  const bad = projects.filter(({ verdict }) => verdict && verdict !== 'clean').length;
  const known = projects.every(({ verdict }) => verdict);
  const verdicts = bad ? (count === 1 ? word('projectNotClean') : word('projectsNotClean', { bad, count }))
    : known ? (count === 1 ? word('projectClean') : word('projectsClean', { count })) : '';
  return [verdicts, word('projectsLine')].filter(Boolean).join(' ');
}

function Findings({ group, account, finding, onFinding }: {
  group: MinistryGroup; account: AuditAccount; finding: string | null; onFinding: (key: string | null) => void;
}) {
  const word = useWords(MINISTRY_AUDIT_WORDS);
  const absent = useAbsentWords();
  const { lang } = useLang();
  const { year } = group;
  const read = useEveryFinding({ scope: 'national', group: group.slug, office: account.id, year });
  // The same list each time, or the open finding would be lost.
  const shown = useMemo(() => read.data?.findings.map(biggestPieceFirst) ?? [], [read.data]);
  const title = word('found', { office: PROJECT_FACTS[account.id]?.name ?? officeWithin(account, lang) });
  if (!read.data) {
    return read.isError
      ? <DidNotLoad title={title} onRetry={() => read.refetch()} retrying={read.isFetching} />
      : <Loading title={title} label={word('loading', { what: officeName(account, lang) })} height={420} width={1200} />;
  }
  const empty = read.data.total === null ? absent(read.data.absent_reason, year) : word('foundNothing', { year });
  return (
    <FindingsList key={account.id} group='none' title={title} meta={`${account.name}, ${year}`} findings={shown} briefOnPhone open={finding ?? undefined} onOpen={onFinding}
      noReport={({ report }) => report.url_absent_reason} empty={empty}
      picture={item => GROWING_DEBTS[item.key] && <Growing finding={item} />} />
  );
}

export default function MinistryGroupPage({ slug }: { slug: string }) {
  const word = useWords(MINISTRY_AUDIT_WORDS);
  const absent = useAbsentWords();
  const { lang } = useLang();
  const router = useRouter();
  const asked = useSearchParams();
  const known = ministryGroup(slug)!;
  const own = lang === 'sw' ? 'sw' : 'en';
  const name = known.name[own];
  const read = useMinistryGroup(slug);
  const group = read.data;
  const account = group && chosenAccount(group, asked.get('office'));
  const findings = useEveryFinding({ scope: 'national', group: slug, office: account?.id ?? '', year: group?.year ?? '' }, !!account).data?.findings ?? [];
  const list = useRef<HTMLDivElement>(null);
  const [toList, setToList] = useState(0);

  useEffect(() => {
    if (!toList) return;
    const smooth = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    list.current?.scrollIntoView?.({ block: 'start', behavior: smooth ? 'smooth' : 'auto' });
    list.current?.querySelector('h2')?.focus({ preventScroll: true });
  }, [toList]);

  const go = (office: string, finding?: string, scroll = false) => {
    window.history.pushState(null, '', address(slug, office, finding));
    if (scroll) setToList(times => times + 1);
  };

  const header = (
    <PageHeader title={word('groupTitle', { group: name })} line={group ? word('groupLine', { about: known.about[own], year: group.year }) : known.about[own]}
      crumbs={[{ label: word('audits'), href: '/audits' }, { label: word('everyMinistry'), href: '/audits/ministries' }, { label: name, href: `/audits/ministries/${slug}` }]}
      actions={<div className={styles.actions}>
        <Picker label={word('chooseGroup')} value={slug} onChange={next => router.push(next === 'all' ? '/audits/ministries' : `/audits/ministries/${next}`)}
          options={[{ value: 'all', label: word('allMinistries') }, ...MINISTRY_GROUPS.map(item => ({ value: item.slug, label: item.name[own] }))]} />
        {group?.counts && <Download slug={slug} year={group.year} />}
      </div>} />
  );

  const projects = worstFirst(group?.projects ?? []);
  const projectsLine = useProjectsLine(projects);

  if (!group || !account) {
    return <Page header={header}>{read.isError
      ? <DidNotLoad title={word('groupTitle', { group: name })} onRetry={() => read.refetch()} retrying={read.isFetching} />
      : <Loading title={word('groupTitle', { group: name })} label={word('loading', { what: name })} height={420} width={1200} />}</Page>;
  }

  const fixed = group.not_yet_fixed.some(item => item.account === account.id);
  return (
    <Page header={header}>
      <OfficeCards key={slug} group={group} chosen={account} onPick={id => go(id)} />
      {group.absent_reason && <p role='status' className={styles.reading}>{absent(group.absent_reason, group.year)}</p>}
      <div ref={list} className={styles.anchor}>
        <Findings group={group} account={account} finding={asked.get('finding')}
          onFinding={key => window.history.replaceState(null, '', address(slug, account.id, key ?? undefined))} />
      </div>
      {(fixed || projects.length > 0) && <div className={styles.pair} data-one={fixed && projects.length ? undefined : ''}>
        <NotFixed key={account.id} group={group} account={account} findings={findings} onFinding={key => go(account.id, key, true)} />
        <Accounts key={`${slug}-projects`} group={group} accounts={projects} first={FIRST} title={word('projects')} line={projectsLine} chosen={account.id} onPick={id => go(id, undefined, true)} />
      </div>}
      <Accounts key={`${slug}-others`} group={group} accounts={worstFirst(group.others)} title={word('others', { whose: whose(name, lang) })} line={word('othersLine')} chosen={account.id} onPick={id => go(id, undefined, true)} />
      <div className={styles.last}><p>{word('notProof')}</p><TextLink href='/budget'>{word('budget', { whose: whose(name, lang) })}</TextLink></div>
    </Page>
  );
}
