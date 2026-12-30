'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { useSearchParams } from 'next/navigation';
import { DidNotLoad, Gaps, Loading, LoadingFigure, Page, PageHeader, Picker } from '@/components/kit';
import { BudgetChanges } from '@/components/budget/BudgetChanges';
import { ConstitutionLine } from '@/components/budget/ConstitutionLine';
import { HundredShillings } from '@/components/budget/HundredShillings';
import { Ministries } from '@/components/budget/Ministries';
import { PricesAndGrowth } from '@/components/budget/PricesAndGrowth';
import { RaisedAndBorrowed } from '@/components/budget/RaisedAndBorrowed';
import { ShareButton } from '@/components/budget/ShareButton';
import { Taxes } from '@/components/budget/Taxes';
import styles from '@/components/budget/money.module.css';
import { askedYear, ministryReport, yearToShow } from '@/lib/fiscal/budgetYear';
import { amountInWords } from '@/lib/fiscal/say';
import { useLang } from '@/lib/i18n/LangProvider';
import { BUDGET_PAGE, serverName } from '@/lib/i18n/messages/budgetPage';
import { usePageWords } from '@/lib/i18n/pageWords';
import { useBudgetPeriods, useNationalBudget } from '@/lib/react-query/useBudgetRecords';
import { useFiscalYear, useFiscalYears } from '@/lib/react-query/useFiscalYears';

const never = () => () => {};

/** The same page for every budget year. The year and the open group are in the address. */
export default function BudgetPageClient() {
  const { lang } = useLang();
  const word = usePageWords(BUDGET_PAGE);
  const address = useSearchParams();
  const years = useFiscalYears();
  const periods = useBudgetPeriods();
  const path = yearToShow(askedYear(address?.get('year')), years.data);
  const figures = useFiscalYear(path ?? '');
  const report = path && periods.data ? ministryReport(path, periods.data) : null;
  const national = useNationalBudget(report ?? { year: '' });

  // A year picked before the page's scripts are ready would be lost, so the picker waits for them.
  const ready = useSyncExternalStore(never, () => true, () => false);

  const row = years.data?.years.find(item => item.path === path);
  const year = figures.data?.year ?? row?.year ?? path?.replace('-', '/') ?? '';
  const plan = (figures.data?.status ?? row?.status ?? 'planned') === 'planned';
  const title = word(plan ? 'titlePlan' : 'titleDone');
  const fullTitle = year ? word('browserTitle', { title, year }) : title;
  const spending = figures.data && amountInWords(figures.data.spending.amount_kes, lang);

  // The server's title is right for the address that was opened. This keeps it right when the year changes here.
  useEffect(() => { if (figures.data) document.title = `${fullTitle} | AuditGava`; }, [figures.data, fullTitle]);

  const go = (change: Record<string, string>, how: 'pushState' | 'replaceState') => {
    const next = new URLSearchParams(window.location.search);
    Object.entries(change).forEach(([key, value]) => next.set(key, value));
    window.history[how](null, '', `${window.location.pathname}?${next}`);
  };

  const reload = () => { void years.refetch(); if (path) void figures.refetch(); };
  const waiting = figures.isLoading || (!path && years.isLoading);
  const failed = !waiting && !figures.data;
  const stand = (title: string, height: number) => waiting
    ? <Loading title={title} height={height} width={2000} /> : null;

  const noReport = !!periods.data && !!path && !report;
  const promisesGone = national.data?.groups.every(group => !group.promises.length)
    ? national.data.groups.find(group => group.promises_absent_reason)?.promises_absent_reason : null;
  const gaps = [
    ...(noReport ? [
      { what: word('gapMinistries', { year }), why: word('gapMinistriesWhy', { year }) },
      { what: word('gapApproved', { year }), why: word('gapApprovedWhy') },
    ] : []),
    ...(promisesGone ? [{ what: word('gapPromises', { year }), why: serverName(promisesGone, lang) }] : []),
  ];

  return (
    <Page header={
      <PageHeader title={title}
        line={spending ? word(plan ? 'linePlan' : 'lineDone', { amount: spending, year }) : waiting ? <LoadingFigure width='min(30em, 80vw)' /> : word('lineNone')}
        actions={<>
          {path && <fieldset className={styles.year} disabled={!ready}><Picker label={word('year')} value={path} onChange={value => go({ year: value }, 'pushState')}
            options={years.data?.years.map(item => ({ value: item.path, label: item.year })) ?? [{ value: path, label: year }]} /></fieldset>}
          <ShareButton title={fullTitle} />
        </>} />
    }>
      {figures.data ? <HundredShillings year={figures.data} /> : stand(word('flow'), 380)}
      {failed && <DidNotLoad title={word('flow')} onRetry={reload} retrying={figures.isFetching || years.isFetching} />}

      {national.data ? <>
        <Ministries budget={national.data} year={year} chosen={address?.get('group') ?? null} onChoose={group => go({ group }, 'replaceState')} />
        <BudgetChanges budget={national.data} year={year} />
      </> : periods.isLoading || national.isLoading ? <Loading title={word('ministries')} height={520} width={2000} />
        : !noReport && <DidNotLoad title={word('ministries')} retrying={periods.isFetching || national.isFetching}
          onRetry={() => { void periods.refetch(); if (report) void national.refetch(); }} />}

      <div className={styles.pair}>
        {figures.data ? <Taxes year={figures.data} /> : stand(word('pay'), 300)}
        {years.data ? <RaisedAndBorrowed years={years.data} chosen={year} />
          : years.isLoading ? <Loading title={word('raisedAndBorrowed')} height={300} width={2000} />
            : <DidNotLoad title={word('raisedAndBorrowed')} onRetry={() => { void years.refetch(); }} retrying={years.isFetching} />}
      </div>
      {figures.data ? <PricesAndGrowth year={figures.data} /> : stand(word('prices'), 120)}
      <ConstitutionLine article={201} />
      <Gaps items={gaps} />
    </Page>
  );
}
