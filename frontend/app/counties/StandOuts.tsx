'use client';

import type { ReactNode } from 'react';
import { useYears } from '@/components/YearsProvider';
import { PaperPile, TornStrip, VerdictFile } from '@/components/kit';
import { amount, hasFigure, inOrder, share, spentTone, type CountyFigures, type Question } from '@/lib/counties/figures';
import { useSay } from '@/lib/counties/words';
import { COUNTIES_WORDS } from '@/lib/i18n/messages/countyExplorer';
import styles from './Counties.module.css';

/** The first and last of the lists above. Tapping one opens it on the map with its question. */
export default function StandOuts({ rows, mark, onPick }: { rows: readonly CountyFigures[]; mark: boolean; onPick: (id: string, question: Question) => void }) {
  const say = useSay(COUNTIES_WORDS);
  const { county_audit: auditYear } = useYears();
  const cards: { id: string; question: Question; label: string; says: string; art: ReactNode }[] = [];

  const [least] = inOrder('spent', rows);
  if (hasFigure('spent', least)) {
    const spent = Math.round(least.money!.spending.spent_pct!);
    const strip = (height: number, text = '', restText?: string) => <TornStrip percent={least.money!.spending.spent_pct!} height={height} text={text} restText={restText}
      tone={spentTone(least.money!.spending.spent_pct, mark)} label={say('spentSays', { percent: spent })} />;
    cards.push({ id: least.id, question: 'spent', label: say('spentLeast'), says: say('spentLeastSays', { percent: spent }),
      art: <>
        <span className={`${styles.artStrip} ${styles.onWide}`}>{strip(76, say('shortSpent', { percent: spent }), say('shortNot', { percent: 100 - spent }))}</span>
        <span className={`${styles.artStrip} ${styles.onPhone}`}>{strip(42)}</span>
      </> });
  }

  const [owes] = [...rows].filter(row => row.money?.unpaid_bills.total_kes).sort((a, b) => b.money!.unpaid_bills.total_kes! - a.money!.unpaid_bills.total_kes!);
  if (owes) {
    const { total_kes: kes, share_of_budget_pct: percent } = owes.money!.unpaid_bills;
    const text = amount(kes)!;
    const twice = percent !== null && percent >= 185 && percent < 200;
    cards.push({ id: owes.id, question: 'bills', label: say('owesTheMost'), says: say(twice ? 'almostTwice' : 'owesShare', { amount: text, percent: share(percent ?? 0) }),
      art: <div className={styles.artPile}><PaperPile billions={kes! / 1e9} label={say('sheets', { amount: text })} maxWidth={190} /></div> });
  }

  const ranked = inOrder('verdict', rows).filter(row => hasFigure('verdict', row));
  const file = (row: CountyFigures) => <div className={styles.artFile}><VerdictFile verdict={row.verdict!.is} above={say('accountsOf')} name={row.name} year={auditYear} size='small' /></div>;
  const [worst] = ranked;
  if (worst?.verdict?.is === 'wrong') {
    const others = ranked.filter(row => row !== worst && row.verdict!.is === 'wrong');
    cards.push({ id: worst.id, question: 'verdict', label: say('worstVerdict'), art: file(worst),
      says: say(others.length > 1 ? 'worstSaysMany' : others.length ? 'worstSaysToo' : 'worstSays', { county: others[0]?.name ?? '', count: others.length }) });
  }
  const clean = ranked.filter(row => row.verdict!.is === 'clean');
  const best = clean[clean.length - 1];
  if (best) cards.push({ id: best.id, question: 'verdict', label: say('bestVerdict'), art: file(best), says: say(clean.length > 1 ? 'bestSaysMany' : 'bestSays', { count: clean.length }) });

  return (
    <section aria-labelledby='counties-stand-out'>
      <div className={styles.standHead}><h2 id='counties-stand-out'>{say('standOut')}</h2><p className={styles.muted}>{say('tapOne')}</p></div>
      <div className={styles.stand}>
        {cards.map(card => (
          <button key={`${card.id}-${card.label}`} type='button' onClick={() => onPick(card.id, card.question)}>
            <span className={styles.art}>{card.art}</span>
            <span className={styles.muted}>{card.label}</span>
            <strong>{rows.find(row => row.id === card.id)!.name}</strong>
            <span>{card.says}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
