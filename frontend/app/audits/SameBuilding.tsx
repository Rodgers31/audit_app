'use client';

import { Box, Picker, SourceLine, kesAmount } from '@/components/kit';
import { UNPAID_BILLS_EVERY_YEAR } from '@/data/pages/audits';
import { BUILDINGS } from '@/data/pages/buildings';
import { useLang } from '@/lib/i18n/LangProvider';
import { AUDITS_PAGE_WORDS } from '@/lib/i18n/messages/audits';
import BuildingDrawing from './BuildingDrawing';
import { whereIsIt, type Reports } from './reports';
import { useSay, useWords } from './words';
import styles from './audits.module.css';

export default function SameBuilding({ chosen, onChoose, reports }: { chosen: number; onChoose: (index: number) => void; reports: Reports }) {
  const word = useWords(AUDITS_PAGE_WORDS);
  const say = useSay();
  const { lang } = useLang();
  const building = BUILDINGS[chosen];
  // Said once under the list. The page numbers stay, for a reader who has a copy.
  const gone = building.audits.filter(({ key }) => { const { report } = whereIsIt(key, reports); return report && !report.url; }).map(({ year }) => year);
  const list = (years: string[]) => new Intl.ListFormat(lang === 'sw' ? 'sw-KE' : 'en-GB', { type: 'conjunction' }).format(years);
  const countyReports = reports?.filter(({ scope }) => scope === 'county').length;

  return (
    <Box flush title={word('againTitle')} line={word('againLine')}
      foot={<div className={styles.foot}><span>{word('billsAgain', { count: UNPAID_BILLS_EVERY_YEAR })}</span>{!!countyReports && <SourceLine publisher={word('auditor')} detail={word('reports', { count: countyReports })} />}</div>}>
      <div role='group' aria-label={word('pickBuilding')} className={styles.buildings}>
        {BUILDINGS.map(({ name, place, picture }, i) => (
          <button key={picture} type='button' aria-pressed={i === chosen} onClick={() => onChoose(i)}><b>{say(name)}</b><span>{place}</span></button>
        ))}
      </div>
      <div className={styles.building}>
        <div className={styles.buildingPicker}>
          <Picker wide label={word('pickBuilding')} value={String(chosen)} onChange={value => onChoose(Number(value))}
            options={BUILDINGS.map(({ name, place }, i) => ({ value: String(i), label: `${say(name)}, ${place}` }))} />
        </div>
        <h3>{say(building.title)}</h3>
        <div className={styles.buildingNow}>
          <BuildingDrawing picture={building.picture} due={word('due')} say={say} />
          <p><b>{say(building.big)}</b>{say(building.bigLine)}</p>
          <dl>{building.facts.map(({ label, kes, wrong }) => <div key={label}><dt>{say(label)}</dt><dd data-wrong={wrong ? '' : undefined}>{kesAmount(kes)}</dd></div>)}</dl>
        </div>
        <div>
          <ol className={styles.audits}>
            {building.audits.map(({ year, says, key }, i) => {
              const { page, href } = whereIsIt(key, reports);
              return (
                <li key={year}>
                  <div><span><b>{word('audit', { year })}</b><em>{word(building.picture === 'empty' && i === building.audits.length - 1 ? 'notOpen' : 'notFinished')}</em></span>
                    <SourceLine publisher={word('auditor')} page={page} href={href} /></div>
                  <p>{say(says)}</p>
                </li>
              );
            })}
          </ol>
          {gone.length > 0 && <p className={styles.small}>{word('goneReports', { years: list(gone) })}</p>}
        </div>
      </div>
    </Box>
  );
}
