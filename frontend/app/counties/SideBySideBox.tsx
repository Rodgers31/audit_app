'use client';

import type { ReactNode } from 'react';
import { useYears } from '@/components/YearsProvider';
import { ButtonLink, Loading, Picker, Sources, type SourceProps } from '@/components/kit';
import { BillsPile, LevelLines, PersonBudget, QuoteWords, SpentStrip, usePeople, VerdictWords } from '@/components/county/CountyFacts';
import SideBySide from '@/components/county/SideBySide';
import { compareHref, countyHref, largest, longDate, type CountyFigures } from '@/lib/counties/figures';
import { useSay } from '@/lib/counties/words';
import { useLang } from '@/lib/i18n/LangProvider';
import { COUNTIES_WORDS } from '@/lib/i18n/messages/countyExplorer';
import { FIRST_AUDIT_YEAR } from '@/lib/years';
import { useQuote } from './CountyCard';
import styles from './Counties.module.css';

function Words({ county }: { county: CountyFigures }) {
  const { county_audit: auditYear } = useYears();
  const { finding, waiting } = useQuote(county);
  return waiting ? <Loading height={90} line={false} /> : <QuoteWords finding={finding} year={auditYear} />;
}

/** Two counties, one beside the other. The one chosen on the map is on the left. */
export default function SideBySideBox({ pair, onPair, byId, rows, mark, billsDate, spendingYear, ready, sources }: {
  pair: readonly [string, string]; onPair: (pair: readonly [string, string]) => void; byId: ReadonlyMap<string, CountyFigures>; rows: readonly CountyFigures[];
  mark: boolean; billsDate?: string | null; spendingYear: string; ready: boolean; sources: readonly SourceProps[];
}) {
  const say = useSay(COUNTIES_WORDS);
  const { lang } = useLang();
  const { county_audit: auditYear } = useYears();
  const people = usePeople();
  const counties = pair.map(id => byId.get(id)!);
  const [first, second] = counties;
  const options = [...rows].sort((a, b) => a.name.localeCompare(b.name)).map(row => ({ value: row.id, label: row.name }));
  const pick = (at: 0 | 1, id: string) => onPair(id === pair[1 - at] ? [pair[1], pair[0]] : at ? [pair[0], id] : [id, pair[1]]);

  const mostFindings = largest(counties.flatMap(row => [row.findings?.serious, row.findings?.warning, row.findings?.note]));
  const mostBills = largest(counties.map(row => row.money?.unpaid_bills.total_kes)) / 1e9;
  const both = (cell: (row: CountyFigures) => ReactNode) => counties.map(cell);

  return (
    <section className={styles.beside} aria-labelledby='counties-beside'>
      <div className={styles.besideHead}>
        <div><h2 id='counties-beside'>{say('sideBySide', { first: first.name, second: second.name })}</h2><p className={styles.muted}>{say('sideLine')}</p></div>
        <div className={styles.besidePick}>
          <Picker label={say('firstCounty')} options={options} value={first.id} onChange={id => pick(0, id)} />
          <span className={styles.muted}>{say('and')}</span>
          <Picker label={say('secondCounty')} options={options} value={second.id} onChange={id => pick(1, id)} />
        </div>
      </div>
      {!ready ? <Loading label={say('loading')} height={600} width={1200} /> : <>
        <SideBySide counties={counties.map(row => ({ id: row.id, name: row.name, under: people(row.money?.people.people) }))}
          bands={[
            { id: 'verdict', title: say('bandVerdict'), line: say('bandVerdictLine', { year: auditYear }), cells: both(row => <VerdictWords county={row} />) },
            { id: 'found', title: say('bandFound'), line: say('bandFoundLine', { first: FIRST_AUDIT_YEAR }),
              cells: both(row => <LevelLines county={row} most={mostFindings} href={level => countyHref(row.id, `?tab=auditor&year=all&level=${level}&with=${pair.find(id => id !== row.id)}`)} />) },
            { id: 'words', title: say('bandWords'), line: say('bandWordsLine', { year: auditYear }), cells: both(row => <Words key={row.id} county={row} />) },
            { id: 'spent', title: say('spent'), line: say('bandSpentLine', { year: spendingYear }), cells: both(row => <SpentStrip county={row} mark={mark} />) },
            { id: 'bills', title: say('bills'), line: say('bandBillsLine', { date: longDate(billsDate, lang) }), cells: both(row => <BillsPile county={row} most={mostBills} />) },
            { id: 'person', title: say('person'), line: say('bandPersonLine'), cells: both(row => <PersonBudget county={row} />) },
          ]}
          foot={both(row => (
            <ButtonLink wide href={countyHref(row.id, `?tab=auditor&with=${pair.find(id => id !== row.id)}`)}>
              <span className={styles.onWide}>{say('seeFindingsIn', { count: row.newest?.total ?? '', county: row.name })}</span>
              <span className={styles.onPhone}>{say('seeAllShort', { count: row.newest?.total ?? '' })}</span>
            </ButtonLink>
          ))} />
        <div className={styles.besideFoot}>
          <ButtonLink href={compareHref(pair)}>{say('fullComparison')}</ButtonLink>
          <Sources items={sources} />
        </div>
      </>}
    </section>
  );
}
