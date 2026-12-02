'use client';

/**
 * CountyDetailClient — the interactive body of the /counties/[id] page.
 *
 * Data is prefetched by the server component (`page.tsx`) and handed down
 * via HydrationBoundary, so first paint renders with a populated React
 * Query cache. Each of the five tabs (overview, money, budget, audit,
 * accountability) is code-split via `next/dynamic` so we only
 * ship the ~400 lines of JSX for the tab the user actually opens.
 */
import PDFExportButton from '@/components/PDFExportButton';
import WatchButton from '@/components/WatchButton';
import MissingPage from '@/components/layout/MissingPage';
import { isMissingCounty } from '@/lib/api/counties';
import { useLang } from '@/lib/i18n/LangProvider';
import type { TranslationKey } from '@/lib/i18n/messages';
import { COUNTY_TAB_LABELS } from '@/lib/i18n/messages/countyDetail';
import { rememberCounty } from '../lastViewedCounty';
import {
  useCountyAccountability,
  useCountyComprehensive,
  useCountyFiscalYears,
} from '@/lib/react-query/useCounties';
import { serviceableFiscalYear } from '@/lib/utils';
import { CountyComprehensive, FinancialHealthComponentName } from '@/types';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  Clock,
  ExternalLink,
  Grid3x3,
  Info,
  ShieldAlert,
  X,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import SmartBackLink from '@/lib/navigation/SmartBackLink';
import { useReconcileInitialQuery } from '@/lib/navigation/useReconcileInitialQuery';
import { useParams, useSearchParams } from 'next/navigation';
import React, { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { fmtKES, fmtLabel, fmtPop, hasIngestedAudit, pct, Tab } from './shared';
import TabSkeleton from './tabs/TabSkeleton';
import TabErrorBoundary from './tabs/TabErrorBoundary';
import styles from '../CountyExperience.module.css';
import tabStyles from './CountyTabs.module.css';
import CountyDetailSkeleton from './CountyDetailSkeleton';
import { gradeSignal, SignalMark } from '../CountySignals';
import { FINANCIAL_HEALTH_BANDS, financialHealthBand } from '@/lib/counties/financialHealth';

/* ═══════════ Code-split tabs ═══════════
   Each tab is its own chunk. ssr:false is fine here because the parent
   page.tsx has already prefetched the data into the React Query cache;
   the tab body just consumes it. */
const OverviewTab = dynamic(() => import('./tabs/OverviewTab'), {
  ssr: false,
  loading: () => <TabSkeleton />,
});
const MoneyFlowTab = dynamic(() => import('./tabs/MoneyFlowTab'), {
  ssr: false,
  loading: () => <TabSkeleton />,
});
const BudgetTab = dynamic(() => import('./tabs/BudgetTab'), {
  ssr: false,
  loading: () => <TabSkeleton />,
});
const AuditTab = dynamic(() => import('./tabs/AuditTab'), {
  ssr: false,
  loading: () => <TabSkeleton />,
});
const AccountabilityTab = dynamic(() => import('./tabs/AccountabilityTab'), {
  ssr: false,
  loading: () => <TabSkeleton />,
});
// Projects remain withdrawn after the source review in #230.
const TABS: readonly Tab[] = ['overview', 'money', 'budget', 'audit', 'accountability'];
const desktopRailQuery = '(min-width: 900px)';

function subscribeToDesktopRail(notify: () => void) {
  const query = window.matchMedia(desktopRailQuery);
  query.addEventListener('change', notify);
  return () => query.removeEventListener('change', notify);
}

/** Tiny inline SVG sparkline — renders a trend without pulling in a chart lib.
 * Used under the HEALTH and AUDIT badges to show whether a county is trending
 * up or down over the last ~4 fiscal years. */
function Sparkline({
  values,
  stroke = 'var(--county-accent)',
  fill = 'var(--county-accent)',
  width = 80,
  height = 18,
  title,
}: {
  values: number[];
  stroke?: string;
  fill?: string;
  width?: number;
  height?: number;
  title?: string;
}) {
  if (!values.length) return null;
  const max = Math.max(...values, 100);
  const min = Math.min(...values, 0);
  const range = Math.max(max - min, 1);
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  const points = values
    .map((v, i) => `${(i * step).toFixed(1)},${(height - ((v - min) / range) * height).toFixed(1)}`)
    .join(' ');
  const areaPath = `M0,${height} L${points.replace(/\s/g, ' L')} L${width},${height} Z`;
  const last = values[values.length - 1];
  const lastY = height - ((last - min) / range) * height;
  const trendUp = values.length > 1 && last >= values[0];
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-label={title || `Trend across ${values.length} fiscal years`}
      className='overflow-visible'>
      <title>{title || `Trend across ${values.length} fiscal years`}</title>
      <path d={areaPath} fill={fill} fillOpacity={0.12} />
      <polyline
        points={points}
        fill='none'
        stroke={stroke}
        strokeWidth={1.5}
        strokeLinejoin='round'
        strokeLinecap='round'
      />
      <circle
        cx={width}
        cy={lastY}
        r={2}
        fill={trendUp ? 'var(--county-accent)' : 'var(--county-negative)'}
        stroke={stroke}
        strokeWidth={0.8}
      />
    </svg>
  );
}

function GradeBadge({
  scale,
  grade,
  score,
  label,
  title,
  onClick,
  sparklineValues,
}: {
  scale: 'health' | 'audit';
  /** null when there is no evidence to grade — rendered as an explicit
   *  "not assessed" state, never as a letter and never in a rating colour. */
  grade: string | null;
  score: number | null;
  label: string;
  title: string;
  onClick?: () => void;
  sparklineValues?: number[];
}) {
  const { t } = useLang();
  const signal = gradeSignal(grade, scale);
  return (
    <button
      type='button'
      onClick={(e) => {
        e.stopPropagation();
        e.currentTarget.focus();
        onClick?.();
      }}
      title={title}
      className={`${styles.gradeBadge} ${styles.signal}`}
      data-tone={signal.tone}
      data-grade={grade ?? 'unavailable'}>
      <div>
        {grade != null && (
          <span className={`${styles.gradeLetter} ${tabStyles.headerGradeLetter}`}>
            {grade}
          </span>
        )}
        <div>
          <div className={styles.gradeLabel}>
            {label}
            <Info size={12} aria-hidden='true' />
          </div>
          <div className={styles.gradeScore}>
            {grade == null ? t('county.grade.not_assessed') : score !== null ? `${score.toFixed(0)} / 100` : '—'}
          </div>
        </div>
      </div>
      {grade != null && (
        <span className={styles.gradeVerdict}>
          <SignalMark tone={signal.tone} />
          {t(signal.labelKey)}
        </span>
      )}
      {sparklineValues && sparklineValues.length >= 2 && (
        <div className='pt-1' aria-hidden='true'>
          <Sparkline
            values={sparklineValues}
            width={72}
            height={14}
            title={`${label} trend — last ${sparklineValues.length} FYs`}
          />
        </div>
      )}
    </button>
  );
}

/* ═══════════ Health Score Methodology Modal ═══════════ */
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

function HealthScoreModal({
  open,
  onClose,
  data,
}: {
  open: boolean;
  onClose: () => void;
  data: CountyComprehensive;
}) {
  const { t } = useLang();
  const modalRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab') {
        const focusable = modalRef.current?.querySelectorAll<HTMLElement>('button, a[href]');
        if (!focusable?.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('keydown', handleKey);
      previousFocus?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  const { financial_summary, budget, debt, audit } = data;
  const utilization = budget.utilization_rate;
  const healthScore = financial_summary.health_score;
  const grade = financial_summary.grade;
  const health = data.financial_health;

  // Determine which threshold is active
  const activeThreshold = financialHealthBand(healthScore);

  return (
    <div
      className='fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/50'
      onClick={onClose}>
      <motion.div
        ref={modalRef}
        role='dialog'
        aria-modal='true'
        aria-labelledby='county-health-modal-title'
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        transition={{ type: 'spring', damping: 25, stiffness: 300 }}
        onClick={(e) => e.stopPropagation()}
        className='bg-white dark:bg-surface-base rounded-2xl shadow-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto'>
        {/* Header */}
        <div className='bg-gov-dark px-6 py-5 rounded-t flex items-center justify-between'>
          <div>
            <h2 id='county-health-modal-title' className='text-lg font-bold text-white'>{t('county.healthmodal.title')}</h2>
            <p className='text-sm text-white/70 mt-0.5'>
              {data.name} {t('county.page.name_suffix')}
            </p>
          </div>
          <button
            ref={closeRef}
            aria-label={t('county.healthmodal.close')}
            onClick={onClose}
            className='text-white hover:text-white transition-colors min-w-11 min-h-11 flex items-center justify-center rounded-lg hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white'>
            <X size={20} />
          </button>
        </div>

        <div className='px-6 py-5 space-y-6'>
          {/* Score display */}
          <div className='text-center'>
            <div className='inline-flex items-center gap-3 bg-gray-50 dark:bg-surface-elevated rounded-xl px-6 py-4'>
              <span
                className={`text-4xl font-black ${activeThreshold?.badgeClass ?? 'bg-gray-500 text-white'} w-14 h-14 rounded-xl flex items-center justify-center`}>
                {grade ?? '—'}
              </span>
              <div className='text-left'>
                <div className='text-2xl font-bold text-gray-900 dark:text-neutral-text'>
                  {healthScore == null ? '—' : healthScore.toFixed(1)}
                  {healthScore != null && (
                    <span className='text-sm text-gray-500 dark:text-neutral-muted/80 font-normal'>
                      {' '}
                      / 100
                    </span>
                  )}
                </div>
                <div className='text-sm text-gray-500 dark:text-neutral-muted/80'>
                  {activeThreshold ? t(activeThreshold.labelKey) : 'Not assessed'}
                </div>
              </div>
            </div>
          </div>

          {/* How it's calculated */}
          <div>
            <h3 className='text-sm font-semibold text-gray-900 dark:text-neutral-text uppercase tracking-wide mb-3'>
              {t('county.healthmodal.how_calc')}
            </h3>
            <div className='bg-gray-50 dark:bg-surface-elevated rounded-xl p-4 space-y-3 text-sm text-gray-700 dark:text-neutral-muted'>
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
              <p className='text-xs text-gray-500 dark:text-neutral-muted/80 italic'>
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
                        <p className='text-xs text-gray-500 dark:text-neutral-muted/80 mt-1'>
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
                    : 'Not yet ingested',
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
                    className={`${th.badgeClass} font-bold w-8 h-8 rounded-lg flex items-center justify-center text-xs`}>
                    {th.grade}
                  </span>
                  <span className='text-gray-700 dark:text-neutral-muted flex-1'>
                    {t(th.labelKey)}
                  </span>
                  <span className='text-gray-400 dark:text-neutral-muted/80 text-xs'>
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
          <p className='text-xs text-gray-400 dark:text-neutral-muted/80 text-center'>
            {t('county.healthmodal.source_line')}
          </p>
        </div>
      </motion.div>
    </div>
  );
}

/* ═══════════ Data Sources Footer ═══════════ */
function SourcesFooter() {
  const { t } = useLang();
  const sources: Array<{ key: string; labelKey: TranslationKey; url: string }> = [
    {
      key: 'budget',
      labelKey: 'county.sources.budget',
      url: 'https://cob.go.ke/publications/county-budget-implementation-review-reports/',
    },
    {
      key: 'audit',
      labelKey: 'county.sources.audit',
      url: 'https://www.oagkenya.go.ke/county-government-audit-reports/',
    },
    {
      key: 'debt',
      labelKey: 'county.sources.debt',
      url: 'https://www.treasury.go.ke/county-governments/',
    },
    {
      key: 'population',
      labelKey: 'county.sources.population',
      url: 'https://www.knbs.or.ke/publications/',
    },
  ];

  return (
    <div className={styles.sourceLinks}>
      <span className='text-xs text-gray-400 dark:text-neutral-muted/80 uppercase tracking-wider font-semibold'>
        {t('county.sources.prefix')}
      </span>
      {sources.map((s) => (
        <a
          key={s.key}
          href={s.url}
          target='_blank'
          rel='noopener noreferrer'
          className='inline-flex min-w-11 items-center gap-1 text-xs text-gov-forest hover:underline dark:text-emerald-100'>
          {t(s.labelKey)}
          <ExternalLink size={9} />
        </a>
      ))}
    </div>
  );
}

/* ═══════════════════════════════════════════
   Main Page
   ═══════════════════════════════════════════ */
export default function CountyDetailClient() {
  const { lang, t } = useLang();
  const params = useParams();
  const searchParams = useSearchParams();
  useReconcileInitialQuery(searchParams.toString());
  const countyId = params.id as string;
  // Respect ?fy=... from the listing so the Health badge matches the column
  // the user clicked from. Fall back to the last reported FY.
  // Only an EXPLICIT ?fy= pins the period. Without one we send nothing and
  // let the backend choose, which it does from the data
  // (_latest_county_actuals_period_ids: newest period carrying real CoB BIRR
  // classification rows). This page used to default to
  // getLatestReportedFiscalYear() — a label computed from `new Date()` with no
  // reference to what exists — which overrode that choice and landed on the
  // equitable-share projection period. That is why /counties said Mombasa's
  // budget was KES 14.63B and this page said KES 9.42B, and why Nairobi's
  // pending bills differed 23-fold between the two (credibility audit F7).
  //
  // The API now refuses a fiscal_year it holds no county budget data for
  // (it used to skip the period filter and sum every period into one figure),
  // so a stale ?fy= bookmark would render "Failed to load county data" over a
  // county that loads perfectly well. An unservable year is dropped rather
  // than sent; the API then resolves the period and the hero labels it.
  const requestedYear = searchParams.get('fy') || undefined;
  const { data: fiscalYearsMeta } = useCountyFiscalYears();
  const fiscalYear = serviceableFiscalYear(requestedYear, fiscalYearsMeta);
  const { data, isLoading, error } = useCountyComprehensive(countyId, fiscalYear);
  // Prefetch accountability so the hero can show the grade immediately
  const { data: acctData } = useCountyAccountability(countyId);

  const requestedTab = searchParams.get('tab');
  const urlTab: Tab = TABS.find((id) => id === requestedTab) ?? 'overview';
  const [tab, setTab] = useState<Tab>(urlTab);
  const [focusedTab, setFocusedTab] = useState<Tab | null>(null);
  const hasDesktopRail = useSyncExternalStore(
    subscribeToDesktopRail,
    () => window.matchMedia(desktopRailQuery).matches,
    () => false
  );
  const tabsId = useId();
  const compactAnchorRef = useRef<HTMLDivElement>(null);
  const desktopAnchorRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const tabListRef = useRef<HTMLDivElement>(null);
  const tabButtons = useRef<Partial<Record<Tab, HTMLButtonElement>>>({});
  useEffect(() => setTab(urlTab), [urlTab]);

  const revealTab = useCallback((id: Tab) => {
    const scroller = hasDesktopRail ? railRef.current : tabListRef.current;
    const button = tabButtons.current[id];
    if (!scroller || !button) return;
    const bounds = scroller.getBoundingClientRect();
    const target = button.getBoundingClientRect();
    if (hasDesktopRail) {
      if (target.top < bounds.top) scroller.scrollTop += target.top - bounds.top;
      else if (target.bottom > bounds.bottom) scroller.scrollTop += target.bottom - bounds.bottom;
    } else if (target.left < bounds.left) scroller.scrollLeft += target.left - bounds.left;
    else if (target.right > bounds.right) scroller.scrollLeft += target.right - bounds.right;
  }, [hasDesktopRail]);
  const hasCounty = Boolean(data && !isLoading && !error);
  const viewedCountyName = hasCounty ? data?.name : undefined;
  useEffect(() => {
    if (countyId && viewedCountyName) rememberCounty(viewedCountyName);
  }, [countyId, viewedCountyName]);

  useEffect(() => {
    if (hasCounty) revealTab(tab);
  }, [hasCounty, lang, revealTab, tab]);

  function moveTabFocus(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    switch (event.key) {
      case hasDesktopRail ? 'ArrowUp' : 'ArrowLeft':
        next = (index + TABS.length - 1) % TABS.length;
        break;
      case hasDesktopRail ? 'ArrowDown' : 'ArrowRight':
        next = (index + 1) % TABS.length;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = TABS.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    tabButtons.current[TABS[next]]?.focus({ preventScroll: true });
  }
  const [showHealthModal, setShowHealthModal] = useState(false);
  const closeHealthModal = useCallback(() => setShowHealthModal(false), []);

  // Sync the active tab to the URL so reload / share-link / browser-back
  // all restore the user's place. `?tab=overview` is the default and is
  // omitted to keep the URL clean; any other tab is written as a query
  // param via Next's integrated History API, without adding a history entry.
  // The tab is client state; only `fy` is an input to the server page. A
  // router navigation here unnecessarily suspends on a new Flight stream and
  // can strand the resolved lazy tab when that stream loses its render retry.
  const handleTabChange = useCallback(
    (next: Tab) => {
      setTab(next);
      // Read the current URL so rapid selections preserve the latest query
      // state and hash, even before useSearchParams has observed the last one.
      const current = new URL(window.location.href);
      if (next === 'overview') {
        current.searchParams.delete('tab');
      } else {
        current.searchParams.set('tab', next);
      }
      window.history.replaceState(null, '', `${current.pathname}${current.search}${current.hash}`);

      // The sticky navigation can already be visible when the reader is
      // far down the page. Scroll to the start of the newly selected report.
      requestAnimationFrame(() => {
        const anchor = hasDesktopRail ? desktopAnchorRef.current : compactAnchorRef.current;
        anchor?.scrollIntoView({ block: 'start', behavior: 'instant' });
      });
    },
    [hasDesktopRail]
  );

  /* Loading */
  if (isLoading) {
    return <CountyDetailSkeleton />;
  }

  /* Error */
  if (isMissingCounty(error)) return <MissingPage countyId={countyId} />;
  if (error || !data) {
    const from = searchParams.get('from');
    const backHref = from === 'transparency' ? '/transparency' : '/counties';
    const backLabel =
      from === 'transparency'
        ? t('county.page.back_follow_money')
        : t('county.page.back_county_explorer');
    return (
      <div className={styles.detail}>
        <div className={styles.container}>
          <header className={styles.detailHeader}>
            <h1>{t('county.page.title_fallback')}</h1>
          </header>
          <div className={styles.pageState}>
            <ShieldAlert size={40} className='mx-auto text-red-400 mb-3' />
            <p className='text-red-600 mb-4'>{t('county.page.failed_load')}</p>
            <Link
              href={backHref}
              className='text-sm text-gov-forest dark:text-emerald-100 hover:underline'>
              &larr; {backLabel}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  /* Tab content */
  const TabContent = {
    overview: OverviewTab,
    money: MoneyFlowTab,
    budget: BudgetTab,
    audit: AuditTab,
    accountability: AccountabilityTab,
  }[tab];

  const fromParam = searchParams.get('from');
  // from=home-map is set by InteractiveKenyaMap's tooltip CTA. It
  // means "the user arrived here by clicking a county on the home
  // dashboard map" — render two explicit shortcuts (back to that
  // map, or jump to the all-counties explorer) instead of the single
  // SmartBackLink. Other from= values keep the existing single-link
  // behaviour.
  const fromHomeMap = fromParam === 'home-map';
  const topBackHref = fromParam === 'transparency' ? '/transparency' : '/counties';
  const topBackLabel =
    fromParam === 'transparency'
      ? t('county.page.follow_money_short')
      : t('county.page.all_counties_short');

  return (
    <>
      <div className={styles.detail}>
        <div className={styles.container}>
          <nav className={styles.backLinks} aria-label={t('county.page.all_counties_short')}>
            {fromHomeMap ? (
              <>
                <Link href='/#home-map'>
                  <ArrowLeft size={14} aria-hidden='true' />
                  {t('county.page.back_to_home_map')}
                </Link>
                <Link href='/counties'>
                  <Grid3x3 size={14} aria-hidden='true' />
                  {t('county.page.all_counties_short')}
                </Link>
              </>
            ) : (
              <SmartBackLink href={topBackHref}>
                <ArrowLeft size={14} aria-hidden='true' />
                {topBackLabel}
              </SmartBackLink>
            )}
          </nav>
          <div className={tabStyles.layout}>
            <div ref={desktopAnchorRef} className={`${tabStyles.anchor} ${tabStyles.desktopAnchor}`} aria-hidden='true' />
            <div ref={railRef} className={tabStyles.rail}>
              <header className={`${styles.detailHeader} ${tabStyles.header}`}>
                <div className={`${styles.detailIdentity} ${tabStyles.headerIdentity}`}>
                  <div>
                    <p className={`${styles.eyebrow} ${tabStyles.headerContext}`}>{t('county.hero.eyebrow')}</p>
                    <h1>
                      {data.name} {t('county.page.name_suffix')}
                    </h1>
                    <p className={`${styles.detailDescription} ${tabStyles.headerContext}`}>{t('county.page.subtitle')}</p>
                    <p className={styles.detailDescription}>
                      {[
                        data.demographics.population != null
                          ? `${fmtPop(data.demographics.population)} ${t('county.hero.residents')}`
                          : null,
                        data.economic_profile.economic_base
                          ? `${fmtLabel(data.economic_profile.economic_base)} ${t('county.hero.economy_suffix')}`
                          : null,
                        data.governor ? `${t('county.hero.governor_short')} ${data.governor}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    <p className={styles.detailYear} aria-hidden={!data.budget.fiscal_year || undefined}>
                      {data.budget.fiscal_year && (
                        <>
                          <Clock size={13} aria-hidden='true' />
                          {t('county.hero.fy_badge')} {data.budget.fiscal_year}
                        </>
                      )}
                    </p>
                  </div>
                  <div className={`${styles.detailActions} ${tabStyles.headerActions}`}>
                    <WatchButton
                      itemType='county'
                      itemId={countyId}
                      label={`${data.name} ${t('county.page.name_suffix')}`}
                    />
                    <PDFExportButton
                      compact
                      documentTitle={`${data.name} ${t('county.pdf.report_suffix')}`}
                    />
                    <div className={styles.detailGrades}>
                      <GradeBadge
                        scale='health'
                        grade={data.financial_summary.grade}
                        score={data.financial_summary.health_score}
                        label={t('county.grade.health')}
                        title={t('county.grade.health_tooltip')}
                        onClick={() => setShowHealthModal(true)}
                        sparklineValues={data.health_history?.map((h) => h.score)}
                      />
                      <GradeBadge
                        scale='audit'
                        grade={acctData?.accountability_grade ?? null}
                        score={
                          typeof acctData?.accountability_score === 'number'
                            ? acctData.accountability_score
                            : null
                        }
                        label={t('county.grade.audit')}
                        title={t('county.grade.audit_tooltip')}
                        onClick={() => {
                          handleTabChange('accountability');
                          tabButtons.current.accountability?.focus({ preventScroll: true });
                        }}
                        sparklineValues={acctData?.audit_severity_history?.map((h) => h.score)}
                      />
                    </div>
                  </div>
                </div>
                <div className={`${styles.detailMetrics} ${tabStyles.headerMetrics}`}>
                  {[
                    {
                      label: t('county.hero.kpi.budget'),
                      value: fmtKES(data.budget.total_allocated),
                      tone: 'neutral',
                    },
                    {
                      label: t('county.hero.kpi.execution'),
                      value: pct(data.budget.utilization_rate),
                      tone:
                        data.budget.utilization_rate == null
                          ? 'neutral'
                          : data.budget.utilization_rate >= 70
                            ? 'good'
                            : data.budget.utilization_rate >= 40
                              ? 'fair'
                              : 'low',
                    },
                    {
                      label: t('county.hero.kpi.total_debt'),
                      value: fmtKES(data.debt.total_debt),
                      tone: 'neutral',
                    },
                    {
                      label: t('county.hero.kpi.pending_bills'),
                      value: fmtKES(data.debt.pending_bills),
                      tone: 'neutral',
                    },
                    {
                      label: t('county.hero.kpi.audit_issues'),
                      value: hasIngestedAudit(data.audit) ? String(data.audit.findings_count) : '—',
                      tone: data.audit.findings_count > 0 ? 'low' : 'neutral',
                    },
                  ].map((kpi) => (
                    <div key={kpi.label}>
                      <strong data-tone={kpi.tone}>{kpi.value}</strong>
                      <p>{kpi.label}</p>
                    </div>
                  ))}
                </div>
              </header>
              <div ref={compactAnchorRef} className={`${tabStyles.anchor} ${tabStyles.compactAnchor}`} aria-hidden='true' />
              <div className={tabStyles.sticky}>
                <div className={tabStyles.identity}>
                  <span>{data.name} {t('county.page.name_suffix')}</span>
                  {data.budget.fiscal_year && (
                    <span className={tabStyles.period}>
                      FY{data.budget.fiscal_year.replace(/^FY\s*/i, '')}
                    </span>
                  )}
                </div>
                <div
                  ref={tabListRef}
                  role='tablist'
                  aria-orientation={hasDesktopRail ? 'vertical' : 'horizontal'}
                  aria-label={t('county.sections.label')}
                  className={tabStyles.list}
                  onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget)) setFocusedTab(null);
                  }}>
                  {TABS.map((id, index) => (
                    <button
                      key={id}
                      ref={(button) => { tabButtons.current[id] = button ?? undefined; }}
                      id={`${tabsId}-${id}-tab`}
                      type='button'
                      role='tab'
                      aria-selected={tab === id}
                      aria-controls={`${tabsId}-${id}-panel`}
                      tabIndex={(focusedTab ?? tab) === id ? 0 : -1}
                      onFocus={() => {
                        setFocusedTab(id);
                        if (hasDesktopRail) {
                          tabButtons.current[id]?.scrollIntoView({
                            block: 'nearest', inline: 'nearest', behavior: 'instant',
                          });
                        } else {
                          revealTab(id);
                        }
                      }}
                      onKeyDown={(event) => moveTabFocus(event, index)}
                      onClick={() => handleTabChange(id)}>
                      {COUNTY_TAB_LABELS[id][lang]}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            {TABS.map((id) => (
              <div
                key={id}
                id={`${tabsId}-${id}-panel`}
                role='tabpanel'
                aria-labelledby={`${tabsId}-${id}-tab`}
                hidden={tab !== id}
                tabIndex={tab === id ? 0 : undefined}
                className={`${styles.reportBody} ${tabStyles.panel}`}>
                {tab === id && (
                  <TabErrorBoundary key={`${countyId}:${tab}`} tab={tab}>
                    {tab === 'overview' ? <OverviewTab data={data} onOpenTab={(next) => {
                      handleTabChange(next);
                      tabButtons.current[next]?.focus({ preventScroll: true });
                    }} /> : tab === 'money'
                      ? <MoneyFlowTab data={data} onOpenAudit={() => handleTabChange('audit')} />
                      : <TabContent data={data} />}
                  </TabErrorBoundary>
                )}
              </div>
            ))}
          </div>
          <SourcesFooter />
        </div>
      </div>
      <HealthScoreModal
        open={showHealthModal}
        onClose={closeHealthModal}
        data={data}
      />
    </>
  );
}
