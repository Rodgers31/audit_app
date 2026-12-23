'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ConstitutionLine } from '@/components/budget/ConstitutionLine';
import { ShareButton } from '@/components/budget/ShareButton';
import { DidNotLoad, Gaps, Loading, LoadingFigure, Page, PageHeader } from '@/components/kit';
import { Bonds } from '@/components/debt/Bonds';
import { DownloadButton } from '@/components/debt/DownloadButton';
import { Lenders } from '@/components/debt/Lenders';
import { Limit } from '@/components/debt/Limit';
import { LoanList } from '@/components/debt/LoanList';
import { OtherTotals, UnpaidBills } from '@/components/debt/OnTop';
import { Payments } from '@/components/debt/Payments';
import { SinceThen } from '@/components/debt/SinceThen';
import { YourShare } from '@/components/debt/YourShare';
import { debtPageQueries } from '@/lib/debt/pageQueries';
import { amountInWords, fullDate, shareAmount } from '@/lib/fiscal/say';
import { useLang } from '@/lib/i18n/LangProvider';
import { DEBT_PAGE, type DebtWord } from '@/lib/i18n/messages/debtPage';
import { usePageWords } from '@/lib/i18n/pageWords';
import { useDebtBonds, useDebtHistory, useDebtLenders, useDebtOverview, useDebtPayments } from '@/lib/react-query/useDebtRecords';
import { readLenderQuery } from '@/lib/search/publishedSearch';

const LIST = 'loan-register';

type Answer<T> = { data: T | undefined; isLoading: boolean; isFetching: boolean; refetch: () => unknown };

/** What Kenya owes, to whom, and what paying it back costs. */
export default function DebtPageClient() {
  const { lang } = useLang();
  const word = usePageWords(DEBT_PAGE);
  const overview = useDebtOverview();
  const lenders = useDebtLenders();
  const payments = useDebtPayments();
  const bonds = useDebtBonds();
  const history = useDebtHistory();
  // Never more than five questions at once.
  const enabled = [overview, lenders, payments, bonds, history].every(answer => !answer.isLoading);
  const loans = useQuery({ ...debtPageQueries.loans(), enabled });
  const unpaid = useQuery({ ...debtPageQueries.unpaid(), enabled });

  const address = useSearchParams();
  const lender = readLenderQuery(address?.getAll('lender') ?? []);
  const [open, setOpen] = useState(!!lender);
  const [words, setWords] = useState(lender);

  // Counts each time the reader asks for the list, so asking twice goes there twice.
  const [asked, setAsked] = useState(0);
  const goTo = useCallback(() => { setOpen(true); setAsked(times => times + 1); }, []);
  const arrived = useRef(0);
  useEffect(() => {
    if (!asked || arrived.current === asked) return;
    document.getElementById(LIST)?.scrollIntoView?.();
    // While the loans are loading there is no heading yet. This runs again when they are here.
    const heading = document.getElementById(`${LIST}-title`);
    if (!heading) return;
    heading.focus({ preventScroll: true });
    arrived.current = asked;
  }, [asked, open, loans.data]);
  // What this page wrote into the address itself. Reacting to it would pull the cursor out of the search box.
  const written = useRef('');
  useEffect(() => {
    if (lender && lender === written.current) return;
    if (lender) setWords(lender);
    if (lender || window.location.hash === `#${LIST}`) goTo();
  }, [lender, goTo]);
  useEffect(() => {
    const follow = () => { if (window.location.hash === `#${LIST}`) goTo(); };
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, [goTo]);

  // The open list and the lender searched for are in the address, so a shared link opens the same thing.
  const toAddress = (list: boolean, search: string) => {
    const next = new URLSearchParams(window.location.search);
    written.current = search;
    if (list && search) next.set('lender', search); else next.delete('lender');
    window.history.replaceState(null, '', `${window.location.pathname}${next.size ? `?${next}` : ''}${list ? `#${LIST}` : ''}`);
  };
  const seeLoans = () => { toAddress(true, words); goTo(); };
  const toggle = () => { if (!open) { seeLoans(); return; } setOpen(false); setWords(''); toAddress(false, ''); };
  const search = (next: string) => { setWords(next); toAddress(true, readLenderQuery([next])); };

  const debt = overview.data;
  const box = <T,>(answer: Answer<T>, title: DebtWord, height: number, draw: (data: T) => React.ReactNode, off = false) =>
    answer.data !== undefined ? draw(answer.data)
      : answer.isLoading || off ? <Loading title={word(title)} height={height} width={2000} />
        : <DidNotLoad title={word(title)} onRetry={() => { void answer.refetch(); }} retrying={answer.isFetching} />;

  const total = debt && amountInWords(debt.total.amount_kes, lang)!;
  return (
    <Page header={<PageHeader title={word('title')}
      line={debt ? word('line', { total: total!, date: fullDate(debt.total.as_of, lang), share: shareAmount(debt.share.per_person_kes) })
        : overview.isLoading ? <LoadingFigure width='min(30em, 80vw)' /> : word('lineNone')}
      actions={<><ShareButton title={word('browserTitle')} /><DownloadButton fileName='AuditGava, Kenya national debt' /></>} />}>
      {box(overview, 'limitHeading', 200, data => <><Limit debt={data} /><YourShare debt={data} /></>)}
      {box(lenders, 'lenders', 380, data => <Lenders lenders={data} loans={loans.data?.loans.length ?? null} open={open} onOpen={toggle} />)}
      {open && <LoanList loans={loans.data} waiting={loans.isLoading || !enabled} retrying={loans.isFetching} onRetry={() => { void loans.refetch(); }} words={words} onWords={search} />}
      {box(payments, 'paymentsPlain', 340, data => <Payments payments={data} />)}
      {box(bonds, 'bondsPlain', 220, data => <Bonds bonds={data} />)}
      {box(history, 'debtSince', 240, data => <SinceThen history={data} />)}
      {box(unpaid, 'unpaid', 110, data => <UnpaidBills unpaid={data} />, !enabled)}
      {debt && <OtherTotals debt={debt} loanTotal={loans.data?.total_kes ?? null} onSeeLoans={seeLoans} />}
      <ConstitutionLine article={214} />
      <Gaps items={[
        { what: word('gapRate'), why: word('gapRateWhy') },
        ...(bonds.data?.table_date_absent_reason ? [{ what: word('gapTable'), why: lang === 'sw' ? word('gapTableWhy') : bonds.data.table_date_absent_reason }] : []),
      ]} />
    </Page>
  );
}
