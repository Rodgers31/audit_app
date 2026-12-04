'use client';

import { useMemo } from 'react';
import CountySpendingDistribution from '@/components/transparency/CountySpendingDistribution';
import { COUNTY_SPENDING_TARGET, nationalDistributionGuide } from '@/components/transparency/moneyFlowPresentation';
import { hasAnnualSpendingTarget } from '@/lib/counties/spendingRate';
import { useLang } from '@/lib/i18n/LangProvider';
import { useNationalMoneyFlow } from '@/lib/react-query/useMoneyFlow';
import type { County } from '@/types';

export default function CountyExplorerSpendingDistribution({ counties, rates, fiscalYear }: {
  counties: readonly County[];
  rates: ReadonlyMap<string, number | undefined>;
  fiscalYear?: string;
}) {
  const { t } = useLang();
  const points = useMemo(() => counties.map(county => ({
    id: county.id,
    label: county.name,
    percentage: rates.get(county.id) ?? null,
  })), [counties, rates]);
  const hasCompleteCoverage = points.length === 47 && points.every(point => point.percentage != null);
  const year = fiscalYear?.trim().replace(/^FY\s*/i, '') ?? '';
  const { data } = useNationalMoneyFlow(year, {
    enabled: Boolean(year) && points.some(point => point.percentage != null),
    retry: false,
  });
  // The national endpoint publishes a weighted aggregate from the matching CoB
  // period. A partially covered aggregate would not be a national reference.
  const national = data?.county_id === null && data.county_count === 47
    ? nationalDistributionGuide(data, year)
    : null;

  return (
    <section className='mt-6 border-t border-neutral-border pt-4' aria-labelledby='county-distribution-heading'>
      <h2 id='county-distribution-heading' className='audit-figure text-audit-section'>
        {t(hasCompleteCoverage ? 'counties.spending.distribution_all' : 'counties.spending.distribution')}
      </h2>
      <CountySpendingDistribution
        key={fiscalYear}
        counties={points}
        national={national}
        target={hasAnnualSpendingTarget(fiscalYear) ? COUNTY_SPENDING_TARGET : null}
      />
    </section>
  );
}
