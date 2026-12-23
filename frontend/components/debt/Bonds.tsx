'use client';

import { SourcePages } from '@/components/budget/SourcePages';
import money from '@/components/budget/money.module.css';
import { Box, NoteStacks } from '@/components/kit';
import type { DebtBonds } from '@/lib/api/debtRecords';
import { inWords, roundAmount } from '@/lib/fiscal/say';
import { useLang } from '@/lib/i18n/LangProvider';
import { serverName } from '@/lib/i18n/messages/budgetPage';
import { DEBT_PAGE } from '@/lib/i18n/messages/debtPage';
import { usePageWords } from '@/lib/i18n/pageWords';

const EACH = 20e9;

/** Every year from the first to the last, so a year with no bonds keeps its place. Years already past are left out. */
export function bondYears(bonds: Pick<DebtBonds, 'years' | 'planned_by_budget_year'>) {
  const list = bonds.years.map(({ year }) => year);
  if (!list.length) return [];
  // The first year of Treasury's plan, 2026/27, is half gone. The chart starts with the year it ends in.
  const plan = Number(bonds.planned_by_budget_year[0]?.year.slice(0, 4));
  const start = Math.max(Math.min(...list), Number.isFinite(plan) ? plan + 1 : 0);
  const end = Math.max(...list);
  const amounts = new Map(bonds.years.map(({ year, amount_kes }) => [year, amount_kes]));
  return Array.from({ length: Math.max(0, end - start + 1) }, (_, i) => ({ year: start + i, kes: amounts.get(start + i) ?? 0 }));
}

/** When old bonds must be paid back, by the year of the last payment. */
export function Bonds({ bonds }: { bonds: DebtBonds }) {
  const { lang } = useLang();
  const word = usePageWords(DEBT_PAGE);
  const years = bondYears(bonds);
  if (years.length < 3) return null;
  const top = bonds.largest_years.slice(0, 2).sort((a, b) => a - b);
  const moved = bonds.corrections;
  // The same reason stands beside each bond, so it is printed once.
  const reasons = Array.from(new Set(moved.map(({ why }) => serverName(why, lang))));
  return (
    <Box id='debt-maturity' title={top.length === 2 ? word('bonds', { first: top[0], second: top[1] }) : word('bondsPlain')} line={word('bondsLine', { each: EACH / 1e9 })}
      foot={<div className={money.foot}>
        <p>{word('bondIs')} {moved.length > 0 && `${moved.length === 1 ? word('bondsMovedOne') : word('bondsMoved', { count: inWords(moved.length, lang).replace(/^./, letter => (lang === 'sw' ? letter : letter.toUpperCase())) })} ${reasons.join(' ')} `}{word('bondsStart', { year: years[0].year })}</p>
        <SourcePages sources={[...bonds.sources, moved[0]?.source]} />
      </div>}>
      <NoteStacks each={EACH} height={180}
        label={years.map(({ year, kes }) => `${year}: ${kes ? `KES ${roundAmount(kes)}` : word('noneThatYear')}`).join('. ')}
        data={years.map(({ year, kes }) => ({ year: String(year), value: kes, strong: top.includes(year), text: bonds.largest_years.includes(year) ? roundAmount(kes)! : undefined }))} />
    </Box>
  );
}
