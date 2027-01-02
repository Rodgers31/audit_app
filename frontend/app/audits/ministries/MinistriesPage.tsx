'use client';

import Link from 'next/link';
import { useDeferredValue, useMemo, useState } from 'react';
import {
  Box, Button, DidNotLoad, Loading, Page, PageHeader, Picker, SearchField, SourceLine, VerdictTag, kesAmount, reportHref,
} from '@/components/kit';
import { NATIONAL_VERDICT_PAGES } from '@/data/pages/audits';
import { FAILED_ACCOUNTS, FAILED_YEAR } from '@/data/pages/failedAccounts';
import { mendHeading } from '@/data/pages/issues';
import { MINISTRY_GROUPS, OFFICE_NAMES, officeName } from '@/data/pages/ministries';
import { PROJECT_FACTS } from '@/data/pages/ministryFacts';
import type { AuditFinding, AuditVerdict, MinistryGroups, NationalVerdicts } from '@/lib/api/auditRecords';
import { useLang } from '@/lib/i18n/LangProvider';
import { MINISTRY_AUDIT_WORDS } from '@/lib/i18n/messages/audits';
import { useMinistryGroups, useNationalVerdicts } from '@/lib/react-query/useAuditRecords';
import { saveTable } from '../saveCsv';
import { useAddress } from '../useAddress';
import { useWords } from '../words';
import { WORST } from './[group]/accounts';
import styles from './ministries.module.css';

const FIRST = { wide: 15, phone: 8 };
const STEP = 20;
const NUMBERS = {
  en: ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'],
  sw: ['Hakuna', 'Moja', 'Mbili', 'Tatu', 'Nne', 'Tano', 'Sita', 'Saba', 'Nane', 'Tisa', 'Kumi'],
};
type Order = 'amount' | 'verdict' | 'name';

/** One line of the list: an office with its biggest item, or a project found by name. */
interface Row {
  id: string; name: string; full: string; group: string | null; verdict: AuditVerdict | null;
  item: AuditFinding | null; page: number | null; url: string | null; office: boolean; none: boolean;
}

const fold = (text: string) => text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function officeRows(answer: MinistryGroups, name: (office: { id: string; name: string }) => string): Row[] {
  return answer.groups.flatMap(group => group.offices.map(office => ({
    id: office.id, name: name(office), full: office.name, group: group.slug, verdict: office.verdict, item: office.largest_finding,
    page: office.largest_finding?.report.page ?? office.chapter_page, url: office.largest_finding?.report.url ?? office.report.url, office: true, none: office.counts?.total === 0,
  })));
}

const accountRows = (answer: NationalVerdicts, name: (account: { id: string; name: string }) => string): Row[] =>
  answer.accounts.map((account, i) => ({
    id: account.id ?? `${answer.year}-${i}`, name: account.id ? PROJECT_FACTS[account.id]?.name ?? name({ id: account.id, name: account.name }) : name({ id: '', name: account.name }),
    full: account.name, group: account.group, verdict: account.verdict, item: null, page: account.chapter_page ?? account.report.page, url: account.report.url,
    office: account.kind === 'office', none: false,
  }));

export default function MinistriesPage() {
  const word = useWords(MINISTRY_AUDIT_WORDS);
  const { lang } = useLang();
  const own = lang === 'sw' ? 'sw' : 'en';
  const { asked, choose } = useAddress();
  const read = useMinistryGroups();
  const newest = read.data;
  const year = newest?.years_held.find(held => held === asked.get('year')) ?? newest?.year;
  const old = !!newest && year !== newest.year;
  // Every account by name: for a search, an older year and the file. The page doesn't wait for it.
  const accounts = useNationalVerdicts(old && year ? { year } : {});

  const words = asked.get('q') ?? '';
  const wanted = useDeferredValue(fold(words).split(/\s+/).filter(Boolean));
  const chosen = asked.get('group');
  const place = MINISTRY_GROUPS.find(({ slug }) => slug === chosen)?.slug ?? 'all';
  const order: Order = (['verdict', 'name'] as const).find(known => known === asked.get('order')) ?? 'amount';
  const [more, setMore] = useState(0);
  const narrow = (next: Record<string, string | null>) => { choose(next); setMore(0); };

  const rows = useMemo(() => {
    if (!newest) return [];
    const listed = (account: { id: string; name: string }) => officeName(account, lang, true);
    const offices = old ? [] : officeRows(newest, listed);
    const others = accounts.data ? accountRows(accounts.data, listed) : [];
    const all = old ? others.filter(({ verdict }) => wanted.length || verdict !== 'clean') : wanted.length ? [...offices, ...others.filter(({ office }) => !office)] : offices;
    return all
      .filter(row => place === 'all' || row.group === place)
      .filter(row => wanted.every(part => fold(`${row.name} ${row.full} ${OFFICE_NAMES[row.id]?.name ?? ''} ${row.item?.plain?.title ?? ''} ${MINISTRY_GROUPS.find(({ slug }) => slug === row.group)?.name[own] ?? ''}`).includes(part)))
      .map((row, i) => ({ row, i }))
      .sort((a, b) => (order === 'name' ? a.row.name.localeCompare(b.row.name) : 0)
        || (order === 'verdict' || old ? (a.row.verdict ? WORST[a.row.verdict] : 4) - (b.row.verdict ? WORST[b.row.verdict] : 4) : 0)
        || (b.row.item?.amount?.kes ?? -1) - (a.row.item?.amount?.kes ?? -1) || a.i - b.i)
      .map(({ row }) => row);
  }, [newest, old, accounts.data, wanted, place, order, lang, own]);

  const title = word('ministriesTitle');
  if (!newest || !year) {
    return (
      <Page header={<PageHeader title={title} crumbs={[{ label: word('audits'), href: '/audits' }]} />}>
        {read.isError ? <DidNotLoad title={title} onRetry={() => read.refetch()} retrying={read.isFetching} />
          : <Loading title={title} label={word('loading', { what: word('everyMinistry') })} height={420} width={1200} />}
      </Page>
    );
  }

  const verdicts = old ? accounts.data?.years.find(item => item.year === year)?.counts : newest.verdicts;
  const count = (n: number) => NUMBERS[own][n] ?? String(n);
  const report = newest.groups[0]?.offices[0]?.report;
  const failed = !old && year === FAILED_YEAR ? FAILED_ACCOUNTS.map(account => ({ ...account, href: reportHref(report?.url, account.page) }))
    : accountRows(accounts.data ?? { accounts: [], year } as unknown as NationalVerdicts, account => officeName(account, lang, true)).filter(({ verdict }) => verdict === 'wrong' || verdict === 'unjudged')
      .map(row => ({ id: row.id, verdict: row.verdict!, name: row.name, who: null, says: null, kes: null, label: null, page: row.page, href: reportHref(row.url, row.page) }));
  const pages = year === FAILED_YEAR && !old ? NATIONAL_VERDICT_PAGES : null;
  const wide = FIRST.wide + more, phone = FIRST.phone + more;
  const left = (first: number) => Math.min(STEP, rows.length - first);

  function save() {
    const list = accounts.data;
    if (!list) return;
    const items = new Map(old ? [] : officeRows(newest!, office => office.name).map(row => [row.id, row.item] as const));
    saveTable(`national-accounts-${year!.replace('/', '-')}`, ['Year', 'Account', 'Auditor’s verdict', 'Biggest amount questioned', 'Amount (KES)', 'What the amount is', 'Report', 'PDF page', 'Report address'],
      list.accounts.map(account => {
        const item = account.id ? items.get(account.id) : null;
        const source = item?.report ?? account.report;
        return [year, account.name, account.label, item && (item.plain?.title ?? item.heading), item?.amount?.kes, item && (item.plain?.amount_label ?? item.amount?.label), source.title, source.page, source.url ?? source.url_absent_reason];
      }));
  }

  return (
    <Page header={<PageHeader title={title} crumbs={[{ label: word('audits'), href: '/audits' }]}
      line={verdicts && word('ministriesLine', { bad: verdicts.total - verdicts.clean, total: verdicts.total, year })}
      actions={<div className={styles.actions}>
        <Picker label={word('year')} value={year} options={newest.years_held.map(held => ({ value: held, label: held }))} onChange={next => narrow({ year: next === newest.year ? null : next })} />
        <Button onClick={save} disabled={!accounts.data}>{word('download')}</Button>
      </div>} />}>

      {old && !verdicts ? (accounts.isError
        ? <DidNotLoad title={word('notClean')} onRetry={() => accounts.refetch()} retrying={accounts.isFetching} />
        : <Loading title={word('notClean')} label={word('loading', { what: year })} height={300} width={1200} />) : verdicts && <>
        <Box title={failed.length === 1 ? word('failedOne') : word('failed', { count: own === 'sw' ? count(failed.length).toLowerCase() : count(failed.length) })} meta={year}
          line={[verdicts.wrong && word('failedWrong', { count: count(verdicts.wrong) }), verdicts.unjudged && word('failedUnjudged', { count: count(verdicts.unjudged) })].filter(Boolean).join(' ')}
          foot={<div className={styles.foot}><span>{word('restOfVerdicts', { clean: verdicts.clean, total: verdicts.total, parts: verdicts.parts })}</span>
            <SourceLine publisher={word('auditor')} page={pages && word('verdictPages')} detail={pages ? undefined : year} href={reportHref(old ? accounts.data?.accounts[0]?.report.url : report?.url, pages?.from)} /></div>}>
          <ul className={styles.failed}>
            {failed.map(account => (
              <li key={account.id}>
                <VerdictTag verdict={account.verdict} strong />
                <div className={styles.failedWords}>
                  <h3>{account.name}{account.who && <span>{account.who}</span>}</h3>
                  {account.says && <p>{account.says}</p>}
                </div>
                <div className={styles.failedMoney}>
                  {account.kes !== null && <><b>{kesAmount(account.kes)}</b><span>{account.label}</span></>}
                  <SourceLine publisher={word('auditor')} page={account.page} href={account.href} />
                </div>
              </li>
            ))}
          </ul>
        </Box>

        <Box title={old ? word('notClean') : word('questioned')} line={old ? word('notCleanLine', { year }) : word('questionedLine')}
          foot={<div className={styles.foot}><span>{word('notLost')}{old && accounts.data?.accounts[0]?.report.url_absent_reason && ` ${accounts.data.accounts[0].report.url_absent_reason}`}</span><SourceLine publisher={word('auditor')} detail={year} href={reportHref(old ? accounts.data?.accounts[0]?.report.url : report?.url)} /></div>}>
          <div className={styles.controls}>
            <SearchField label={word('find')} value={words} onChange={next => narrow({ q: next })} />
            {!old && <Picker label={word('chooseGroup')} value={place} onChange={next => narrow({ group: next === 'all' ? null : next })}
              options={[{ value: 'all', label: word('allMinistries') }, ...MINISTRY_GROUPS.map(group => ({ value: group.slug, label: group.name[own] }))]} />}
            {!old && <Picker label={word('order')} value={order} onChange={next => narrow({ order: next === 'amount' ? null : next })}
              options={[{ value: 'amount', label: word('biggestFirst') }, { value: 'verdict', label: word('worstFirst') }, { value: 'name', label: word('nameFirst') }]} />}
          </div>
          <p role='status' className={rows.length ? 'sr-only' : styles.none}>{wanted.length ? (rows.length ? String(rows.length) : word('noneFound')) : ''}</p>
          <ul className={styles.rows}>
            {rows.slice(0, wide).map((row, i) => {
              const amount = kesAmount(row.item?.amount?.kes);
              const label = row.group && !old ? <Link href={`/audits/ministries/${row.group}?office=${encodeURIComponent(row.id)}`}>{row.name}</Link> : row.name;
              return (
                <li key={row.id} data-late={i >= phone ? '' : undefined}>
                  <div className={styles.name}>{label}</div>
                  <div className={styles.verdict}>{row.verdict && <VerdictTag verdict={row.verdict} />}</div>
                  <p>{row.item ? row.item.plain?.title ?? mendHeading(row.item.heading) : row.none ? word('nothingRaised') : row.office || old ? null : word('projectOf')}</p>
                  <div className={styles.money}>{amount ? <><b>{amount}</b><span>{row.item?.plain?.amount_label ?? row.item?.amount?.label}</span></> : row.office && !old && !row.none && <span>{word('noAmount')}</span>}</div>
                  <SourceLine publisher={word('auditor')} page={row.page} href={reportHref(row.url, row.page)} />
                </li>
              );
            })}
          </ul>
          {rows.length > phone && <div data-late={rows.length > wide ? undefined : ''} className={styles.more}>
            <Button wide onClick={() => setMore(more + STEP)}>
              <span className={styles.onWide}>{word('showMore', { count: Math.max(0, left(wide)) })}</span><span className={styles.onPhone}>{word('showMore', { count: left(phone) })}</span>
            </Button>
          </div>}
        </Box>
      </>}
    </Page>
  );
}
