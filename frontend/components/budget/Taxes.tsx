'use client';

import { Box, TillSlip } from '@/components/kit';
import type { FiscalYear } from '@/lib/api/fiscalYears';
import { amountInWords, roundAmount } from '@/lib/fiscal/say';
import { useLang } from '@/lib/i18n/LangProvider';
import { BUDGET_PAGE } from '@/lib/i18n/messages/budgetPage';
import { usePageWords } from '@/lib/i18n/pageWords';
import { SourcePages } from './SourcePages';

/** The taxes people pay, as a till slip that adds up. */
export function Taxes({ year }: { year: FiscalYear }) {
  const { lang } = useLang();
  const word = usePageWords(BUDGET_PAGE);
  const { taxes, sources } = year;
  return (
    <Box id='budget-revenue' title={word('pay')} foot={<SourcePages sources={[sources.main ?? sources.income]} />}>
      <TillSlip title={word(taxes.status === 'planned' ? 'taxesPlanned' : 'taxesCollected', { year: year.year })}
        lines={taxes.rows.map(row => ({ label: word(row.key === 'other' ? 'otherTaxes' : row.key), value: `${Math.round(row.amount_kes / 1e9).toLocaleString('en-KE')}B` }))}
        total={{ label: word('total'), value: roundAmount(taxes.total_kes)! }} />
      <p>{taxes.paye_kes === null ? word('vatIs') : word('paye', { amount: amountInWords(taxes.paye_kes, lang)! })}</p>
    </Box>
  );
}
