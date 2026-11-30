'use client';

import { useQuery } from '@tanstack/react-query';
import { getCountyAccountabilityComparison } from '@/lib/api/counties';
import { useLang } from '@/lib/i18n/LangProvider';
import type { AccountabilityScorecard, County, CountyAccountabilityComparison, CountyAccountabilityStanding } from '@/types';
import styles from './CountyExperience.module.css';

export type CountyAuditMeasure = {
  byCode: ReadonlyMap<string, CountyAccountabilityStanding>;
  comparison?: CountyAccountabilityComparison;
};

export function useCountyAuditComparison(enabled: boolean) {
  return useQuery({
    queryKey: ['counties', 'accountability', 'comparison'],
    queryFn: ({ signal }) => getCountyAccountabilityComparison(signal),
    enabled,
  });
}

export function auditStanding(measure: CountyAuditMeasure | undefined, county: County) {
  return county.code ? measure?.byCode.get(county.code) : undefined;
}

export function auditStandingLabel(standing: CountyAccountabilityStanding | undefined, unavailable: string) {
  return standing?.rank != null && standing.score != null && standing.grade
    ? `${standing.grade} · ${standing.score}/100`
    : unavailable;
}

export function auditStandingGrade(standing?: CountyAccountabilityStanding) {
  return standing?.rank != null ? standing.grade ?? 'unranked' : 'unranked';
}

export function CountyAuditScope({ comparison }: { comparison: CountyAccountabilityComparison }) {
  const { t } = useLang();
  const scope = comparison.comparison_scope;
  if (!scope) return <p className='text-sm text-neutral-muted'>{t('counties.audit_record.no_cohort')}</p>;
  return (
    <div className='space-y-1 text-sm text-neutral-muted'>
      <p>{t('counties.audit_record.coverage')
        .replace('{reported}', String(comparison.counties_ranked))
        .replace('{total}', String(comparison.county_count))}</p>
      <p>{t('counties.audit_record.audit_periods').replace('{periods}', scope.audit_periods.join(', '))}</p>
      {scope.budget_period && <p>{t('counties.audit_record.budget_period').replace('{period}', scope.budget_period)}</p>}
    </div>
  );
}

export function CountyAuditStandingSummary({ standing }: { standing?: CountyAccountabilityStanding }) {
  const { t } = useLang();
  return (
    <dl className={styles.spendingSummary}>
      <div>
        <dt>{t('counties.audit_record.measure')}</dt>
        <dd>{auditStandingLabel(standing, t('counties.audit_record.unranked'))}</dd>
      </div>
      {standing?.rank != null && <div>
        <dt>{t('counties.audit_record.rank_label')}</dt>
        <dd>{standing.rank}</dd>
      </div>}
    </dl>
  );
}

export function CountyScoreStanding({ scorecard }: { scorecard: AccountabilityScorecard }) {
  const { t } = useLang();
  const { data } = useCountyAuditComparison(Boolean(scorecard.county_code));
  const row = data?.counties.find(county => county.county_code === scorecard.county_code);
  if (!data || !row || row.grade !== scorecard.accountability_grade || row.score !== scorecard.accountability_score ||
    row.audit_periods.join('|') !== scorecard.flagged_periods?.join('|') || row.budget_period !== scorecard.budget_period) return null;
  return (
    <div className='mt-3 border-t border-neutral-border pt-3'>
      <p className='mb-1 font-semibold text-neutral-text'>
        {row.rank === null ? t('counties.audit_record.unranked') : t('counties.audit_record.rank_summary')
          .replace('{rank}', String(row.rank))
          .replace('{total}', String(data.counties_ranked))}
      </p>
      <CountyAuditScope comparison={data} />
    </div>
  );
}

export function CountyAuditLegend() {
  const { t } = useLang();
  return (
    <ul aria-label={t('counties.audit_record.measure')} className={styles.mapLegend}>
      {(['A', 'B', 'C', 'D', 'F', null] as const).map(grade => (
        <li key={grade ?? 'unranked'} data-audit-grade={grade ?? 'unranked'}>
          <i aria-hidden='true' />
          <span>{grade ?? t('counties.audit_record.unranked')}</span>
        </li>
      ))}
    </ul>
  );
}
