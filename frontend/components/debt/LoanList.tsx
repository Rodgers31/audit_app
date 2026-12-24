'use client';

import { useState } from 'react';
import money from '@/components/budget/money.module.css';
import { Box, Button, DidNotLoad, Loading, SearchField, SourceLine, kesAmount } from '@/components/kit';
import { useKitWords } from '@/components/kit/useKitWords';
import type { DebtOverview } from '@/lib/api/debtRecords';
import type { LoanRow, Loans } from '@/lib/debt/pageQueries';
import { amountInWords, monthYear, roundAmount } from '@/lib/fiscal/say';
import { useLang } from '@/lib/i18n/LangProvider';
import { DEBT_PAGE, type DebtWord } from '@/lib/i18n/messages/debtPage';
import { usePageWords } from '@/lib/i18n/pageWords';
import { sourceName } from '@/lib/fiscal/sources';
import styles from './debt.module.css';

const FIRST = 10;

/** "Multilateral (World Bank-IDA)" is "World Bank-IDA", with what it is beside it. */
export function lenderNameOf(lender: string) {
  const inside = /^(Multilateral|Bilateral|Commercial banks) \((.+)\)$/.exec(lender);
  return { name: inside?.[2] ?? lender, bankOf: inside?.[1] === 'Commercial banks' };
}

/** Every loan and bond, with what is left to pay. It opens from "See every loan", or from an address that names a lender. */
export function LoanList({ loans, interest, waiting, retrying, onRetry, words, onWords }: {
  loans: Loans | undefined; interest: DebtOverview['interest'] | undefined; waiting: boolean; retrying: boolean; onRetry: () => void; words: string; onWords: (words: string) => void;
}) {
  const { lang } = useLang();
  const word = usePageWords(DEBT_PAGE);
  const kit = useKitWords();
  const [all, setAll] = useState(false);
  if (!loans) return (
    <div id='loan-register'>{waiting ? <Loading title={word('loans')} height={400} width={2000} /> : <DidNotLoad title={word('loans')} onRetry={onRetry} retrying={retrying} />}</div>
  );

  const nameOf = (row: LoanRow) => {
    const { name, bankOf } = lenderNameOf(row.lender);
    return bankOf ? word('bankOf', { place: name }) : name;
  };
  const search = words.trim().toLocaleLowerCase('en-KE');
  const found = loans.loans.filter(row => !search || `${row.lender} ${nameOf(row)} ${word(`kind_${row.kind}`)}`.toLocaleLowerCase('en-KE').includes(search));
  // Each side has one date in the reports. Say it only when every loan on that side agrees.
  const dateOf = (home: boolean) => {
    const dates = new Set(loans.loans.filter(row => (row.kind === 'home') === home).map(row => row.as_of));
    const [only] = Array.from(dates);
    return dates.size === 1 && only ? monthYear(only, lang) : null;
  };
  const dates = { home: dateOf(true), abroad: dateOf(false) };
  const paid = (row: LoanRow & { interest_kes: number }) => <>
    KES {row.interest_kes >= 1e9 ? roundAmount(row.interest_kes, 1) : kesAmount(row.interest_kes)?.slice(4)}{row.interest_year && ` ${word('inYear', { year: row.interest_year })}`}
  </>;
  // The loan list has no interest for Treasury's bonds and bills. Its yearly debt report prints both.
  const withInterest = (row: LoanRow): LoanRow => (row.treasury && interest
    ? { ...row, interest_kes: interest[`${row.treasury}_kes`], interest_year: interest.year, interest_link: interest.source.link } : row);
  const shown = (all || search ? found : found.slice(0, FIRST)).map(withInterest);
  return (
    <Box id='loan-register' flush title={word('loans')}
      line={loans.total_kes === null ? undefined : word('loansLine', { count: loans.loans.length, total: amountInWords(loans.total_kes, lang)! })}
      foot={dates.home && dates.abroad && <p>{word('mixedDates', { home: dates.home, abroad: dates.abroad })}</p>}>
      <div className={styles.loanTools}><SearchField label={word('searchLenders')} value={words} onChange={onWords} /></div>
      {/* The search box stays where it is, so the reader can go on typing. */}
      {found.length === 0 ? <div role='status' className={styles.nothing}><b>{kit('nothingFor', { words })}</b><Button onClick={() => onWords('')}>{kit('clear')}</Button></div> : <table className={styles.loans}>
        <thead><tr>
          <th scope='col'>{word('lender')}</th><th scope='col' className={styles.num}>{word('leftToPay')}</th>
          <th scope='col' className={styles.num}>{word('interestPaid')}</th><th scope='col'>{word('source')}</th>
        </tr></thead>
        <tbody>{shown.map(row => (
          <tr key={row.id}>
            <td><b>{nameOf(row) || word('notPublished')}</b><span className={money.small}>{word(`kind_${row.kind}` as DebtWord)}</span></td>
            <td className={styles.num}><b>{row.left_kes === null ? word('notPublished') : kesAmount(row.left_kes)}</b></td>
            <td className={styles.num} data-label={word('interestPaid')}>
              {row.interest_kes === null ? <span className={money.small}>{row.treasury ? kit('didNotLoad') : word('notPublished')}</span>
                : row.interest_link ? <a href={row.interest_link} target='_blank' rel='noopener noreferrer' className={styles.paid}>{paid({ ...row, interest_kes: row.interest_kes })}</a>
                  : paid({ ...row, interest_kes: row.interest_kes })}
            </td>
            <td><SourceLine publisher={sourceName({ publisher: row.source.publisher, title: '' }, lang)} page={row.source.page} href={row.source.link} detail={row.as_of ? monthYear(row.as_of, lang) : undefined} /></td>
          </tr>
        ))}</tbody>
      </table>}
      {shown.length < found.length && <div className={styles.loansMore}><Button wide onClick={() => setAll(true)}>{word('showMore', { count: found.length - shown.length })}</Button></div>}
    </Box>
  );
}
