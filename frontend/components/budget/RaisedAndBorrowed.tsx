'use client';

import { Box, Key, TONES, type Tone } from '@/components/kit';
import type { FiscalYears } from '@/lib/api/fiscalYears';
import { roundAmount } from '@/lib/fiscal/say';
import { BUDGET_PAGE } from '@/lib/i18n/messages/budgetPage';
import { usePageWords } from '@/lib/i18n/pageWords';
import { SourcePages } from './SourcePages';
import styles from './money.module.css';

const EACH = 100e9;
/** How tall one note is, in pixels. Every pile uses it, so the piles can be compared. */
const TALL = 4.8;

function Pile({ kes, tone }: { kes: number; tone: Tone }) {
  const count = kes / EACH;
  const height = Math.ceil(count) * TALL;
  return (
    <div className={styles.pile}>
      <span><span className={styles.onWide}>{(kes / 1e12).toFixed(2)}T</span><span className={styles.onPhone}>{(kes / 1e12).toFixed(1)}</span></span>
      <svg height={height} viewBox={`0 0 47 ${height}`} preserveAspectRatio='none' aria-hidden='true' focusable='false'>
        {Array.from({ length: Math.ceil(count) }, (_, i) => (
          <rect key={i} x={(Math.sin(i * 1.9) * 0.9).toFixed(1)} y={(height - (i + 1) * TALL + 0.7).toFixed(1)} width={Math.max(3, 47 * Math.min(1, count - i)).toFixed(1)} height={TALL - 1.4} rx='.8' style={{ fill: TONES[tone].fill }} />
        ))}
      </svg>
    </div>
  );
}

/** What was raised and borrowed each year, on one scale, with the chosen year framed. */
export function RaisedAndBorrowed({ years, chosen }: { years: FiscalYears; chosen: string }) {
  const word = usePageWords(BUDGET_PAGE);
  const rows = years.raised_and_borrowed;
  if (!rows.length) return null;
  const [first, last] = [rows[0], rows[rows.length - 1]];
  const more = rows.length > 1 && last.raised_kes > first.raised_kes && last.borrowed_kes > first.borrowed_kes;
  const about = rows.flatMap(row => row.status === 'early' ? [word('isEarly', { year: row.year })] : row.status === 'planned' ? [word('isPlan', { year: row.year })] : []);
  return (
    <Box id='budget-history' title={more ? word('raisedMore', { year: first.year }) : word('raisedAndBorrowed')} line={word('oneNote', { each: EACH / 1e9 })}
      foot={<div className={styles.foot}><p>{[...about, word('raisedLeavesOut')].join(' ')}</p><SourcePages sources={rows.flatMap(row => row.sources)} /></div>}>
      <Key items={[{ label: word('raised'), tone: 'green' }, { label: word('borrowed'), tone: 'red' }]} />
      <div className={styles.piles}>
        {rows.map(row => (
          <div key={row.year} role='img' className={styles.pileYear} data-chosen={row.year === chosen ? '' : undefined}
            aria-label={word('yearRow', { year: row.year, raised: `KES ${roundAmount(row.raised_kes)}`, borrowed: `KES ${roundAmount(row.borrowed_kes)}` })}>
            <div className={styles.pilePair}><Pile kes={row.raised_kes} tone='green' /><Pile kes={row.borrowed_kes} tone='red' /></div>
            <span className={styles.pileName}><span className={styles.onWide}>{row.year}</span><span className={styles.onPhone}>{row.year.slice(2)}</span></span>
          </div>
        ))}
      </div>
    </Box>
  );
}
