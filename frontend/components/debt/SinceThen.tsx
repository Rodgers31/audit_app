'use client';

import { SourceEditions } from '@/components/budget/SourcePages';
import money from '@/components/budget/money.module.css';
import { Box, Key, TONES } from '@/components/kit';
import type { DebtHistory } from '@/lib/api/debtRecords';
import { roundAmount, timesInWords } from '@/lib/fiscal/say';
import { useLang } from '@/lib/i18n/LangProvider';
import { DEBT_PAGE } from '@/lib/i18n/messages/debtPage';
import { usePageWords } from '@/lib/i18n/pageWords';
import styles from './debt.module.css';

const TALL = 160;

/** The debt at the end of each June. The last year is in full color. */
export function SinceThen({ history }: { history: DebtHistory }) {
  const { lang } = useLang();
  const word = usePageWords(DEBT_PAGE);
  const { points } = history;
  if (points.length < 3) return null;
  const most = Math.max(...points.map(point => point.total_kes));
  const last = points.length - 1;
  const named = new Set([0, Math.round(last / 2), last]);
  const height = (kes: number) => Math.max(1, (kes / most) * TALL);
  return (
    <Box id='debt-stock' title={history.times_first >= 1.5 ? word('history', { times: timesInWords(history.times_first, lang), year: points[0].year }) : word('historyPlain', { year: points[0].year })}
      foot={<div className={money.foot}><p>{word('endOfJune')}</p><SourceEditions sources={points.map(point => point.source)} /></div>}>
      <Key items={[{ label: word('atHome'), tone: 'teal' }, { label: word('abroad'), tone: 'gold' }]} />
      <div className={styles.years}>
        {points.map((point, i) => (
          <div key={point.year} role='img' data-now={i === last ? '' : undefined}
            aria-label={word('historyRow', { year: point.year, total: `KES ${roundAmount(point.total_kes)}`, home: `KES ${roundAmount(point.domestic_kes)}`, abroad: `KES ${roundAmount(point.external_kes)}` })}>
            {named.has(i) && <b>{(point.total_kes / 1e12).toFixed(1)}T</b>}
            <i style={{ height: height(point.external_kes), '--part': TONES.gold.fill } as React.CSSProperties} />
            <i style={{ height: height(point.domestic_kes), '--part': TONES.teal.fill } as React.CSSProperties} />
            <span data-skip={(last - i) % 3 ? '' : undefined}><span className={money.onWide}>{point.year}</span><span className={money.onPhone}>’{String(point.year).slice(2)}</span></span>
          </div>
        ))}
      </div>
    </Box>
  );
}
