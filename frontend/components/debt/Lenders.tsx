'use client';

import { SourcePages } from '@/components/budget/SourcePages';
import money from '@/components/budget/money.module.css';
import { Blocks, Box, Button } from '@/components/kit';
import type { DebtLenders } from '@/lib/api/debtRecords';
import { fullDate, roundAmount } from '@/lib/fiscal/say';
import { useLang } from '@/lib/i18n/LangProvider';
import { DEBT_PAGE, type DebtWord } from '@/lib/i18n/messages/debtPage';
import { usePageWords } from '@/lib/i18n/pageWords';

/** Everyone Kenya owes, each block sized by what they are owed. */
export function Lenders({ lenders, loans, open, onOpen }: { lenders: DebtLenders; loans: number | null; open: boolean; onOpen: () => void }) {
  const { lang } = useLang();
  const word = usePageWords(DEBT_PAGE);
  // A phone has no room for a lender owed less than a tenth of its side, so those share one block there.
  const side = (where: 'home' | 'abroad', phone: boolean) => {
    const { groups, total_kes } = lenders[where];
    const nameOf = (key: string) => (`${where}_${key}` in DEBT_PAGE ? word(`${where}_${key}` as DebtWord) : lenders[where].lenders.find(lender => lender.key === key)?.name ?? key);
    const small = phone ? groups.filter(({ key, amount_kes }) => key === 'all_others' || amount_kes < total_kes / 10) : [];
    const named = small.filter(({ key }) => key !== 'all_others').map(({ key }) => nameOf(key));
    const rest = small.reduce((sum, { amount_kes }) => sum + amount_kes, 0);
    return {
      name: word(where === 'home' ? 'atHome' : 'abroad'), text: roundAmount(total_kes)!, tone: where === 'home' ? 'teal' as const : 'gold' as const,
      items: [
        ...groups.filter(group => !small.includes(group)).map(({ key, amount_kes }) => ({ name: nameOf(key), value: amount_kes, text: roundAmount(amount_kes)! })),
        ...(rest > 0 ? [{ name: named.length > 0 && named.length < 3 ? word('andOthers', { names: named.join(', ') }) : word('everyoneElse'), value: rest, text: roundAmount(rest)! }] : []),
      ],
    };
  };
  const biggest = [...lenders.home.groups, ...lenders.abroad.groups].reduce((most, group) => group.amount_kes > most.amount_kes ? group : most);
  return (
    <Box id='debt-lenders' title={word('lenders')} line={`${word('biggerBlock')}${biggest.key === 'banks' ? ` ${word('banksMost')}` : ''}`}
      foot={<>
        <Button kind='main' aria-expanded={open} aria-controls='loan-register' onClick={onOpen}>{word(open ? 'hideLoans' : 'seeLoans')}</Button>
        <div className={money.foot}><p>{loans === null ? word('loanCountNone') : word('loanCount', { count: loans })}</p>
          <SourcePages sources={[lenders.source]} detail={fullDate(lenders.as_of, lang)} /></div>
      </>}>
      {[false, true].map(phone => (
        <div key={String(phone)} className={phone ? money.onPhone : money.onWide}>
          <Blocks groups={[side('home', phone), side('abroad', phone)]} label={word('lenders')} />
        </div>
      ))}
    </Box>
  );
}
