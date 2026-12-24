'use client';

import { SourcePages } from '@/components/budget/SourcePages';
import money from '@/components/budget/money.module.css';
import { Box } from '@/components/kit';
import type { DebtOverview } from '@/lib/api/debtRecords';
import { amountInWords, fullDate, monthYear } from '@/lib/fiscal/say';
import { useLang } from '@/lib/i18n/LangProvider';
import { DEBT_PAGE, type DebtWord } from '@/lib/i18n/messages/debtPage';
import { usePageWords } from '@/lib/i18n/pageWords';
import styles from './debt.module.css';

const LEVELS = ['low', 'moderate', 'high', 'in_debt_distress'] as const;
const LEVEL_COLOR = { low: 'var(--kit-green)', moderate: 'var(--kit-amber)', high: 'var(--kit-red)', in_debt_distress: 'var(--kit-red)' };

/** The debt against the legal limit, and whether Kenya can keep paying. */
export function Limit({ debt }: { debt: DebtOverview }) {
  const { lang } = useLang();
  const word = usePageWords(DEBT_PAGE);
  const { total, limit, risk } = debt;
  const kenya = Math.round(limit.kenya_pct);
  // Room to the right of the longest bar. It grows if Kenya or the limit ever passes it.
  const end = Math.max(80, limit.kenya_pct * 1.1, limit.limit_pct * 1.1);
  const at = (pct: number) => `${((pct / end) * 100).toFixed(2)}%`;
  const over = limit.above_limit;
  const says = word('limitSays', { limit: limit.limit_pct, margin: limit.limit_with_margin_pct, kenya });
  const worry = risk.level === 'high' || risk.level === 'in_debt_distress';
  return (
    <Box id='debt-limit' title={word(over ? 'above' : 'within', { total: amountInWords(total.amount_kes, lang)! })}
      meta={total.status === 'early' ? word('early', { date: fullDate(total.as_of, lang) }) : fullDate(total.as_of, lang)}
      side={<div className={styles.risk}>
        <h3 className={money.strong}>{word('canPay')}</h3>
        <span className={`${styles.figure} ${worry ? styles.red : ''}`}>{word(`risk_${risk.level}` as DebtWord)}</span>
        <ol className={styles.steps}>
          {LEVELS.map(level => <li key={level} aria-current={level === risk.level ? 'true' : undefined} style={{ '--step': LEVEL_COLOR[level] } as React.CSSProperties}>{word(`step_${level}` as DebtWord)}</li>)}
        </ol>
        <p>{word(`says_${risk.level}` as DebtWord)}</p>
        <SourcePages sources={[risk.source]} detail={monthYear(risk.assessed_on, lang)} />
      </div>}>
      <div className={styles.limit} role='img' aria-label={says}>
        <span style={{ right: `calc(100% - ${at(limit.limit_pct)} + 12px)` }}><b>{limit.limit_pct}%</b> {word('legalLimit')}</span>
        <span style={{ left: `calc(${at(Math.max(limit.limit_pct, over ? 0 : limit.kenya_pct))} + ${over ? 14 : 8}px)` }}><b className={over ? styles.red : undefined}>{kenya}%</b> {word('kenya')}</span>
        <div className={styles.limitTrack}>
          <i style={{ width: at(Math.min(limit.kenya_pct, limit.limit_pct)) }} />
          {over && <i style={{ left: at(limit.limit_pct), width: at(limit.kenya_pct - limit.limit_pct) }} />}
          <s style={{ left: at(limit.limit_pct) }} />
        </div>
      </div>
      <p>{says} {word('limitBasis')}</p>
      <SourcePages sources={[limit.sources.kenya, limit.sources.limit, limit.sources.margin]} />
    </Box>
  );
}
