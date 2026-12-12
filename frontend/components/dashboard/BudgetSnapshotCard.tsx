'use client';

import InfoTip from '@/components/InfoTip';
import InfoSheet from '@/components/ui/InfoSheet';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { useLang } from '@/lib/i18n/LangProvider';
import { evidenceUrl } from '@/lib/evidence/qualification';
import { useNationalBudgetSummary } from '@/lib/react-query/useBudget';
import { fmtKES } from '@/lib/utils';
import Link from 'next/link';

// fmtKES imported from @/lib/utils — expects raw KES input (BudgetLine data)

/* Map variant sector names → canonical names for consolidation */
const SECTOR_MERGE: Record<string, string> = {
  'health services': 'Health',
  health: 'Health',
  education: 'Education',
  'education & training': 'Education',
  'roads and public works': 'Roads & Infrastructure',
  'roads & transport': 'Roads & Infrastructure',
  'infrastructure & transport': 'Roads & Infrastructure',
  'public administration': 'Public Administration',
  administration: 'Public Administration',
  'governance & administration': 'Public Administration',
  'water and sanitation': 'Water & Sanitation',
  'water & sanitation': 'Water & Sanitation',
  agriculture: 'Agriculture',
  'agriculture & livestock': 'Agriculture',
  'trade and industry': 'Trade & Industry',
  'trade & enterprise': 'Trade & Industry',
  'social services': 'Social Services',
  'social protection': 'Social Protection',
  environment: 'Environment',
  'environment & natural resources': 'Environment',
  'county assembly': 'County Assembly',
  'lands & urban planning': 'Lands & Planning',
  other: 'Other',
};

/** Max visible rows — tuned so card height ≈ NationalLoansCard */
const VISIBLE_ROWS = 10;

export default function BudgetSnapshotCard() {
  const { t, lang } = useLang();
  const { data: resp, isLoading, error } = useNationalBudgetSummary();

  if (isLoading) {
    return <SkeletonCard className='min-h-[340px]' />;
  }

  if (error || !resp) {
    return (
      <div className='audit-panel p-8 flex flex-col items-center justify-center min-h-[340px]'>
        <p className='text-xs text-neutral-muted'>{t('home.budget.unavailable')}</p>
      </div>
    );
  }

  const budget = resp?.data || resp;
  const total = budget.total;
  const rate = budget.execution_rate;
  const executionRate = total > 0 && typeof rate === 'number' && Number.isFinite(rate) && rate >= 0 &&
    budget.execution_rate_has_spending_observation !== false &&
    (rate > 0 || budget.execution_rate_has_spending_observation === true) ? rate : null;

  // The older endpoint returned zero for an empty SUM as well as for an
  // observed zero. Keep that ambiguity out of the headline during rollout.
  if (typeof total !== 'number' || !Number.isFinite(total) || total < 0 ||
      budget.allocation_has_observation === false || (total === 0 && budget.allocation_has_observation !== true)) {
    return (
      <div className='audit-panel p-8 flex flex-col items-center justify-center min-h-[340px]'>
        <p className='text-xs text-neutral-muted'>{t('home.budget.unavailable')}</p>
      </div>
    );
  }

  const allocationLabel = budget.total_label || t('home.budget.total_label');
  const executionLabel = t('home.budget.execution_label');
  const fiscalPeriod = typeof budget.fiscal_year === 'string' ? budget.fiscal_year.trim() : '';
  const scopedToController = [budget.total_label, budget.scope_detail].some(value =>
    typeof value === 'string' && /\bCoB NG-BIRR\b/i.test(value)
  );
  const sourceLabel = scopedToController
    ? t('foundation.source').replace('{publisher}', t('home.budget.controller'))
    : t('foundation.sources');
  const reportUrl = evidenceUrl(budget.execution_source?.url);
  const number = new Intl.NumberFormat(lang === 'sw' ? 'sw-KE' : 'en-KE', { maximumFractionDigits: 20 });
  const executionValue = executionRate == null ? t('home.budget.execution_unavailable') : `${number.format(executionRate)}%`;

  // Consolidate duplicate/variant sector names into canonical buckets
  const merged = new Map<
    string,
    { sector: string; amount: number; percentage: number; utilization: number }
  >();
  for (const a of budget.allocations || []) {
    if (!a.sector || a.sector === 'Total Budget') continue;
    const canonical = SECTOR_MERGE[a.sector.toLowerCase()] || a.sector;
    const existing = merged.get(canonical);
    if (existing) {
      // eslint-disable-next-line local/no-zero-fallback-on-published-figure -- accumulator seed
      existing.amount += a.amount || 0;
      // eslint-disable-next-line local/no-zero-fallback-on-published-figure -- accumulator seed
      existing.percentage += a.percentage || 0;
      if (!existing.utilization && a.utilization) existing.utilization = a.utilization;
    } else {
      merged.set(canonical, {
        sector: canonical,
        // eslint-disable-next-line local/no-zero-fallback-on-published-figure -- sector rows come from CoB allocations that always carry an amount; a sector with none is not published
        amount: a.amount || 0,
        // eslint-disable-next-line local/no-zero-fallback-on-published-figure -- see above
        percentage: a.percentage || 0,
        utilization: a.utilization || 0,
      });
    }
  }
  const allSectors = Array.from(merged.values()).sort((a, b) => b.amount - a.amount);
  const sectors = allSectors.slice(0, VISIBLE_ROWS);

  const maxAmt = sectors.length > 0 ? sectors[0].amount : 1;

  return (
    <section aria-labelledby='home-budget-heading' className='audit-panel overflow-hidden flex flex-col'>
      {/* Header */}
      <div className='bg-surface-elevated px-6 sm:px-8 pt-5 pb-4 border-b border-neutral-border'>
        <h2 id='home-budget-heading' className='font-display text-xl text-gov-dark dark:text-white mb-0.5'>{t('home.budget.where_taxes_go')}</h2>
        {/* The denominator belongs in the heading, not under the number.
            These shares are of the CoB National-Government ministerial
            allocation (~KES 1.88T), not of Kenya's gross budget (~KES 4.69T)
            or of total public expenditure. Read against the wrong denominator,
            "Education 33.3%" says a third of Kenya's budget goes to education
            (credibility audit F14). */}
        <p className='text-xs text-neutral-muted'>
          {budget?.total_label
            ? `Sector shares of the ${budget.total_label}`
            : t('home.budget.allocation_by_sector')}
          {fiscalPeriod ? ` — ${fiscalPeriod}` : ''}
        </p>
      </div>

      <div className='px-6 sm:px-8 py-5 flex flex-col flex-1'>
        {/* Headline metrics */}
        <div className='mb-2 flex gap-4 sm:gap-6'>
          <div className='flex-1 min-w-0 rounded bg-surface-elevated border border-neutral-border px-4 py-3'>
            <div className='flex items-start gap-1.5 mb-1'>
              <span className='text-xs text-neutral-muted font-medium leading-tight'>
                {allocationLabel}
              </span>
            </div>
            <span className='font-display text-xl font-semibold text-neutral-text leading-none'>
              {fmtKES(total)}
            </span>
            {budget.scope_detail && (
              <p className='mt-1.5 text-xs leading-snug text-neutral-muted'>
                {budget.scope_detail}
              </p>
            )}
          </div>
          <div className='flex-1 min-w-0 rounded bg-surface-elevated border border-neutral-border px-4 py-3'>
            <div className='flex flex-wrap items-center gap-1.5 mb-1'>
              <span className='text-xs text-neutral-muted font-medium'>
                {executionLabel}
              </span>
              <InfoTip term='budget-execution' size={11} className='[&>button]:min-h-11 [&>button]:min-w-11' />
            </div>
            <span className='font-display text-xl font-semibold text-neutral-text leading-none'>
              {executionValue}
            </span>
          </div>
        </div>

        <div className='mb-4'>
          <InfoSheet title={t('home.budget.source_title')} trigger={props => (
            <button {...props} type='button' className='audit-receipt text-left'
              aria-label={`${sourceLabel} · ${t('home.budget.source_title')}`}>
              <span aria-hidden='true' className='size-2 shrink-0 bg-neutral-muted' />
              <span className='min-w-0 break-words'>{sourceLabel}</span>
            </button>
          )}>
            <dl className='space-y-2'>
              <div>
                <dt className='font-semibold'>{allocationLabel}</dt>
                <dd>KES {number.format(total)}</dd>
              </div>
              <div>
                <dt className='font-semibold'>{executionLabel}</dt>
                <dd>{executionValue}</dd>
              </div>
            </dl>
            <p>{fiscalPeriod
              ? t('home.budget.source_period').replace('{period}', () => fiscalPeriod)
              : t('home.budget.source_period_unknown')}</p>
            {budget.scope_detail && <p>{budget.scope_detail}</p>}
            {executionRate != null && <p>{t('home.budget.execution_basis')}</p>}
            {reportUrl
              ? <a href={reportUrl} className='audit-control underline'>{t('evidence.open_source')}</a>
              : <p>{t('home.budget.source_edition_unknown')}</p>}
            <Link href='/sources' className='audit-control underline'>{t('home.budget.view_sources')}</Link>
          </InfoSheet>
        </div>

        {/* Sector bars */}
        <div className='space-y-2'>
          {sectors.map((s: any, i: number) => {
            const pct = maxAmt > 0 ? (s.amount / maxAmt) * 100 : 0;
            const utilization = s.utilization || 0;
            return (
              <div key={s.sector}>
                <div className='flex items-center justify-between mb-1'>
                  <div className='flex items-center gap-2 min-w-0'>
                    <span className='text-xs text-gov-dark dark:text-white font-medium break-words'>{s.sector}</span>
                    {(s.sector === 'Development' || s.sector === 'Recurrent') && (
                      <InfoTip
                        term={
                          s.sector === 'Development' ? 'development-spending' : 'recurrent-spending'
                        }
                        size={11}
                        className='[&>button]:min-h-11 [&>button]:min-w-11'
                      />
                    )}
                  </div>
                  <div className='flex items-center gap-2 flex-shrink-0'>
                    <span className='text-xs font-bold text-gov-dark dark:text-white tabular-nums'>
                      {fmtKES(s.amount)}
                    </span>
                    <span className='text-xs text-neutral-muted tabular-nums w-8 text-right'>
                      {Math.round(s.percentage * 10) / 10}%
                    </span>
                  </div>
                </div>
                <div className='h-1.5 rounded-full bg-surface-sunken overflow-hidden'>
                  <div
                    style={{ width: `${pct}%` }}
                    className='h-full rounded-full bg-gov-sage dark:bg-signal-good'
                  />
                </div>
                {utilization > 0 && (
                  <div className='flex justify-end mt-0.5'>
                    <span
                      className={`text-xs tabular-nums ${
                        utilization >= 70
                          ? 'text-signal-good'
                          : utilization >= 40
                            ? 'text-signal-caution'
                            : 'text-signal-alarm'
                      }`}>
                      {t('home.budget.pct_spent').replace('{pct}', String(utilization))}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {allSectors.length > VISIBLE_ROWS && (
          <p className='text-xs text-neutral-muted text-center pt-2'>
            {t('home.budget.more_sectors').replace('{n}', String(allSectors.length - VISIBLE_ROWS))}
          </p>
        )}

        {/* Restate the denominator at the point of use, because the
            percentages above are the part a reader quotes. */}
        {budget?.total_label && (
          <p className='text-xs leading-snug text-neutral-muted pt-2'>
            Percentages are shares of the {budget.total_label} ({fmtKES(total)}) —
            not of Kenya&apos;s gross budget or of total public spending, both of
            which are larger.
          </p>
        )}

        <Link
          href='/budget'
          className='mt-3 flex min-h-11 w-full items-center justify-center rounded border border-neutral-border bg-surface-elevated px-4 py-2.5 text-sm font-medium text-neutral-text transition-colors hover:bg-surface-sunken'>
          {t('home.budget.view_full')}
        </Link>
      </div>
    </section>
  );
}
