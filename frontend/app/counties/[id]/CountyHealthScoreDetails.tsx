import { FINANCIAL_HEALTH_BANDS } from '@/lib/counties/financialHealth';
import { useLang } from '@/lib/i18n/LangProvider';
import type { TranslationKey } from '@/lib/i18n/messages';
import type { CountyComprehensive, FinancialHealthComponentName } from '@/types';
import { fmtKES, hasIngestedAudit } from './shared';

/* ═══════════ County-specific health calculation ═══════════ */
const healthComponentLabels: Record<FinancialHealthComponentName, TranslationKey> = {
  budget_absorption: 'county.healthmodal.rule_1',
  own_source_revenue: 'county.healthmodal.rule_2',
  pending_bills: 'county.healthmodal.rule_3',
  audit_opinion: 'county.healthmodal.rule_4',
};
const auditStatusLabels: Record<string, TranslationKey> = {
  clean: 'county.healthmodal.status.clean',
  qualified: 'county.healthmodal.status.qualified',
  adverse: 'county.healthmodal.status.adverse',
  disclaimer: 'county.healthmodal.status.disclaimer',
};

export default function CountyHealthScoreDetails({ data }: { data: CountyComprehensive }) {
  const { t } = useLang();
  const { financial_summary, budget, debt, audit } = data;
  const utilization = budget.utilization_rate;
  const healthScore = financial_summary.health_score;
  const grade = financial_summary.grade;
  const health = data.financial_health;

  return (
    <div className='space-y-4 border-t border-neutral-border pt-3'>
      <h3 className='font-semibold'>{t('county.healthmodal.title')}</h3>
      <p className='text-sm'>
        {healthScore == null ? t('county.grade.not_assessed') : `${healthScore.toFixed(1)} / 100`}
      </p>
      {/* How it's calculated */}
      <div>
        <h3 className='text-sm font-semibold text-gray-900 dark:text-neutral-text uppercase tracking-wide mb-3'>
          {t('county.healthmodal.how_calc')}
        </h3>
        <div className='space-y-3 rounded border border-neutral-border bg-surface-sunken p-4 text-sm text-neutral-text'>
          <p>{t('county.healthmodal.derived_from')}</p>
          <div className='border-l-2 border-gov-sage pl-3 space-y-1'>
            <p>
              <strong>{t('county.healthmodal.rule_1')}</strong>{' '}
              {t('county.healthmodal.rule_1_body')}
            </p>
            <p>
              <strong>{t('county.healthmodal.rule_2')}</strong>{' '}
              {t('county.healthmodal.rule_2_body')}
            </p>
            <p>
              <strong>{t('county.healthmodal.rule_3')}</strong>{' '}
              {t('county.healthmodal.rule_3_body')}
            </p>
            <p>
              <strong>{t('county.healthmodal.rule_4')}</strong>{' '}
              {t('county.healthmodal.rule_4_body')}
            </p>
          </div>
          <p className='text-xs text-neutral-muted italic'>
            {t('county.healthmodal.max_note')}
          </p>
        </div>
      </div>

      {/* The actual terms used for this county, including the denominator. */}
      <section aria-labelledby='county-health-components-title'>
        <h3 id='county-health-components-title' className='text-sm font-semibold text-gray-900 dark:text-neutral-text uppercase tracking-wide mb-3'>
          {t('county.healthmodal.components_title')}
        </h3>
        {health?.components.length ? (
          <>
            <dl className='space-y-2'>
              {health.components.map((component) => (
                <div key={component.name} className='rounded-lg border border-gray-200 dark:border-white/10 px-3 py-2 text-sm'>
                  <div className='flex items-baseline justify-between gap-3'>
                    <dt className='font-semibold text-gray-900 dark:text-neutral-text'>
                      {t(healthComponentLabels[component.name])}
                    </dt>
                    <dd className='font-semibold tabular-nums text-gray-900 dark:text-neutral-text'>
                      {component.score.toFixed(1)} / 100
                    </dd>
                  </div>
                  <p className='text-xs text-gray-600 dark:text-neutral-muted mt-1'>
                    {t('county.healthmodal.observed')}: {component.name === 'audit_opinion'
                      ? (auditStatusLabels[String(component.observed)]
                        ? t(auditStatusLabels[String(component.observed)])
                        : String(component.observed))
                      : `${Number(component.observed).toFixed(1)}%`}
                    {' · '}{t('county.healthmodal.weight')}: {component.weight} / {health.effective_weight}
                    {' '}({component.share_pct.toFixed(1)}%)
                  </p>
                  {component.measurement_basis && (
                    <p className='text-xs text-gray-600 dark:text-neutral-muted mt-1'>
                      {t(component.measurement_basis === 'cash_receipts'
                        ? 'county.healthmodal.basis.cash_receipts'
                        : 'county.healthmodal.basis.summary_actual')}
                    </p>
                  )}
                  {component.source_warning && (
                    <p className='text-xs text-amber-800 dark:text-amber-200 mt-1'>
                      {t(component.source_warning === 'mixed_pending_periods'
                        ? 'county.healthmodal.mixed_pending_periods'
                        : 'county.healthmodal.mixed_pending_sources')}
                      {' '}{[...(component.source_periods ?? []), ...(component.source_dates ?? [])].join(' · ')}
                    </p>
                  )}
                  {(component.source_period || component.as_at || component.source_url) && (
                    <p className='text-xs text-neutral-muted mt-1'>
                      {component.source_period ?? t('county.healthmodal.period_unknown')}
                      {component.as_at && ` · ${t('county.healthmodal.as_at')} ${component.as_at}`}
                      {component.source_url && (
                        <> · <a className='underline underline-offset-2 hover:text-gov-forest' href={component.source_url} target='_blank' rel='noopener noreferrer'>
                          {t('county.healthmodal.source_link')}
                        </a></>
                      )}
                    </p>
                  )}
                </div>
              ))}
            </dl>
            <p className='mt-3 text-xs text-gray-700 dark:text-neutral-muted tabular-nums'>
              ({health.components.map((c) => `${c.score.toFixed(1)} × ${c.weight}`).join(' + ')})
              {' '}/ {health.effective_weight} = {health.score?.toFixed(1)} / 100
            </p>
          </>
        ) : (
          <p className='text-sm text-gray-600 dark:text-neutral-muted'>
            {healthScore != null && !health
              ? t('county.healthmodal.breakdown_unavailable')
              : t('county.healthmodal.no_breakdown')}
          </p>
        )}
        {!!health?.unavailable_inputs.length && (
          <p className='text-xs text-gray-600 dark:text-neutral-muted mt-3'>
            {t('county.healthmodal.unavailable')}: {' '}
            {health.unavailable_inputs.map((item) => t(healthComponentLabels[item.name])).join(', ')}.
          </p>
        )}
      </section>

      {/* This county's breakdown */}
      <div>
        <h3 className='text-sm font-semibold text-gray-900 dark:text-neutral-text uppercase tracking-wide mb-3'>
          {t('county.healthmodal.this_county_numbers')}
        </h3>
        <div className='space-y-2'>
          {[
            {
              label: t('county.healthmodal.row.budget_allocated'),
              value: fmtKES(budget.total_allocated),
            },
            {
              label: t('county.healthmodal.row.budget_spent'),
              value: fmtKES(budget.total_spent),
            },
            {
              label: t('county.healthmodal.row.execution_rate'),
              value: utilization == null ? '—' : `${utilization.toFixed(1)}%`,
              highlight: true,
            },
            {
              label: t('county.healthmodal.row.pending_bills'),
              value: fmtKES(debt.pending_bills),
            },
            {
              label: t('county.healthmodal.row.total_debt'),
              value: fmtKES(debt.total_debt),
            },
            {
              label: t('county.healthmodal.row.audit_issues'),
              value: hasIngestedAudit(audit)
                ? String(audit.findings_count)
                : t('foundation.not_published'),
            },
          ].map((row) => (
            <div
              key={row.label}
              className={`flex justify-between items-center py-2 px-3 rounded-lg ${
                row.highlight
                  ? 'bg-gov-sage/10 font-semibold'
                  : 'even:bg-gray-50 dark:bg-surface-elevated'
              }`}>
              <span className='text-sm text-gray-600 dark:text-neutral-muted'>{row.label}</span>
              <span className='text-sm text-gray-900 dark:text-neutral-text font-medium'>
                {row.value}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Grade scale */}
      <div>
        <h3 className='text-sm font-semibold text-gray-900 dark:text-neutral-text uppercase tracking-wide mb-3'>
          {t('county.healthmodal.grade_scale')}
        </h3>
        <div className='space-y-1.5'>
          {FINANCIAL_HEALTH_BANDS.map((th) => (
            <div
              key={th.grade}
              className={`flex items-center gap-3 py-2 px-3 rounded-lg text-sm ${
                th.grade === grade
                  ? 'bg-gray-100 dark:bg-surface-elevated ring-1 ring-gray-300 font-semibold'
                  : ''
              }`}>
              <span
                className='flex size-8 items-center justify-center rounded border border-neutral-border bg-surface-sunken text-xs font-bold'>
                {th.grade}
              </span>
              <span className='text-gray-700 dark:text-neutral-muted flex-1'>
                {t(th.labelKey)}
              </span>
              <span className='text-neutral-muted text-xs'>
                {th.min > 0 ? `≥ ${th.min}` : `< 40`}
              </span>
              {th.grade === grade && (
                <span className='text-xs bg-gov-forest text-white px-2 py-0.5 rounded-full'>
                  {t('county.healthmodal.current')}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Data source note */}
      <p className='text-xs text-neutral-muted text-center'>
        {t('county.healthmodal.source_line')}
      </p>
    </div>
  );
}
