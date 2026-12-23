'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Box, Button, DashedNote, Page, PageHeader, SourceLine, kesAmount } from '@/components/kit';
import { POPULAR_REPORT } from '@/data/pages/audits';
import { officeName } from '@/data/pages/ministries';
import { NAMED_COUNTIES, PROBABLY_LOST, UNACCOUNTED, UNACCOUNTED_FINDINGS, type Unaccounted, type UnaccountedKind, type UnaccountedPicture } from '@/data/pages/unaccounted';
import { useLang } from '@/lib/i18n/LangProvider';
import { UNACCOUNTED_FACTS_SW, UNACCOUNTED_WORDS } from '@/lib/i18n/messages/unaccountedFunds';
import { useAuditReportList } from '@/lib/react-query/useAuditRecords';
import { county } from '@/app/audits/places';
import { whereIsIt } from '@/app/audits/reports';
import { saveTable } from '@/app/audits/saveCsv';
import ShareButton from '@/app/audits/ShareButton';
import { useAddress } from '@/app/audits/useAddress';
import { useWords } from '@/app/audits/words';
import styles from './unaccounted.module.css';

const KINDS: readonly UnaccountedKind[] = ['farming', 'medicine', 'fuel', 'office', 'cash', 'pay', 'property', 'contracts', 'income'];
const FIRST = { wide: 10, phone: 6 };
const STEP = 20;

const PICTURES: Record<UnaccountedPicture, string> = {
  cash: 'M4 14h24M22 8l6 6-6 6M3.5 24h29a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1-1.5 1.5h-29A1.5 1.5 0 0 1 2 30.5v-5A1.5 1.5 0 0 1 3.5 24z',
  seed: 'M18 33V17M18 21c-8 0-12-4-12-11 8 0 12 4 12 11zM18 17c0-7 4-11 12-11 0 7-4 11-12 11z',
  med: 'M11.5 12h13a2.5 2.5 0 0 1 2.5 2.5v16a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 9 30.5v-16A2.5 2.5 0 0 1 11.5 12zM11 5h14v7H11zM18 17v10M13 22h10',
  fuel: 'M6 33V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v27M3 33h22M9 9h10v7H9zM22 14h4a3 3 0 0 1 3 3v9a2.5 2.5 0 0 0 5 0V13l-5-5',
  desk: 'M8 4h14l7 7v21H8zM22 4v7h7M13 18h11M13 24h11',
  pay: 'M18 5a6 6 0 1 0 0 12a6 6 0 1 0 0-12M6 33c0-8 5-13 12-13s12 5 12 13',
  shop: 'M5 14l3-9h20l3 9M5 14v18h26V14M5 14c0 5 6 5 6.5 0c0 5 6.5 5 6.5 0c0 5 6.5 5 6.5 0c0 5 6.5 5 6.5 0M14 32v-9h8v9',
  cow: 'M9 9C5 9 3 7 3 4M27 9c4 0 6-2 6-5M9 9c-3 0-5 2-6 4 2 2 5 2 7 1v7c0 6 3 11 8 11s8-5 8-11v-7c2 1 5 1 7-1-1-2-3-4-6-4M14 26h8',
  sign: 'M8 4h14l7 7v21H8zM22 4v7h7M13 17h11M13 26c2-4 4-4 4 0c1-3 3-3 3 0h4',
  list: 'M5 5h26v26H5zM10 12h2M16 12h10M10 18h2M16 18h10M10 24h2M16 24h10',
  coins: 'M4 11c0-3 5-5 10-5s10 2 10 5s-5 5-10 5s-10-2-10-5M4 11v7c0 3 5 5 10 5M24 11v4M14 24c0-3 4-5 9-5s9 2 9 5s-4 5-9 5s-9-2-9-5v5c0 3 4 5 9 5s9-2 9-5v-5',
  car: 'M4 26v-7l4-9h20l4 9v7zM4 19h28M8 26v4h5v-4M23 26v4h5v-4M9 22.5h3M24 22.5h3',
  plate: 'M18 7a11 11 0 1 0 0 22a11 11 0 1 0 0-22M18 12.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11M3 6v8M3 14v18M33 6c-3 3-3 9 0 11v15',
};

const Picture = ({ name }: { name: UnaccountedPicture }) => (
  <svg width='40' height='40' viewBox='0 0 36 36' fill='none' stroke='currentColor' strokeWidth='1.7' strokeLinecap='round' strokeLinejoin='round'><path d={PICTURES[name]} /></svg>
);

export default function UnaccountedPage() {
  const word = useWords(UNACCOUNTED_WORDS);
  const { lang } = useLang();
  const say = (english: string) => (lang === 'sw' ? UNACCOUNTED_FACTS_SW[english] ?? english : english);
  const { asked, choose } = useAddress();
  const reports = useAuditReportList().data?.reports;
  const kind = KINDS.find(known => known === asked.get('kind'));
  const [more, setMore] = useState(0);

  const rows = kind ? UNACCOUNTED_FINDINGS.filter(item => item.kind === kind).sort((a, b) => (b.kes ?? -1) - (a.kes ?? -1)) : UNACCOUNTED_FINDINGS;
  const wide = FIRST.wide + more, phone = FIRST.phone + more;
  const left = (first: number) => Math.max(0, Math.min(STEP, rows.length - first));
  const pick = (next: UnaccountedKind | null) => { choose({ kind: next }); setMore(0); };

  function place(item: Unaccounted) {
    if (!item.county) return { name: officeName({ id: item.office!, name: '' }, lang, true), href: `/audits/ministries/${item.group}?office=${item.office}&finding=${encodeURIComponent(item.key)}` };
    const known = county(item.county)!;
    return { name: item.assembly ? word('assembly', { county: known.name }) : known.name, href: known.href };
  }

  function save() {
    saveTable('money-not-accounted-for', ['Year', 'County or office', 'What it was for', 'Amount (KES)', 'What happened', 'Not shown', 'Auditor’s words', 'Report', 'PDF page', 'Report address'],
      UNACCOUNTED_FINDINGS.map(item => {
        const { page, report } = whereIsIt(item.key, reports);
        return [item.year, place(item).name, item.title, item.kes, item.says, item.notShown.join('; '), item.quote, report?.title, page, report?.url ?? report?.url_absent_reason];
      }));
  }

  const most = NAMED_COUNTIES.counties[0].kes;
  const lost = whereIsIt(PROBABLY_LOST.key, reports);
  const someGone = rows.some(({ key }) => { const { report } = whereIsIt(key, reports); return report && !report.url; });

  return (
    <Page header={<PageHeader title={word('title')} line={word('line')} crumbs={[{ label: word('audits'), href: '/audits' }]}
      actions={<div className={styles.actions}><ShareButton title={word('title')} /><Button onClick={save}>{word('download')}</Button></div>} />}>
      <Box title={word('namedTitle')} line={word('namedLine')} side={<div className={styles.why}>
        <p>{word('namedWhy')}</p><p>{word('namedWhere')}</p>
        <SourceLine publisher={word('auditor')} detail={word('popularPage', { page: NAMED_COUNTIES.page })} href={`${POPULAR_REPORT}#page=${NAMED_COUNTIES.page}`} />
      </div>}>
        <ul className={styles.named}>
          {NAMED_COUNTIES.counties.map(({ name, kes }) => {
            const amount = kesAmount(kes)!.replace('855.0', '855');
            return <li key={name}><b>{name}</b><div><i style={{ width: `${((kes / most) * 100).toFixed(1)}%` }}>{kes === most && <strong>{amount}</strong>}</i>{kes !== most && <strong>{amount}</strong>}</div></li>;
          })}
        </ul>
      </Box>

      <section className={styles.lost} aria-labelledby='probably-lost'>
        <strong>{kesAmount(PROBABLY_LOST.kes)}</strong>
        <div><h2 id='probably-lost'>{word('lostTitle')}</h2><p>{word('lostWhy')}</p></div>
        <SourceLine publisher={word('auditor')} page={lost.page} href={lost.href} />
      </section>

      <section className={styles.all} aria-labelledby='what-for'>
        <h2 id='what-for'>{word('forTitle')}</h2>
        <p>{word('count', UNACCOUNTED)}</p>
        <div role='group' aria-label={word('kinds')} className={styles.kinds}>
          <Button kind={kind ? 'other' : 'main'} aria-pressed={!kind} onClick={() => pick(null)}>{word('all')}</Button>
          {KINDS.map(name => <Button key={name} kind={kind === name ? 'main' : 'other'} aria-pressed={kind === name} onClick={() => pick(name)}>{word(`kind_${name}`)}</Button>)}
        </div>
        <p role='status' className='sr-only'>{kind ? word('shown', { count: rows.length }) : ''}</p>
        <ul className={styles.cards}>
          {rows.slice(0, wide).map((item, i) => {
            const { page, href } = whereIsIt(item.key, reports);
            const where = place(item);
            return (
              <li key={item.key} data-late={i >= phone ? '' : undefined}>
                <h3>{say(item.title)}</h3>
                <DashedNote align='start' icon={<Picture name={item.picture} />} amount={kesAmount(item.kes) ?? word('noAmount')} note={`${where.name}, ${item.year}`} />
                <p>{item.says}</p>
                {item.notShown.length > 0 && <div className={styles.papers}><h4>{word('notShown')}</h4><ul>{item.notShown.map(paper => <li key={paper}>{say(paper)}</li>)}</ul></div>}
                <div className={styles.words}>
                  <blockquote lang='en'>“{item.quote}”</blockquote>
                  <div><SourceLine publisher={word('auditor')} page={page} href={href} /><Link href={where.href}>{where.name}</Link></div>
                </div>
              </li>
            );
          })}
        </ul>
        {rows.length > phone && <div className={styles.more} data-late={rows.length > wide ? undefined : ''}>
          <Button wide onClick={() => setMore(more + STEP)}><span className={styles.onWide}>{word('showMore', { count: left(wide) })}</span><span className={styles.onPhone}>{word('showMore', { count: left(phone) })}</span></Button>
        </div>}
        <p className={styles.rule}>{word('rule')}{someGone && ` ${word('gone')}`}</p>
      </section>
    </Page>
  );
}
