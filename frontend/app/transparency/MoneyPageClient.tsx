'use client';

import { useSearchParams } from 'next/navigation';
import { useMemo } from 'react';
import { useYears } from '@/components/YearsProvider';
import ShareLink from '@/components/county/ShareLink';
import { DidNotLoad, Gaps, Loading, Page, PageHeader, Picker, TextLink } from '@/components/kit';
import EveryCounty from '@/components/transparency/EveryCounty';
import FourSteps from '@/components/transparency/FourSteps';
import { BuildingMoney, CameInWentOut, StoppedProjects } from '@/components/transparency/MoneyBoxes';
import styles from '@/components/transparency/FollowTheMoney.module.css';
import type { BudgetPeriods } from '@/lib/api/budgetRecords';
import { countyFigures, whole } from '@/lib/counties/figures';
import { useSay } from '@/lib/counties/words';
import { MONEY_WORDS } from '@/lib/i18n/messages/transparency';
import { useCountyVerdicts, useFindingCounts } from '@/lib/react-query/useAuditRecords';
import { useBudgetPeriods, useCountiesBudget } from '@/lib/react-query/useBudgetRecords';
import { FIRST_SPENDING_YEAR } from '@/lib/years';
import { askedYear, periodFor } from './moneyView';

const ARTICLES = [203, 217, 218, 219] as const;

export default function MoneyPageClient() {
  const say = useSay(MONEY_WORDS);
  const asked = askedYear(useSearchParams().get('year'));
  const { county_audit: auditYear } = useYears();
  const periods = useBudgetPeriods();
  const when = periodFor(periods.data, asked);
  // Wait for the list of periods, unless it did not come: the newest year can still be shown.
  const budget = useCountiesBudget(periods.isPending ? { year: '' } : when);
  const verdicts = useCountyVerdicts();
  const counts = useFindingCounts({ scope: 'county' });
  const rows = useMemo(() => countyFigures(budget.data, verdicts.data, counts.data, auditYear), [budget.data, verdicts.data, counts.data, auditYear]);

  function go(year: string) {
    const query = new URLSearchParams(window.location.search);
    if (year === periods.data?.default_county_year) query.delete('year'); else query.set('year', year);
    const text = query.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${text ? `?${text}` : ''}`);
  }

  /** The chosen year is short, as it is what shows. The others say what each one has. */
  const has = (period: BudgetPeriods['counties'][number]) => period.year === when.year ? period.label : say('has', {
    year: period.label,
    parts: say(!period.is_full_year ? 'hasSpendingSoFar' : period.label === auditYear ? 'hasAudits' : period.label > auditYear ? 'noAudits' : 'hasSpending'),
  });

  const spending = budget.data?.all_counties.spending;
  const line = budget.data && spending ? say(budget.data.period.is_full_year ? 'line' : 'linePart', {
    year: budget.data.period.label, given: whole(spending.given_kes / 1e9), spent: whole(spending.spent_kes / 1e9),
  }) : undefined;

  return (
    <Page header={<PageHeader title={say('title')} line={line} actions={<>
      {periods.data && <div className={styles.year}><Picker label={say('year')} value={when.year} onChange={go}
        options={periods.data.counties.map(period => ({ value: period.year, label: has(period) }))} /></div>}
      <ShareLink />
    </>} />}>
      {budget.data ? <>
        <FourSteps budget={budget.data} verdicts={verdicts} />
        <CameInWentOut budget={budget.data} />
        <BuildingMoney budget={budget.data} />
        <StoppedProjects budget={budget.data} />
        <EveryCounty key={when.year} rows={rows} budget={budget.data} />
      </> : budget.isError ? <DidNotLoad title={say('every100')} retrying={budget.isFetching} onRetry={() => void budget.refetch()} />
        : <Loading title={say('every100')} label={say('loading')} height={260} width={1200} />}
      <Gaps items={[{ what: say('gapEarlier', { year: FIRST_SPENDING_YEAR }), why: say('gapEarlierWhy') }]} />
      <nav className={styles.law} aria-label={say('law')}>
        <b aria-hidden='true'>{say('law')}</b>
        {ARTICLES.map(number => <TextLink key={number} href={`/learn?article=${number}#constitution-book`}>{number === 203 ? say('article203') : say('article', { number })}</TextLink>)}
      </nav>
    </Page>
  );
}
