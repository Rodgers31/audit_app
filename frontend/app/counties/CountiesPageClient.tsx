'use client';

import FigureEvidence from '@/components/evidence/FigureEvidence';
import DataFreshnessBadge from '@/components/DataFreshnessBadge';
import ModelledDataNote from '@/components/ModelledDataNote';
import InfoTip from '@/components/InfoTip';
import { useLang } from '@/lib/i18n/LangProvider';
import type { TranslationKey } from '@/lib/i18n/messages';
import { COUNTY_EXPLORER_MESSAGES } from '@/lib/i18n/messages/countyExplorer';
import {
  compareByPublishedFigure,
  countyBudget,
  countyDebt,
  countyPopulation,
  sumPublished,
} from '@/lib/countyFigures';
import { COUNTY_SPENDING_TARGET } from '@/components/transparency/moneyFlowPresentation';
import {
  ANNUAL_SPENDING_BANDS,
  formatSpendingRate,
  hasAnnualSpendingTarget,
  publishedSpendingRate,
  spendingBand,
  type SpendingBand,
} from '@/lib/counties/spendingRate';
import { COUNTY_CENSUS_YEAR, loadCountyCensus, publishedBudgetPerPerson } from '@/lib/counties/budgetPerPerson';
import { useQuery } from '@tanstack/react-query';
import {
  PerPersonLegend,
  PerPersonSummary,
  formatPerPerson,
  perPersonTone,
  type PerPersonMeasure,
} from './CountyPerPerson';
import { countyUnpaidBills, formatUnpaidBills, unpaidBillsTone, type UnpaidBillsMeasure } from '@/lib/counties/explorerUnpaidBills';
import {
  auditStanding, auditStandingGrade, auditStandingLabel, CountyAuditLegend, CountyAuditScope,
  CountyAuditStandingSummary, useCountyAuditComparison, type CountyAuditMeasure,
} from './CountyAuditRecord';
import { UnpaidBillsDate, UnpaidBillsLegend, UnpaidBillsSummary } from './CountyUnpaidBills';
import unpaidBillsStyles from './CountyExplorerUnpaidBills.module.css';
import { countyDebtRatio } from '@/components/map/MapUtilities';
import { useCounties, useCountyFiscalYears } from '@/lib/react-query';
import { resolveExplorerYear } from '@/lib/utils';
import { County } from '@/types';
import {
  AlertTriangle,
  ArrowUpRight,
  ArrowUpDown,
  ChevronDown,
  Download,
  Filter,
  Search,
  TrendingUp,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import React, {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import InfoSheet from '@/components/ui/InfoSheet';
import MobileCountyRanking, { countyRecordHref, type CountySortField } from './MobileCountyRanking';
import styles from './CountyExperience.module.css';
import desktopStyles from './CountyExplorerDesktop.module.css';
import { useCountyExplorerDesktop, type CountyExplorerSelection } from './CountyExplorerDesktop';
import { AuditStatusSignal } from './CountySignals';
import YourCountyPin from './YourCountyPin';
import { yourCountySpendingRate } from './yourCountySpendingRate';
import { FINANCIAL_HEALTH_BANDS, financialHealthBand } from '@/lib/counties/financialHealth';
import { getCountyRegion, normalizeCountyName } from '@/lib/counties/regions';

/* ══════════════════════════════════════════════════════════════════════════════
   HELPERS
   ══════════════════════════════════════════════════════════════════════════════ */

function fmtKES(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(0)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(0)}K`;
  return n.toLocaleString();
}
/**
 * Figures whose absence must not be ranked. Ordering only — publishes nothing.
 */
const RANKED_FIGURE: Partial<Record<SortField, (c: County) => number | undefined>> = {
  budget: countyBudget,
  debt: countyDebt,
  population: countyPopulation,
};

/** Em dash for a figure the API withheld. A real 0 still renders as "0". */
function fmtKESorDash(n: number | null | undefined): string {
  return n == null ? '—' : fmtKES(n);
}
function fmtPop(n: number | null | undefined): string {
  // Null for a county with no KNBS census row. `String(null)` printed the
  // word "null" at the reader; the 0 the API used to send printed "0",
  // which is worse — it reads as a count.
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(0)}K`;
  return String(n);
}

function getGrade(score: number | null | undefined) {
  const band = financialHealthBand(score);
  return band
    ? { letter: band.grade, cls: band.badgeClass }
    : { letter: '—', cls: 'bg-gray-200 text-gray-600' };
}

function rankedHealthScore(county: County): number | undefined {
  const score = county.financial_health_score;
  return typeof score === 'number' && financialHealthBand(score) ? score : undefined;
}

const AUDIT_STATUS_CFG: Record<
  string,
  {
    label: string;
    labelKey: TranslationKey;
  }
> = {
  clean: {
    label: 'Clean',
    labelKey: 'counties.audit_status.clean',
  },
  qualified: {
    label: 'Qualified',
    labelKey: 'counties.audit_status.qualified',
  },
  adverse: {
    label: 'Adverse',
    labelKey: 'counties.audit_status.adverse',
  },
  disclaimer: {
    label: 'Disclaimer',
    labelKey: 'counties.audit_status.disclaimer',
  },
  pending: {
    label: 'Pending',
    labelKey: 'counties.audit_status.pending',
  },
};

type SortField = CountySortField;
type SortDir = 'asc' | 'desc';

/**
 * The sort column and its direction, held as one value.
 *
 * They used to be two `useState`s, which left no single place to decide both:
 * picking a direction meant calling `setSortDir` from inside the
 * `setSortField` updater. React treats updaters as pure and may call them more
 * than once — StrictMode does so deliberately — so the nested toggle ran twice
 * per click and cancelled itself, and the column headers did nothing in
 * development. One state means one updater, computing the pair from the pair.
 */
type SortState = { field: SortField; dir: SortDir };

const defaultSort: SortState = { field: 'utilization', dir: 'desc' };

/** Which way a column opens when it first takes over the sort. */
function initialDir(field: SortField): SortDir {
  // Names read A → Z; every other column leads with its interesting end.
  return field === 'name' ? 'asc' : 'desc';
}


function KPICards({ counties }: { counties: County[] }) {
  const { t } = useLang();
  const stats = useMemo(() => {
    // Totals cover only the counties that published a figure. Summing an
    // absent one as 0 yields a total that looks complete and is silently
    // short — see lib/countyFigures.ts.
    const totalBudget = sumPublished(counties, countyBudget);
    const totalDebt = sumPublished(counties, countyDebt);
    // Average only across counties that actually reported execution — otherwise
    // the mean gets diluted by zeros and makes every year look underperforming.
    // eslint-disable-next-line local/no-zero-fallback-on-published-figure -- comparison, not a published figure: this predicate SELECTS the reporters
    const execReporters = counties.filter((c) => (c.budgetUtilization ?? 0) > 0);
    const avgExec =
      execReporters.length > 0
        ? // eslint-disable-next-line local/no-zero-fallback-on-published-figure -- guarded: execReporters is filtered to > 0 above, so no zero is summed
          execReporters.reduce((s, c) => s + (c.budgetUtilization ?? 0), 0) / execReporters.length
        : null;
    const auditCounts = { clean: 0, qualified: 0, adverse: 0 };
    counties.forEach((c) => {
      const st = c.auditStatus ?? 'pending';
      if (st in auditCounts) auditCounts[st as keyof typeof auditCounts]++;
    });
    const totalAudits = auditCounts.clean + auditCounts.qualified + auditCounts.adverse;
    // Only counties that published a debt figure can be ranked by it; an
    // absent figure is not a small one.
    const byDebt = counties
      .filter((c) => countyDebt(c) != null)
      .sort((a, b) => (countyDebt(b) as number) - (countyDebt(a) as number))
      .slice(0, 3);
    return {
      totalBudget,
      totalDebt,
      avgExec,
      auditCounts,
      totalAudits,
      byDebt,
    };
  }, [counties]);

  const donutData = [
    {
      name: t('counties.audit_status.clean'),
      value: stats.auditCounts.clean,
      color: '#42765d',
    },
    {
      name: t('counties.audit_status.qualified'),
      value: stats.auditCounts.qualified,
      color: '#ad8346',
    },
    {
      name: t('counties.audit_status.adverse'),
      value: stats.auditCounts.adverse,
      color: '#a85d53',
    },
  ];

  return (
    <div className={styles.summaryStrip}>
      {/* Card 1: Total Budget */}
      <Link href='/budget' className={styles.summaryMetric}>
        <div className='min-w-0'>
          <div className='text-xs font-medium text-gray-500 dark:text-neutral-muted/80 mb-1'>
            {t('counties.kpi.total_budget')}
          </div>
          <div className='text-2xl font-bold text-gray-900 dark:text-neutral-text tracking-tight'>
            {fmtKESorDash(stats.totalBudget.total)}
          </div>
          <div className='text-[11px] text-gray-500 dark:text-neutral-muted/80 font-medium mt-0.5'>
            {t('counties.kpi.across_counties').replace('{n}', String(stats.totalBudget.reported))}
          </div>
        </div>
      </Link>

      {/* Card 2: Total Debt */}
      <Link href='/budget?tab=debt' className={styles.summaryMetric}>
        <div className='min-w-0'>
          <div className='text-xs font-medium text-gray-500 dark:text-neutral-muted/80 mb-1'>
            {t('counties.kpi.total_debt')}
          </div>
          <div className='text-2xl font-bold text-gray-900 dark:text-neutral-text tracking-tight'>
            {fmtKESorDash(stats.totalDebt.total)}
          </div>
          <div className='text-[11px] text-gray-500 dark:text-neutral-muted/80 font-medium mt-0.5'>
            {t('counties.kpi.pending_bills_loans')}
          </div>
        </div>
      </Link>

      {/* Card 3: Avg. Execution Rate */}
      <div className={styles.summaryMetric}>
        <div className='min-w-0'>
          <div className='text-xs font-medium text-gray-500 dark:text-neutral-muted/80 mb-1'>
            {t('counties.kpi.avg_execution_rate')} <InfoTip term='budget-execution' size={11} />
          </div>
          {stats.avgExec != null ? (
            <>
              <div className='text-2xl font-bold text-gray-900 dark:text-neutral-text tracking-tight'>
                {stats.avgExec.toFixed(0)}%
              </div>
              <div className='text-[11px] text-gray-500 dark:text-neutral-muted/80 mt-0.5'>
                {t('counties.kpi.target_70')}
              </div>
            </>
          ) : (
            <>
              <div className='text-2xl font-bold text-gray-400 dark:text-neutral-muted/80 tracking-tight'>
                —
              </div>
              <div className='text-[11px] text-gray-500 dark:text-neutral-muted/80 mt-0.5'>
                {t('counties.kpi.not_reported')}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Card 4: Audit Summary */}
      <div className={styles.summaryMetric}>
        <div className='text-xs font-medium text-gray-500 dark:text-neutral-muted/80 mb-2'>
          {t('counties.kpi.audit_summary')}
        </div>
        {stats.totalAudits > 0 ? (
          <div className='flex flex-wrap items-center gap-3'>
            <div className='w-14 h-14 flex-shrink-0' aria-hidden='true'>
              <ResponsiveContainer width='100%' height='100%'>
                <PieChart accessibilityLayer={false}>
                  <Pie
                    data={donutData}
                    dataKey='value'
                    cx='50%'
                    cy='50%'
                    innerRadius={16}
                    outerRadius={26}
                    rootTabIndex={-1}
                    isAnimationActive={false}
                    strokeWidth={0}>
                    {donutData.map((d, i) => (
                      <Cell key={i} fill={d.color} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className='space-y-1'>
              {donutData.map((d) => (
                <div key={d.name} className='flex items-center gap-1.5 text-xs'>
                  <div className='w-2 h-2 rounded-full' style={{ background: d.color }} />
                  <span className='text-gray-600 dark:text-neutral-muted'>{d.name}</span>
                  <span className='font-semibold text-gray-800 dark:text-neutral-text'>
                    {d.value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className='flex items-center h-14 text-xs text-gray-400 dark:text-neutral-muted/80'>
            {t('counties.kpi.no_audits_year')}
          </div>
        )}
        <p className='mt-2 text-[11px] leading-snug text-gray-400 dark:text-neutral-muted/80 italic'>
          {t('counties.kpi.audit_status_derived')}
        </p>
      </div>

      {/* Card 5: High Debt Counties */}
      <div className={styles.summaryMetric}>
        <div className='text-xs font-medium text-gray-500 dark:text-neutral-muted/80 mb-2'>
          {t('counties.kpi.high_debt_counties')}
        </div>
        <div className='space-y-2'>
          {stats.byDebt.length === 0 && (
            <p className='text-xs text-neutral-muted'>{t('counties.kpi.not_reported')}</p>
          )}
          {stats.byDebt.map((c, i) => {
            const debt = countyDebt(c);
            const budget = countyBudget(c);
            const topDebt = countyDebt(stats.byDebt[0]);
            const auditCfg = AUDIT_STATUS_CFG[c.auditStatus ?? 'pending'];
            return (
              <Link
                key={c.id}
                href={`/counties/${c.id}?tab=budget`}
                className='flex items-center gap-2 hover:bg-white/40 dark:bg-surface-elevated -mx-1 px-1 py-0.5 rounded-lg transition-colors'>
                <span className='text-[11px] font-bold text-gray-400 dark:text-neutral-muted/80 w-3'>
                  {i + 1}
                </span>
                <div className='flex-1 min-w-0'>
                  <div className='flex items-center justify-between'>
                    <span className='text-xs font-semibold text-gray-800 dark:text-neutral-text truncate'>
                      {c.name}
                    </span>
                    <AuditStatusSignal status={c.auditStatus} label={t(auditCfg.labelKey)} />
                  </div>
                  <div className='flex items-center gap-2 mt-0.5'>
                    <span className='text-[11px] text-gray-600 dark:text-neutral-muted tabular-nums'>
                      {fmtKESorDash(debt)}
                    </span>
                    <span className='text-[11px] text-gray-400 dark:text-neutral-muted/80 tabular-nums'>
                      {fmtKESorDash(budget)}
                    </span>
                  </div>
                  <div className='h-1 bg-gray-100 dark:bg-surface-elevated rounded-full mt-1 overflow-hidden'>
                    <div
                      className='h-full bg-red-400 rounded-full'
                      style={{
                        width:
                          debt != null && topDebt != null && topDebt > 0
                            ? `${Math.min((debt / topDebt) * 100, 100)}%`
                            : '0%',
                      }}
                    />
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════════════
   FILTERS SIDEBAR
   ══════════════════════════════════════════════════════════════════════════════ */

interface FilterState {
  search: string;
  region: string;
  grades: string[];
  auditStatuses: string[];
  spendingRange: [number, number];
  sortBy: string;
}

const defaultFilters: FilterState = {
  search: '',
  region: 'all',
  grades: [],
  auditStatuses: [],
  spendingRange: [0, 150],
  sortBy: `${defaultSort.field}-${defaultSort.dir}`,
};

function FiltersSidebar({
  counties,
  fiscalYear,
  filters,
  setFilters,
  collapsed,
  setCollapsed,
  onApply,
  onReset,
  hideSort,
}: {
  counties: County[];
  fiscalYear?: string;
  filters: FilterState;
  setFilters: React.Dispatch<React.SetStateAction<FilterState>>;
  collapsed: boolean;
  setCollapsed: (v: boolean) => void;
  onApply: () => void;
  onReset: () => void;
  hideSort: boolean;
}) {
  const { t } = useLang();

  const toggleGrade = (g: string) => {
    setFilters((f) => ({
      ...f,
      grades: f.grades.includes(g) ? f.grades.filter((x) => x !== g) : [...f.grades, g],
    }));
  };

  const toggleAudit = (status: string) => {
    setFilters((f) => ({
      ...f,
      auditStatuses: f.auditStatuses.includes(status)
        ? f.auditStatuses.filter((x) => x !== status)
        : [...f.auditStatuses, status],
    }));
  };

  return (
    <section className={styles.filters} aria-label={t('counties.filters.title')}>
      <div className={styles.filterToolbar}>
        <div className={styles.searchAndPin}>
          <label className={styles.searchField}>
            <span>{t('counties.filters.search_county')}</span>
            <div>
              <Search size={17} aria-hidden='true' />
              <input
                type='search'
                value={filters.search}
                onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
                placeholder={t('counties.filters.type_to_search')}
              />
            </div>
          </label>
          <YourCountyPin counties={counties} fiscalYear={fiscalYear} spendingRate={yourCountySpendingRate} />
        </div>
        <label className={styles.selectField}>
          <span>{t('counties.filter.region')}</span>
          <select
            value={filters.region}
            onChange={(e) => setFilters((f) => ({ ...f, region: e.target.value }))}>
            <option value='all'>{t('counties.filters.all_regions')}</option>
            {(
              [
                'central',
                'coast',
                'eastern',
                'nairobi',
                'north-eastern',
                'nyanza',
                'rift-valley',
                'western',
              ] as const
            ).map((r) => (
              <option key={r} value={r}>
                {t(`counties.region.${r.replace(/-/g, '_')}` as TranslationKey)}
              </option>
            ))}
          </select>
        </label>
        <button
          className={styles.filterToggle}
          onClick={() => setCollapsed(!collapsed)}
          aria-expanded={!collapsed}
          aria-controls='county-filter-options'>
          <Filter size={16} aria-hidden='true' />
          {t('counties.filters.title')}
          <ChevronDown size={14} aria-hidden='true' />
        </button>
      </div>
      {!collapsed && (
        <div id='county-filter-options' className={styles.filterOptions}>
          <fieldset>
            <legend>{t('counties.filters.grade')}</legend>
            <div className={styles.gradeChoices}>
              {FINANCIAL_HEALTH_BANDS.map(({ grade: g }) => (
                <button
                  key={g}
                  aria-pressed={filters.grades.includes(g)}
                  onClick={() => toggleGrade(g)}>
                  {g}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>
              {t('counties.filters.audit_status')} <InfoTip term='audit-clean' size={11} />
            </legend>
            <div className={styles.auditChoices}>
              {(['clean', 'qualified', 'adverse'] as const).map((status) => (
                <label key={status}>
                  <input
                    type='checkbox'
                    checked={filters.auditStatuses.includes(status)}
                    onChange={() => toggleAudit(status)}
                  />
                  {t(AUDIT_STATUS_CFG[status].labelKey)}
                </label>
              ))}
            </div>
          </fieldset>
          <label className={styles.rangeField}>
            <span>{t('counties.filters.spending_range')}</span>
            <input
              type='range'
              min={0}
              max={150}
              value={filters.spendingRange[1]}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  spendingRange: [0, Number(e.target.value)],
                }))
              }
            />
            <span>KES 0B — {filters.spendingRange[1]}B+</span>
          </label>
          {!hideSort && (
            <label className={styles.selectField}>
              <span>{t('counties.filter.sort')}</span>
              <select
                value={filters.sortBy}
                onChange={(e) => setFilters((f) => ({ ...f, sortBy: e.target.value }))}>
                {(
                  [
                    'budget-desc',
                    'budget-asc',
                    'debt-desc',
                    'population-desc',
                    'population-asc',
                    'health-desc',
                    'utilization-desc',
                  ] as const
                ).map((value, i) => (
                  <option key={value} value={value}>
                    {t(
                      [
                        'counties.sort.budget_high_low',
                        'counties.sort.budget_low_high',
                        'counties.sort.debt_high_low',
                        'counties.sort.population_high_low',
                        'counties.sort.population_low_high',
                        'counties.sort.grade_best_worst',
                        'counties.sort.execution_high_low',
                      ][i] as TranslationKey
                    )}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className={styles.filterActions}>
            <button onClick={onApply}>{t('counties.filters.apply')}</button>
            <button onClick={onReset}>{t('counties.filters.reset')}</button>
          </div>
        </div>
      )}
    </section>
  );
}

/* ══════════════════════════════════════════════════════════════════════════════
   KENYA CHOROPLETH MAP — Real county boundaries colored by grade
   ══════════════════════════════════════════════════════════════════════════════ */

import { KENYA_COUNTY_PATHS } from '@/data/kenya-county-paths';

function SpendingStatus({ band }: { band: SpendingBand }) {
  const { t } = useLang();
  return <span>{t(`counties.spending.${band}`)}</span>;
}

function SpendingSummary({ rate, fiscalYear }: { rate?: number; fiscalYear?: string }) {
  const { t } = useLang();
  const band = spendingBand(rate, fiscalYear);
  return (
    <dl className={styles.spendingSummary}>
      <div>
        <dt>{t('counties.spending.measure')}{fiscalYear && ` · ${fiscalYear}`}</dt>
        <dd data-spending-band={band}>
          {rate != null && <strong>{formatSpendingRate(rate)} </strong>}
          <SpendingStatus band={band} />
        </dd>
      </div>
    </dl>
  );
}

function CountyPerformanceMap({
  counties,
  allCounties,
  readSpendingRate,
  perPerson,
  unpaidBills,
  auditRecord,
  selectedRegion,
  fiscalYear,
  desktopSelection,
}: {
  counties: County[]; // filtered counties (for highlight)
  allCounties: County[]; // all counties (always render all polygons)
  readSpendingRate: (county: County) => number | undefined;
  selectedRegion: string;
  perPerson?: PerPersonMeasure;
  unpaidBills?: UnpaidBillsMeasure;
  auditRecord?: CountyAuditMeasure;
  fiscalYear?: string;
  desktopSelection?: CountyExplorerSelection;
}) {
  const { lang, t } = useLang();
  const router = useRouter();
  const [activeCounty, setActiveCounty] = useState<{
    id: County['id'];
    selected: boolean;
  } | null>(null);
  const pointerType = useRef<string | null>(null);
  const sheetRef = useRef<HTMLDialogElement>(null);
  const [sheetCountyId, setSheetCountyId] = useState<County['id'] | null>(null);
  const sheetCounty = counties.find((county) => county.id === sheetCountyId);
  useEffect(() => {
    const sheet = sheetRef.current;
    if (sheetCounty && sheet && !sheet.open) sheet.showModal();
    if (!sheetCounty && sheet?.open) sheet.close();
  }, [sheetCounty]);

  const mapTitle = t(auditRecord ? 'counties.audit_record.map_title' : unpaidBills ? 'counties.unpaid_bills.map_title'
    : perPerson ? 'counties.per_person.map_title' : 'counties.spending.map_title');
  const annualTarget = hasAnnualSpendingTarget(fiscalYear);
  const legendBands: SpendingBand[] = annualTarget
    ? [...ANNUAL_SPENDING_BANDS, 'unavailable']
    : ['reported', 'unavailable'];

  // Hover and focus preview a county. Keep the outline when a reader selects it.
  const previewCounty = (id: County['id']) =>
    setActiveCounty((current) => (current?.id === id ? current : { id, selected: false }));
  const selectCounty = (id: County['id']) => setActiveCounty({ id, selected: true });

  // Build lookup for ALL counties (so all polygons get colored)
  const allLookup = useMemo(() => {
    const map = new Map<string, County>();
    allCounties.forEach((c) => {
      map.set(normalizeCountyName(c.name), c);
    });
    return map;
  }, [allCounties]);

  // Build set of filtered county names (for highlight control)
  const filteredNames = useMemo(() => {
    const set = new Set<string>();
    counties.forEach((c) => set.add(normalizeCountyName(c.name)));
    return set;
  }, [counties]);

  // Compute region bounding box for zoom
  const regionViewBox = useMemo(() => {
    if (selectedRegion === 'all') return '0 0 360 400';
    // find county paths that belong to this region
    const regionPaths = KENYA_COUNTY_PATHS.filter((cp) => {
      const county = allLookup.get(normalizeCountyName(cp.name));
      return county ? getCountyRegion(county.name) === selectedRegion : false;
    });
    if (regionPaths.length === 0) return '0 0 360 400';
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    regionPaths.forEach((cp) => {
      // Extract coordinates from path data
      const nums = cp.path.match(/[\d.]+/g);
      if (!nums) return;
      for (let i = 0; i < nums.length - 1; i += 2) {
        const x = parseFloat(nums[i]);
        const y = parseFloat(nums[i + 1]);
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    });
    // Add padding
    const pad = 20;
    minX = Math.max(0, minX - pad);
    minY = Math.max(0, minY - pad);
    maxX = Math.min(360, maxX + pad);
    maxY = Math.min(400, maxY + pad);
    return `${minX} ${minY} ${maxX - minX} ${maxY - minY}`;
  }, [selectedRegion, allLookup]);

  // Resolve from the current period and filters; never retain a previous year's figures.
  const inspectedId = desktopSelection?.selectedId ?? activeCounty?.id;
  const inspected = counties.find((county) => county.id === inspectedId) ?? counties[0] ?? null;
  const countyHref = (county: County) =>
    `/counties/${county.id}${fiscalYear ? `?fy=${encodeURIComponent(fiscalYear)}` : ''}`;
  const renderSummary = (county: County) => {
    if (auditRecord) return <CountyAuditStandingSummary standing={auditStanding(auditRecord, county)} />;
    if (unpaidBills) return <UnpaidBillsSummary measure={unpaidBills} countyId={county.id} />;
    return perPerson
      ? <PerPersonSummary amount={perPerson.amounts.get(county.id)} fiscalYear={fiscalYear} />
      : <SpendingSummary rate={readSpendingRate(county)} fiscalYear={fiscalYear} />;
  };
  const measure = inspected && renderSummary(inspected);
  return (
    <section
      className={desktopSelection ? desktopStyles.detailPane : styles.spendingMap}
      aria-labelledby='county-map-title'>
      {desktopSelection && inspected && (
        <header className={desktopStyles.detailHeader}>
          <p>{t('counties.desktop.selected')}</p>
          <h2>{t('counties.desktop.county_name').replace('{county}', inspected.name.replace(/\s+County$/i, ''))}</h2>
        </header>
      )}
      <header className={styles.sectionHeading}>
        {desktopSelection
          ? <h3 id='county-map-title' className={desktopStyles.mapTitle}>{mapTitle}</h3>
          : <h2 id='county-map-title'>{mapTitle}</h2>}
        <span>{unpaidBills ? <UnpaidBillsDate asAt={unpaidBills.asAt} /> : fiscalYear}</span>
      </header>
      {auditRecord ? <CountyAuditLegend /> : unpaidBills ? <UnpaidBillsLegend measure={unpaidBills} /> : perPerson ? <PerPersonLegend measure={perPerson} /> : (
        <ul className={styles.mapLegend} aria-label={t('counties.spending.legend')}>
          {legendBands.map((band) => (
            <li key={band} data-spending-band={band}>
              <i aria-hidden='true' />
              <SpendingStatus band={band} />
            </li>
          ))}
        </ul>
      )}
      <div className={desktopSelection ? `${styles.mapCanvas} ${desktopStyles.mapCanvas}` : styles.mapCanvas}>
        <svg
          viewBox={regionViewBox}
          className={styles.mapSvg}
          aria-label={mapTitle}
          onPointerDown={(event) => {
            pointerType.current = event.pointerType;
          }}
          onPointerCancel={() => {
            pointerType.current = null;
          }}>
          {KENYA_COUNTY_PATHS.map((cp) => {
            const county = allLookup.get(normalizeCountyName(cp.name));
            const rate = county ? readSpendingRate(county) : undefined;
            const band = spendingBand(rate, fiscalYear);
            const standing = county && auditStanding(auditRecord, county);
            const amount = county && (unpaidBills ?? perPerson)?.amounts.get(county.id)?.value;
            const amountMeasureLabel = unpaidBills ? t('counties.unpaid_bills.measure') : t('counties.per_person.measure');
            const amountLabel = unpaidBills
              ? amount == null ? t('counties.unpaid_bills.unavailable') : formatUnpaidBills(amount)
              : amount == null ? t('counties.per_person.unavailable') : formatPerPerson(amount);
            const dimmed = !filteredNames.has(normalizeCountyName(cp.name));
            const interactive = county != null && !dimmed;
            const selected = interactive && (desktopSelection
              ? inspected?.id === county.id
              : activeCounty?.id === county.id && activeCounty.selected);
            return (
              <path
                key={cp.name}
                d={cp.path}
                fill={unpaidBills ? 'var(--unpaid-bills-fill)' : perPerson ? 'var(--county-per-person-fill)' : 'var(--county-spending-fill)'}
                stroke='var(--county-map-boundary)'
                strokeWidth={0.7}
                opacity={dimmed ? 0.2 : 1}
                role={interactive ? (desktopSelection ? 'button' : 'link') : undefined}
                tabIndex={interactive ? 0 : undefined}
                data-spending-band={auditRecord || unpaidBills || perPerson ? undefined : band}
                data-audit-grade={auditRecord ? auditStandingGrade(standing) : undefined}
                data-unpaid-bills-tone={unpaidBills ? unpaidBillsTone(amount, unpaidBills.maximum) : undefined}
                data-per-person-tone={perPerson ? perPersonTone(amount, perPerson.maximum) : undefined}
                aria-controls={interactive ? 'county-map-readout' : undefined}
                aria-hidden={interactive ? undefined : true}
                aria-current={!desktopSelection && selected ? 'true' : undefined}
                aria-pressed={interactive && desktopSelection ? Boolean(selected) : undefined}
                aria-label={
                  interactive
                    ? auditRecord
                      ? [county.name, t('counties.audit_record.measure'),
                          auditStandingLabel(standing, t('counties.audit_record.unranked'))].join(', ')
                      : unpaidBills || perPerson
                      ? [county.name, amountMeasureLabel, amountLabel].join(', ')
                      : [county.name, t('counties.spending.measure'),
                          rate == null ? null : formatSpendingRate(rate),
                          t(`counties.spending.${band}`)].filter(Boolean).join(', ')
                    : undefined
                }
                onClick={(event) => {
                  const input = pointerType.current;
                  pointerType.current = null;
                  if (!interactive) return;
                  if (desktopSelection) {
                    desktopSelection.onSelect(county.id);
                    return;
                  }
                  const touchOrCoarse =
                    event.detail > 0 &&
                    (input === 'touch' ||
                      (input !== 'mouse' && window.matchMedia('(pointer: coarse)').matches));
                  if (touchOrCoarse) {
                    event.currentTarget.focus();
                    selectCounty(county.id);
                    setSheetCountyId(county.id);
                  } else {
                    router.push(countyHref(county));
                  }
                }}
                onKeyDown={(event) => {
                  if (!interactive || (event.key !== 'Enter' && event.key !== ' ')) return;
                  event.preventDefault();
                  if (desktopSelection) desktopSelection.onSelect(county.id);
                  else if (event.key === 'Enter') router.push(countyHref(county));
                  else selectCounty(county.id);
                }}
                onFocus={() => {
                  if (interactive && !desktopSelection) previewCounty(county.id);
                }}
                onPointerEnter={(event) => {
                  if (interactive && !desktopSelection && event.pointerType === 'mouse') previewCounty(county.id);
                }}>
                <title>{county?.name ?? cp.name}</title>
              </path>
            );
          })}
        </svg>
      </div>
      <div
        id='county-map-readout'
        className={desktopSelection ? `${styles.mapReadout} ${desktopStyles.detailReadout}` : styles.mapReadout}
        aria-live='polite'
        aria-atomic='true'>
        {inspected && (
          <>
            {desktopSelection && measure}
            <Link href={countyHref(inspected)}>
              {COUNTY_EXPLORER_MESSAGES['counties.map.open'][lang].replace('{county}', inspected.name)}
              <span aria-hidden='true'>↗</span>
            </Link>
            {!desktopSelection && measure}
          </>
        )}
      </div>
      {desktopSelection && !perPerson && !unpaidBills && inspected && (
        <FigureEvidence
          label={`${inspected.name} budget`}
          labelKey='evidence.label.county_budget_named'
          labelValues={{ name: inspected.name }}
          rows={inspected.figureQualifications?.budget_lines}
          table='budget_lines'
        />
      )}
      <dialog
        ref={sheetRef}
        className={styles.mapSheet}
        aria-labelledby='county-map-sheet-title'
        onClose={() => setSheetCountyId(null)}>
        {sheetCounty && (
          <>
            <header>
              <h3 id='county-map-sheet-title'>{sheetCounty.name}</h3>
              <form method='dialog'>
                <button type='submit' aria-label={t('foundation.close')} autoFocus>
                  <X size={20} aria-hidden='true' />
                </button>
              </form>
            </header>
            {renderSummary(sheetCounty)}
            <Link href={countyHref(sheetCounty)}>
              {COUNTY_EXPLORER_MESSAGES['counties.map.open'][lang].replace('{county}', sheetCounty.name)}
              <span aria-hidden='true'>↗</span>
            </Link>
          </>
        )}
      </dialog>
    </section>
  );
}

/* ══════════════════════════════════════════════════════════════════════════════
   COUNTY INSIGHTS PANEL — replaces separate Top Performers / High Debt
   Shows best & worst performers (no overlap) + region summary stats
   ══════════════════════════════════════════════════════════════════════════════ */

function CountyInsightsPanel({ counties }: { counties: County[] }) {
  const { t } = useLang();

  const { best, worst, stats } = useMemo(() => {
    // Only assessed counties can be described as best or needing attention.
    const sorted = counties.filter((c) => rankedHealthScore(c) != null).sort((a, b) =>
      compareByPublishedFigure(a, b, rankedHealthScore, 'desc')
    );
    const scoredCount = sorted.length;
    // Take top 3 and bottom 3 without overlap.
    const takeTop = Math.min(3, Math.ceil(scoredCount / 2));
    const takeBottom = Math.min(3, scoredCount - takeTop);
    const bestList = sorted.slice(0, takeTop);
    const worstList = takeBottom > 0 ? sorted.slice(scoredCount - takeBottom).reverse() : [];

    const totalBudget = sumPublished(counties, countyBudget);
    const totalDebt = sumPublished(counties, countyDebt);
    // Average only across counties that actually reported execution — a
    // non-reporter is not a county that executed 0% of its budget.
    const utilReporters = counties.filter((c) => c.budgetUtilization != null);
    const avgUtil =
      utilReporters.length > 0
        ? utilReporters.reduce((s, c) => s + (c.budgetUtilization as number), 0) /
          utilReporters.length
        : null;
    // Same rule as avgUtil above: a county with no score is not a county
    // that scored zero.
    const healthReporters = counties.filter((c) => financialHealthBand(c.financial_health_score));
    const avgHealth =
      healthReporters.length > 0
        ? healthReporters.reduce((s, c) => s + (c.financial_health_score as number), 0) /
          healthReporters.length
        : null;

    return {
      best: bestList,
      worst: worstList,
      stats: { totalBudget, totalDebt, avgUtil, avgHealth, count: counties.length },
    };
  }, [counties]);

  if (counties.length === 0) {
    return <div className={styles.insights}>{t('counties.insights.no_match')}</div>;
  }

  // The backend rounds individual health scores to one decimal before grading.
  // Grade the displayed one-decimal regional mean by the same convention.
  const displayedAvgHealth =
    stats.avgHealth == null ? null : Math.round((stats.avgHealth + Number.EPSILON) * 10) / 10;
  const avgHealthGrade = getGrade(displayedAvgHealth);

  return (
    <div className={styles.insights}>
      {/* Region summary bar */}
      <div className='flex items-center gap-4 mb-4 pb-3 border-b border-gray-200/60 dark:border-neutral-border/60 flex-wrap'>
        <span className='text-sm font-bold text-gray-900 dark:text-neutral-text'>
          {stats.count} {stats.count === 1 ? t('common.county') : t('common.counties')}
        </span>
        <div className='flex items-center gap-1.5 text-xs text-gray-500 dark:text-neutral-muted/80'>
          <span className='font-semibold text-gray-700 dark:text-neutral-muted'>
            {t('counties.insights.budget')}:
          </span>
          <span className='tabular-nums'>{fmtKESorDash(stats.totalBudget.total)}</span>
        </div>
        <div className='flex items-center gap-1.5 text-xs text-gray-500 dark:text-neutral-muted/80'>
          <span className='font-semibold text-gray-700 dark:text-neutral-muted'>
            {t('counties.insights.debt')}:
          </span>
          <span className='tabular-nums text-red-600'>{fmtKESorDash(stats.totalDebt.total)}</span>
        </div>
        <div className='flex items-center gap-1.5 text-xs text-gray-500 dark:text-neutral-muted/80'>
          <span className='font-semibold text-gray-700 dark:text-neutral-muted'>
            {t('counties.insights.avg_exec')}:
          </span>
          <span className='tabular-nums'>
            {stats.avgUtil != null ? `${stats.avgUtil.toFixed(0)}%` : '—'}
          </span>
        </div>
        <div className='flex items-center gap-1.5 text-xs'>
          <span className='font-semibold text-gray-700 dark:text-neutral-muted'>
            {t('counties.insights.avg_health')}:
          </span>
          <span
            className={`px-1.5 py-0.5 rounded font-bold text-[11px] ${
              avgHealthGrade.cls
            }`}>
            {displayedAvgHealth == null
              ? '—'
              : `${avgHealthGrade.letter} (${displayedAvgHealth.toFixed(1)})`}
          </span>
        </div>
      </div>

      {best.length === 0 ? (
        <p className='text-sm text-gray-500 dark:text-neutral-muted'>
          {t('counties.insights.no_health_scores')}
        </p>
      ) : (
        <div className={styles.insightGroups}>
          {/* Best performers */}
          <div>
            <h4 className='flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider mb-2'>
              <TrendingUp size={13} /> {t('counties.insights.best_performers')}
            </h4>
            <div className='space-y-2'>
              {best.map((c, i) => (
                <InsightRow key={c.id} county={c} rank={i + 1} variant='best' />
              ))}
            </div>
          </div>

          {/* Needs attention */}
          {worst.length > 0 && (
            <div>
              <h4 className='flex items-center gap-1.5 text-xs font-bold text-red-700 dark:text-red-300 uppercase tracking-wider mb-2'>
                <AlertTriangle size={13} /> {t('counties.insights.needs_attention')}
              </h4>
              <div className='space-y-2'>
                {worst.map((c, i) => (
                  <InsightRow key={c.id} county={c} rank={i + 1} variant='worst' />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function InsightRow({
  county: c,
  rank,
  variant,
}: {
  county: County;
  rank: number;
  variant: 'best' | 'worst';
}) {
  const { t } = useLang();
  const util = c.budgetUtilization;
  const debt = countyDebt(c);
  const budget = countyBudget(c);
  const health = c.financial_health_score;
  const grade = getGrade(health);
  const ratio = countyDebtRatio(c);
  const debtRatio = ratio != null ? ratio.toFixed(0) : null;
  const auditCfg = AUDIT_STATUS_CFG[c.auditStatus ?? 'pending'];

  return (
    <Link href={`/counties/${c.id}`} className={styles.insightRow}>
      <span className='text-xs font-bold text-gray-400 dark:text-neutral-muted/80 w-3 text-right'>
        {rank}
      </span>
      <div className='flex-1 min-w-0'>
        <div className='flex flex-wrap items-center gap-2 mb-0.5'>
          <span className='text-sm font-semibold text-gray-800 dark:text-neutral-text truncate'>
            {c.name}
          </span>
          <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded ${grade.cls}`}>
            {grade.letter}
          </span>
          <AuditStatusSignal
            status={c.auditStatus}
            label={t(auditCfg.labelKey)}
            className='ml-auto'
          />
        </div>
        <div className='flex items-center gap-3'>
          {/* Utilization bar */}
          <div className='flex items-center gap-1.5 flex-1'>
            <span className='text-[11px] text-gray-500 dark:text-neutral-muted/80 w-7'>
              {t('counties.insights.exec_short')}
            </span>
            <div className='flex-1 h-1.5 bg-gray-100 dark:bg-surface-elevated rounded-full overflow-hidden'>
              <div
                className={`h-full rounded-full ${
                  util == null
                    ? 'bg-gray-200 dark:bg-neutral-700'
                    : util >= 70
                      ? 'bg-emerald-500'
                      : util >= 50
                        ? 'bg-amber-500'
                        : 'bg-red-400'
                }`}
                style={{
                  width: util == null ? '100%' : `${Math.min(util, 100)}%`,
                }}
              />
            </div>
            <span className='text-[11px] font-semibold text-gray-700 dark:text-neutral-muted w-7 tabular-nums'>
              {util != null ? `${util.toFixed(0)}%` : '—'}
            </span>
          </div>
          {/* Debt ratio */}
          <div className='flex items-center gap-1.5'>
            <span className='text-[11px] text-gray-500 dark:text-neutral-muted/80'>
              {t('counties.insights.debt_short')}
            </span>
            <span
              className={`text-[11px] font-bold tabular-nums ${
                ratio != null && ratio > 50
                  ? 'text-red-600'
                  : 'text-gray-600 dark:text-neutral-muted'
              }`}>
              {debtRatio != null ? `${debtRatio}%` : '—'}
            </span>
            <span className='text-[11px] text-gray-400 dark:text-neutral-muted/80 tabular-nums'>
              {fmtKESorDash(budget)}
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}

/* ══════════════════════════════════════════════════════════════════════════════
   EXECUTION BAR
   ══════════════════════════════════════════════════════════════════════════════ */

function ExecBar({ pct, fiscalYear }: { pct?: number; fiscalYear?: string }) {
  const band = spendingBand(pct, fiscalYear);
  return (
    <div className={styles.spendingBar} data-spending-band={band}>
      {pct != null && (
        <>
          <strong>{formatSpendingRate(pct)}</strong>
          <div aria-hidden='true' className={styles.spendingBarTrack}>
            <i style={{ width: `${Math.min(pct, 100)}%` }} />
          </div>
        </>
      )}
      <SpendingStatus band={band} />
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════════════
   SORTABLE TABLE HEADER
   ══════════════════════════════════════════════════════════════════════════════ */

function Th({
  children,
  field,
  current,
  dir,
  onSort,
  className = '',
  suffix,
}: {
  children: React.ReactNode;
  field: SortField;
  current: SortField;
  dir: SortDir;
  onSort: (f: SortField) => void;
  className?: string;
  suffix?: string;
}) {
  const active = current === field;
  return (
    <th
      tabIndex={0}
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSort(field);
        }
      }}
      className={`text-left text-xs font-semibold text-neutral-muted py-3 px-3 cursor-pointer select-none hover:text-neutral-text transition-colors whitespace-nowrap ${className}`}
      onClick={() => onSort(field)}>
      <span className='inline-flex items-center gap-1'>
        {children}
        {suffix && (
          <span className='text-xs text-neutral-muted font-normal'>
            {suffix}
          </span>
        )}
        <ArrowUpDown
          size={11}
          className={
            active
              ? 'text-gov-forest dark:text-emerald-100'
              : 'text-gray-300 dark:text-neutral-muted/60'
          }
        />
        {active && (
          <span className='text-xs text-gov-forest dark:text-emerald-100 font-normal'>
            {dir === 'asc' ? '↑' : '↓'}
          </span>
        )}
      </span>
    </th>
  );
}

/* ══════════════════════════════════════════════════════════════════════════════
   COUNTY RANKINGS TABLE
   ══════════════════════════════════════════════════════════════════════════════ */

const PAGE_SIZE = 10;

/** Publish client-only list state synchronously through Next's integrated
 * History API. Pagination needs no server data, so its URL must not wait for
 * a Flight response while the table already shows the requested rows. */
function replaceListQuery(params: URLSearchParams): void {
  const current = new URL(window.location.href);
  current.search = params.toString();
  window.history.replaceState(null, '', `${current.pathname}${current.search}${current.hash}`);
}

function readExplorerYear(): string | undefined {
  return typeof window === 'undefined' ? undefined
    : new URLSearchParams(window.location.search).get('fy') || undefined;
}

const subscribeToNothing = () => () => {};

/**
 * True while React is hydrating server HTML, false on every other render.
 * `useSyncExternalStore` answers with the server snapshot during hydration
 * (and on the server) and the client snapshot otherwise.
 */
function useIsHydrating(): boolean {
  return useSyncExternalStore(
    subscribeToNothing,
    () => false,
    () => true
  );
}

/**
 * Calls `onChange` on mount and whenever `useSearchParams()` changes identity,
 * i.e. when a Next.js navigation changes the query without remounting the
 * route or firing popstate. Renders nothing.
 *
 * It exists to quarantine the hook: on a statically prerendered route
 * `useSearchParams()` bails its subtree out to client-side rendering, up to
 * the nearest Suspense boundary. Rendered behind its own
 * `<Suspense fallback={null}>`, the subtree that bails out is this null leaf,
 * and the page around it server-renders.
 */
function SearchParamsChange({ onChange }: { onChange: () => void }) {
  const searchParams = useSearchParams();
  useEffect(() => {
    onChange();
  }, [searchParams, onChange]);
  return null;
}

function CountyRankingsTable({
  counties,
  sortField,
  sortDir,
  onSort,
  fiscalYear,
  readSpendingRate,
  desktopMap,
  perPerson,
  unpaidBills,
  auditRecord,
}: {
  counties: County[];
  sortField: SortField;
  sortDir: SortDir;
  perPerson?: PerPersonMeasure;
  unpaidBills?: UnpaidBillsMeasure;
  auditRecord?: CountyAuditMeasure;
  onSort: (f: SortField) => void;
  /** The year the list is showing, or undefined while the API has not said
   *  which one that is. Undefined omits ?fy= from the row links, which leaves
   *  the detail page to resolve the period itself — the same period this list
   *  is showing, since both go through the API's own rule. */
  fiscalYear: string | undefined;
  readSpendingRate: (county: County) => number | undefined;
  desktopMap?: (selection: CountyExplorerSelection) => React.ReactNode;
}) {
  const { t, lang } = useLang();
  // BOTH pagination (?p=N) and the "View All" toggle (?view=all) are
  // URL-driven so that browser back from a county detail page restores
  // whichever list mode the user was in. Local `useState` would reset
  // on every re-mount after client navigation — that's exactly the bug
  // the user reported ("View All → click county → back → lost full list").
  //
  // We read the URL via `window.location.search` rather than the
  // `useSearchParams()` hook because the hook can return an empty
  // params map on first client render in App Router — the URL shows
  // `?p=3` but the hook says `{}`, so the table renders page 1. Direct
  // window access bypasses that hydration-timing bug.
  //
  // The hook is still what tells us a Next.js navigation changed the query,
  // but it is called in `SearchParamsChange` below, never here: on this
  // statically prerendered route, calling it anywhere in the page bails the
  // render out to the client up to the nearest Suspense boundary — which was
  // `loading.tsx`'s, so the whole explorer and its LCP element were missing
  // from the served HTML (#221 finding #3).
  const readPageFromUrl = useCallback((): number => {
    if (typeof window === 'undefined') return 1;
    const raw = new URLSearchParams(window.location.search).get('p');
    const n = parseInt(raw || '1', 10);
    return Number.isFinite(n) && n > 0 ? n : 1;
  }, []);

  const readShowAllFromUrl = useCallback((): boolean => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('view') === 'all';
  }, []);

  const readTableViewFromUrl = useCallback((): boolean => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('layout') === 'table';
  }, []);

  // The prerendered document is built once, with no query string, and served
  // for /counties?p=3 too. While hydrating it, the first render must produce
  // what the server did — page 1, paginated — or React discards the server
  // HTML as a mismatch. The URL takes over one effect later, via
  // `SearchParamsChange`'s mount. A client-side mount (back from a county
  // page) is not hydrating and reads the URL straight away, so the list the
  // reader left is on screen in the first commit, which is what the browser
  // restores scroll against.
  const hydrating = useIsHydrating();
  const [pageFromUrl, setPageFromUrl] = useState<number>(() => (hydrating ? 1 : readPageFromUrl()));
  const [showAll, setShowAllLocal] = useState<boolean>(() =>
    hydrating ? false : readShowAllFromUrl()
  );

  const [tableView, setTableView] = useState(() => !hydrating && readTableViewFromUrl());
  const [selectedCountyId, setSelectedCountyId] = useState<string>();
  const showTable = Boolean(desktopMap && tableView);
  const split = Boolean(desktopMap && !tableView);

  function toggleTableView() {
    const query = new URLSearchParams(window.location.search);
    if (tableView) query.delete('layout');
    else query.set('layout', 'table');
    replaceListQuery(query);
    setTableView(!tableView);
  }

  const syncFromUrl = useCallback(() => {
    setPageFromUrl(readPageFromUrl());
    setShowAllLocal(readShowAllFromUrl());
    setTableView(readTableViewFromUrl());
  }, [readPageFromUrl, readShowAllFromUrl, readTableViewFromUrl]);

  // Keep local mirrors in sync with browser history (back/forward, manual edits).
  useEffect(() => {
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, [syncFromUrl]);

  const totalPages = Math.ceil(counties.length / PAGE_SIZE);
  // Clamp to valid range — an out-of-range `p` just clamps to last page.
  const page = Math.min(Math.max(1, pageFromUrl), Math.max(1, totalPages));
  const paged = showAll ? counties : counties.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const setPage = useCallback(
    (next: number | ((prev: number) => number)) => {
      const resolved = typeof next === 'function' ? next(page) : next;
      const clamped = Math.min(Math.max(1, resolved), Math.max(1, totalPages));
      const qs = new URLSearchParams(window.location.search);
      if (clamped === 1) qs.delete('p');
      else qs.set('p', String(clamped));
      replaceListQuery(qs);
      setPageFromUrl(clamped);
    },
    [page, totalPages]
  );

  const desktopSelection: CountyExplorerSelection = {
    selectedId: paged.find(county => county.id === selectedCountyId)?.id ?? paged[0]?.id,
    onSelect: (id) => {
      const index = counties.findIndex(county => county.id === id);
      if (index < 0) return;
      setSelectedCountyId(id);
      if (!showAll) {
        const selectedPage = Math.floor(index / PAGE_SIZE) + 1;
        if (selectedPage !== page) setPage(selectedPage);
      }
    },
  };

  const setShowAll = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const resolved = typeof next === 'function' ? next(showAll) : next;
      const qs = new URLSearchParams(window.location.search);
      if (resolved) {
        qs.set('view', 'all');
        // ?p=N is meaningless in "view all" mode — strip it so a subsequent
        // toggle-off doesn't resurrect a stale page index.
        qs.delete('p');
      } else {
        qs.delete('view');
      }
      replaceListQuery(qs);
      setShowAllLocal(resolved);
    },
    [showAll]
  );

  // Normalize an out-of-range URL to the same last page the table renders,
  // including when filters or a new period shrink the list. Leave valid
  // pages, View All and empty results alone so navigation state survives.
  useEffect(() => {
    // SearchParamsChange may be syncing a new navigation in this same commit.
    // Do not let the old local mirrors overwrite its newly requested URL.
    if (pageFromUrl !== readPageFromUrl() || showAll !== readShowAllFromUrl()) return;
    if (!showAll && pageFromUrl > totalPages && totalPages >= 1) {
      setPage(page);
    }
  }, [totalPages, pageFromUrl, page, showAll, setPage, readPageFromUrl, readShowAllFromUrl]);

  const pageNums = useMemo(() => {
    const nums: number[] = [];
    const start = Math.max(1, page - 2);
    const end = Math.min(totalPages, start + 4);
    for (let i = start; i <= end; i++) nums.push(i);
    return nums;
  }, [page, totalPages]);
  const sortDirection = t(sortDir === 'asc' ? 'counties.sort.ascending' : 'counties.sort.descending');

  const rankings = (
    <div className={split ? `${styles.rankings} ${desktopStyles.rankedPane}` : styles.rankings}>
      {/* Resyncs on mount and whenever a Next.js navigation changes the query.
          Its own boundary keeps the client-only render to this empty leaf. */}
      <Suspense fallback={null}>
        <SearchParamsChange onChange={syncFromUrl} />
      </Suspense>
      <div className='flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-neutral-border'>
        <div className='flex items-center gap-2'>
          <h3 className={`${styles.rankingsTitle} text-sm font-bold text-gray-900 dark:text-neutral-text`}>
            {t('counties.rankings.title')}
          </h3>
          {unpaidBills && (
            <span className={styles.spendingPeriod}>
              {t('counties.unpaid_bills.measure')} · <UnpaidBillsDate asAt={unpaidBills.asAt} />
            </span>
          )}
          {counties.length > 0 && <span className='text-sm text-neutral-muted' aria-live='polite'>
            {showAll
              ? t('counties.rankings.showing_all').replace('{n}', String(counties.length))
              : `(${t('counties.rankings.range_of')
                  .replace('{from}', String((page - 1) * PAGE_SIZE + 1))
                  .replace('{to}', String(Math.min(page * PAGE_SIZE, counties.length)))
                  .replace('{total}', String(counties.length))})`}
          </span>}
        </div>
        {desktopMap && (
          <button type='button' className='audit-control' disabled={hydrating} aria-pressed={showTable} onClick={toggleTableView}>
            {t('counties.desktop.table_view')}
          </button>
        )}
      </div>

      <div className={split ? `${styles.mobileSort} ${desktopStyles.rankControls}` : styles.mobileSort}>
        {!perPerson && !unpaidBills && (
          <label className={styles.selectField}>
            <span>{t('counties.filter.sort')}</span>
            <select
              aria-label={`${t('counties.rankings.title')} — ${t('counties.filter.sort')}`}
              value={sortField}
              onChange={(event) => onSort(event.target.value as SortField)}>
              {(
                [
                  ['name', 'counties.rankings.col_county'],
                  ['population', 'counties.rankings.col_population'],
                  ['health', 'counties.rankings.col_health'],
                  ['budget', 'counties.rankings.col_budget'],
                  ['utilization', 'counties.spending.measure'],
                  ['debt', 'counties.rankings.col_debt'],
                ] as const
              ).map(([field, label]) => (
                <option key={field} value={field}>
                  {t(label)}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          className={styles.exportButton}
          onClick={() => onSort(sortField)}
          aria-label={`${sortDirection} · ${t('counties.sort.reverse_direction')}`}>
          <span aria-hidden='true'>{sortDir === 'asc' ? '↑' : '↓'}</span>
          {sortDirection}
        </button>
      </div>
      <div hidden={showTable}>
        <MobileCountyRanking counties={counties} paged={paged} firstRank={showAll ? 1 : (page - 1) * PAGE_SIZE + 1}
          sort={sortField} fiscalYear={fiscalYear} formatKes={fmtKES} perPerson={perPerson} unpaidBills={unpaidBills} readSpendingRate={readSpendingRate}
          auditRecord={auditRecord}
          desktopSelection={split ? desktopSelection : undefined} />
      </div>
      <div
        hidden={split}
        role='region'
        tabIndex={0}
        aria-label={t('counties.desktop.table_area')}
        className={`${desktopStyles.tableSlot} ${showTable ? desktopStyles.showTable : ''} ${desktopStyles.tableScroll} ${styles.rankingsTable}`}>
      {auditRecord ? (
        <table className={styles.perPersonTable} aria-label={t('counties.rankings.title')}>
          <thead><tr>
            <th scope='col'>{t('counties.audit_record.rank_label')}</th>
            <th scope='col'>{t('counties.rankings.col_county')}</th>
            <th scope='col' aria-sort='descending'>{t('counties.audit_record.measure')}</th>
          </tr></thead>
          <tbody>{paged.map(county => {
            const standing = auditStanding(auditRecord, county);
            return <tr key={county.id}>
              <td>{standing?.rank ?? '—'}</td>
              <td><Link href={countyRecordHref(county.id)}>{county.name}</Link></td>
              <td>{auditStandingLabel(standing, t('counties.audit_record.unranked'))}</td>
            </tr>;
          })}</tbody>
        </table>
      ) : perPerson || unpaidBills ? (
          <table className={styles.perPersonTable} aria-label={t('counties.rankings.title')}>
            <thead>
              <tr>
                <th scope='col'>#</th>
                <th scope='col'>{t('counties.rankings.col_county')}</th>
                <th scope='col' aria-sort={sortDir === 'asc' ? 'ascending' : 'descending'}>
                  <button type='button' onClick={() => onSort(sortField)}>
                    {t(unpaidBills ? 'counties.unpaid_bills.measure' : 'counties.per_person.measure')} <span aria-hidden='true'>{sortDir === 'asc' ? '↑' : '↓'}</span>
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {paged.map((county, index) => {
                const perPersonAmount = perPerson?.amounts.get(county.id);
                const unpaidAmount = unpaidBills?.amounts.get(county.id);
                const hasAmount = perPersonAmount != null || unpaidAmount != null;
                const displayAmount = unpaidBills
                  ? unpaidAmount ? formatUnpaidBills(unpaidAmount.value) : t('counties.unpaid_bills.unavailable')
                  : perPersonAmount ? formatPerPerson(perPersonAmount.value) : t('counties.per_person.unavailable');
                return (
                  <tr key={county.id}>
                    <td>{hasAmount ? (showAll ? 0 : (page - 1) * PAGE_SIZE) + index + 1 : '—'}</td>
                    <td><Link href={countyRecordHref(county.id, fiscalYear)}>{county.name}</Link></td>
                    <td>
                      {displayAmount}
                      {hasAmount && (
                        <div className={desktopStyles.sourceIcon}>
                          <InfoSheet title={t('foundation.evidence_title')} trigger={props => (
                            <button {...props} type='button' className='audit-receipt'
                              aria-label={`${t('foundation.sources')} · ${county.name}`}>
                              <ArrowUpRight size={15} aria-hidden='true' />
                            </button>
                          )}>
                            {unpaidBills
                              ? <UnpaidBillsSummary measure={unpaidBills} countyId={county.id} />
                              : <PerPersonSummary amount={perPersonAmount} fiscalYear={fiscalYear} />}
                          </InfoSheet>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
      ) : (
        <table className='w-full border-collapse' aria-label={t('counties.rankings.title')}>
          <thead>
            <tr className='border-b border-gray-100 dark:border-neutral-border bg-gray-50/60 dark:bg-surface-elevated/70'>
              <th className='text-left text-xs font-semibold text-neutral-muted py-3 px-4 w-8'>
                #
              </th>
              <Th field='name' current={sortField} dir={sortDir} onSort={onSort}>
                {t('counties.rankings.col_county')}
              </Th>
              <Th field='population' current={sortField} dir={sortDir} onSort={onSort}>
                {t('counties.rankings.col_population')}
              </Th>
              <Th field='health' current={sortField} dir={sortDir} onSort={onSort}>
                {t('counties.rankings.col_health')} <InfoTip term='financial-health' size={10} />
              </Th>
              <Th field='budget' current={sortField} dir={sortDir} onSort={onSort} suffix='(KES)'>
                {t('counties.rankings.col_budget')}
              </Th>
              <Th field='utilization' current={sortField} dir={sortDir} onSort={onSort}>
                {t('counties.spending.measure')} <InfoTip term='budget-execution' size={10} />
              </Th>
              <Th field='debt' current={sortField} dir={sortDir} onSort={onSort}>
                {t('counties.rankings.col_debt')}
              </Th>
              <th className='text-left text-xs font-semibold text-neutral-muted py-3 px-3'>
                {t('counties.rankings.col_audit')} <InfoTip term='audit-clean' size={10} />
              </th>
            </tr>
          </thead>
          <tbody>
            {paged.map((county, i) => {
              const budget = countyBudget(county);
              const debt = countyDebt(county);
              const util = readSpendingRate(county);
              const grade = getGrade(county.financial_health_score);
              const issues = county.auditIssues?.length ?? 0;
              const auditCfg = AUDIT_STATUS_CFG[county.auditStatus ?? 'pending'];
              // No ?fy= when the year is not yet known: pinning a period we
              // cannot name would be a guess, and the detail page resolves the
              // same one on its own.
              const base = countyRecordHref(county.id, fiscalYear);
              const rank = sortField === 'utilization' && util == null
                ? '—'
                : (showAll ? 0 : (page - 1) * PAGE_SIZE) + i + 1;

              return (
                <tr
                  key={county.id}
                  className='group border-b border-gray-50 dark:border-neutral-border last:border-0 hover:bg-gov-forest/[0.025] transition-colors cursor-pointer'>
                  <td
                    data-label='#'
                    className='py-3 px-4 text-xs text-gray-400 dark:text-neutral-muted/80 tabular-nums'>
                    {rank}
                  </td>
                  <td data-label={t('counties.rankings.col_county')} className='py-3 px-3'>
                    <Link href={base} className='flex items-center gap-2'>
                      <span className='font-semibold text-sm text-gray-900 dark:text-neutral-text group-hover:text-gov-forest dark:text-emerald-100 transition-colors'>
                        {county.name}
                      </span>
                    </Link>
                  </td>
                  <td
                    data-label={t('counties.rankings.col_population')}
                    className='py-3 px-3 text-sm text-gray-600 dark:text-neutral-muted tabular-nums'>
                    <Link href={base} className='block'>
                      {fmtPop(county.population)}
                    </Link>
                  </td>
                  <td data-label={t('counties.rankings.col_health')} className='py-3 px-3'>
                    {grade.letter === '—' ? <span className='text-neutral-muted'>{grade.letter}</span> : (
                      <InfoSheet title={t('county.healthmodal.title')} trigger={props => (
                        <button {...props} type='button' className='inline-flex min-h-11 min-w-11 items-center justify-center'
                          aria-label={COUNTY_EXPLORER_MESSAGES['counties.rankings.health_explanation'][lang].replace('{county}', county.name).replace('{grade}', grade.letter)}
                          onClick={event => {
                            event.currentTarget.focus({ preventScroll: true });
                            props.onClick();
                          }}>
                          <span className={`inline-flex h-6 w-8 items-center justify-center rounded-md text-xs font-bold ${grade.cls}`}>
                            {grade.letter}
                          </span>
                        </button>
                      )}>
                        <p>{t('glossary.financial_health.body')}</p>
                      </InfoSheet>
                    )}
                  </td>
                  <td data-label={t('counties.rankings.col_budget')} className='py-3 px-3'>
                    <Link
                      href={`${base}${base.includes('?') ? '&' : '?'}tab=budget`}
                      className='block text-sm text-gray-700 dark:text-neutral-muted tabular-nums font-medium hover:text-gov-forest dark:text-emerald-100 transition-colors'>
                      {fmtKESorDash(budget)}
                    </Link>
                    <div className={desktopStyles.sourceIcon}>
                      <FigureEvidence label={`${county.name} budget`} labelKey='evidence.label.county_budget_named' labelValues={{ name: county.name }} rows={county.figureQualifications?.budget_lines} table='budget_lines' />
                    </div>
                  </td>
                  <td data-label={t('counties.spending.measure')} className='py-3 px-3'>
                    <Link
                      href={`${base}${base.includes('?') ? '&' : '?'}tab=budget`}
                      className='block'>
                      <ExecBar pct={util} fiscalYear={fiscalYear} />
                    </Link>
                  </td>
                  <td data-label={t('counties.rankings.col_debt')} className='py-3 px-3'>
                    <Link
                      href={`${base}${base.includes('?') ? '&' : '?'}tab=budget`}
                      className='flex items-center gap-1.5 text-sm text-gray-700 dark:text-neutral-muted tabular-nums hover:text-gov-forest dark:text-emerald-100 transition-colors'>
                      <span
                        className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                          debt == null
                            ? 'bg-gray-300'
                            : debt > 50e9
                              ? 'bg-red-500'
                              : debt > 15e9
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                        }`}
                      />
                      {fmtKESorDash(debt)}
                    </Link>
                  </td>
                  <td data-label={t('counties.rankings.col_audit')} className='py-3 px-3'>
                    <Link
                      href={`${base}${base.includes('?') ? '&' : '?'}tab=audit`}
                      className='flex items-center gap-1.5'>
                      <AuditStatusSignal status={county.auditStatus} label={t(auditCfg.labelKey)} />
                      {issues > 0 && (
                        <span className='text-[11px] text-gray-500 dark:text-neutral-muted/80 font-medium'>
                          ({issues})
                        </span>
                      )}
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      </div>

      {counties.length === 0 && (
        <div className='text-center py-12 px-4'>
          <Search size={28} className='mx-auto text-gray-300 dark:text-neutral-muted/60 mb-2' />
          <p className='text-sm text-gray-500 dark:text-neutral-muted/80'>
            {t('counties.rankings.no_match')}
          </p>
        </div>
      )}

      {counties.length > 0 && (
        <div className='flex items-center justify-between px-5 py-3 border-t border-gray-100 dark:border-neutral-border bg-gray-50/40 dark:bg-surface-elevated/70'>
          {!showAll && <span className={`${styles.desktopPagination} text-xs text-neutral-muted`}>
            {t('counties.rankings.showing_range')
              .replace('{from}', String((page - 1) * PAGE_SIZE + 1))
              .replace('{to}', String(Math.min(page * PAGE_SIZE, counties.length)))
              .replace('{total}', String(counties.length))}
          </span>}
          {!showAll && (
            <div className={`${styles.desktopPagination} flex flex-wrap items-center justify-center gap-1`}>
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page === 1}
                className='px-2.5 py-1.5 text-xs text-gray-500 dark:text-neutral-muted/80 hover:text-gray-800 dark:text-neutral-text disabled:opacity-30 disabled:cursor-not-allowed rounded-md hover:bg-gray-100 dark:bg-surface-elevated'>
                {t('counties.rankings.prev')}
              </button>
              {pageNums.map((n) => (
                <button
                  key={n}
                  onClick={() => setPage(n)}
                  className={`w-7 h-7 text-xs font-medium rounded-md transition-colors ${
                    n === page
                      ? 'bg-gov-forest text-white'
                      : 'text-gray-600 dark:text-neutral-muted hover:bg-gray-100 dark:bg-surface-elevated'
                  }`}>
                  {n}
                </button>
              ))}
              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page === totalPages}
                className='px-2.5 py-1.5 text-xs text-gray-500 dark:text-neutral-muted/80 hover:text-gray-800 dark:text-neutral-text disabled:opacity-30 disabled:cursor-not-allowed rounded-md hover:bg-gray-100 dark:bg-surface-elevated'>
                {t('counties.rankings.next')}
              </button>
            </div>
          )}
          <button
            onClick={() => setShowAll((v) => !v)}
            className={`${styles.rankingViewAll} audit-control`}>
            {showAll ? t('counties.rankings.show_paginated') : <>
              <span className={styles.desktopPagination}>{t('counties.rankings.view_all')}</span>
              <span className={styles.mobileViewAll}>{COUNTY_EXPLORER_MESSAGES['counties.rankings.show_all_count'][lang].replace('{count}', String(counties.length))}</span>
            </>}
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className={split ? desktopStyles.split : undefined}>
      {rankings}
      {split && desktopMap?.(desktopSelection)}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════════════
   MAIN PAGE
   ══════════════════════════════════════════════════════════════════════════════ */

export default function CountyExplorerPage() {
  const { t } = useLang();
  const desktop = useCountyExplorerDesktop();
  const hydrating = useIsHydrating();
  // Year dropdown state (must be declared before useCounties which depends on it).
  //
  // This used to seed from generateFiscalYears(4) / getLatestReportedFiscalYear(),
  // both computed from `new Date()` with no reference to what the database
  // holds. In September 2026 that named FY2025/26 — the CRA equitable-share
  // projection — so the explorer asked for that year and published Baringo at
  // KES 7.13B, while the county's own page sent no year, let the API resolve
  // the period from the rows that exist, and published KES 9.54B from the
  // Controller of Budget's CBIRR. Same county, same site, two budgets
  // (credibility audit F7, reopened through this explicit fiscal_year).
  //
  // The API now reports which years county budget data exists for and which
  // one it resolves to by default, by the same rule GET /counties applies when
  // given no year. Only a year the reader picks is sent — until then the query
  // goes unparameterised and the backend chooses, so the label below and the
  // figures on screen are always the same period.
  const { data: fiscalYearsMeta } = useCountyFiscalYears();
  const YEARS = fiscalYearsMeta?.years.map((y) => y.label) ?? [];
  const [requestedYear, setRequestedYear] = useState(() => hydrating ? undefined : readExplorerYear());
  const pickedYear = requestedYear && YEARS.includes(requestedYear) ? requestedYear : undefined;
  const selectedYear = resolveExplorerYear(pickedYear, fiscalYearsMeta);
  const syncYearFromUrl = useCallback(() => setRequestedYear(readExplorerYear()), []);
  const keepYearInSync = <Suspense fallback={null}><SearchParamsChange onChange={syncYearFromUrl} /></Suspense>;
  useEffect(() => {
    syncYearFromUrl();
    window.addEventListener('popstate', syncYearFromUrl);
    return () => window.removeEventListener('popstate', syncYearFromUrl);
  }, [syncYearFromUrl]);

  function changeYear(year: string) {
    const query = new URLSearchParams(window.location.search);
    query.set('fy', year);
    replaceListQuery(query);
    setRequestedYear(year);
  }

  const { data: counties, isLoading, error, refetch } = useCounties({ fiscalYear: pickedYear });

  const [filters, setFilters] = useState<FilterState>(defaultFilters);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);

  const [sort, setSort] = useState<SortState>(defaultSort);
  const { field: sortField, dir: sortDir } = sort;

  // NOTE: "View All" toggle state now lives inside CountyRankingsTable
  // and is URL-driven via ?view=all so that back-navigation from a
  // county detail page restores the full-list view.

  const [view, setView] = useState<'list' | 'map'>('list');
  const [measure, setMeasure] = useState<'spending' | 'per-person' | 'unpaid-bills' | 'audit-record'>('spending');
  const [perPersonDirection, setPerPersonDirection] = useState<SortDir>('desc');
  const [unpaidBillsDirection, setUnpaidBillsDirection] = useState<SortDir>('desc');
  const unpaidBills = useMemo(() => measure === 'unpaid-bills'
    ? countyUnpaidBills(counties ?? []) : undefined, [counties, measure]);
  const showBudgetPerPerson = measure === 'per-person';
  const auditComparison = useCountyAuditComparison(measure === 'audit-record');
  const auditRecord = useMemo<CountyAuditMeasure | undefined>(() => measure === 'audit-record' ? {
    comparison: auditComparison.data,
    byCode: new Map(auditComparison.data?.counties.map(row => [row.county_code, row])),
  } : undefined, [auditComparison.data, measure]);
  const census = useQuery({
    queryKey: ['counties', 'census', COUNTY_CENSUS_YEAR],
    queryFn: async ({ signal }) => (await loadCountyCensus(signal)) ?? null,
    enabled: showBudgetPerPerson,
    staleTime: Infinity,
    retry: false,
  });
  const perPerson = useMemo<PerPersonMeasure | undefined>(() => {
    if (!showBudgetPerPerson) return undefined;
    const amounts = new Map((counties ?? []).flatMap(county => {
      const amount = publishedBudgetPerPerson({
        countyName: county.name,
        fiscalYear: selectedYear,
        budgetSource: county.budgetSource,
        financialSummary: county.financialSummary,
        budgetLines: county.figureQualifications?.budget_lines,
        census: census.data ?? undefined,
      });
      return amount ? [[county.id, amount] as const] : [];
    }));
    return { amounts, maximum: Math.max(0, ...Array.from(amounts.values(), amount => amount.value)) };
  }, [showBudgetPerPerson, census.data, counties, selectedYear]);

  const spendingRates = useMemo(
    () => new Map(counties?.map((county) => [county.id, publishedSpendingRate(county, selectedYear)])),
    [counties, selectedYear]
  );
  const readSpendingRate = useCallback((county: County) => spendingRates.get(county.id), [spendingRates]);

  // Clicking the active column flips it; clicking any other takes it over at
  // that column's opening direction. Both come out of one pure updater, so it
  // is safe for React to call this twice with the same `prev`.
  const handleSort = useCallback((field: SortField) => {
    setSort((prev) => ({
      field,
      dir: prev.field === field ? (prev.dir === 'asc' ? 'desc' : 'asc') : initialDir(field),
    }));
  }, []);

  // Apply sort when sortBy filter changes
  useEffect(() => {
    const [sf, sd] = filters.sortBy.split('-');
    const fieldMap: Record<string, SortField> = {
      budget: 'budget',
      debt: 'debt',
      population: 'population',
      health: 'health',
      utilization: 'utilization',
    };
    const field = fieldMap[sf];
    const dir = sd === 'asc' || sd === 'desc' ? sd : undefined;
    if (!field && !dir) return;
    // Each half still falls back to what the sort already had, so a value the
    // select does not spell out in full changes only the half it names.
    setSort((prev) => ({ field: field ?? prev.field, dir: dir ?? prev.dir }));
  }, [filters.sortBy]);

  const handleApply = useCallback(() => {
    // Filters now apply immediately — this is a no-op kept for the sidebar interface
  }, []);

  const handleReset = useCallback(() => {
    setFilters(defaultFilters);
    setSort(defaultSort);
    setPerPersonDirection('desc');
    setUnpaidBillsDirection('desc');
  }, []);

  const filtered = useMemo(() => {
    if (!counties) return [];
    let list = [...counties];

    if (filters.search.trim()) {
      const q = filters.search.toLowerCase();
      list = list.filter((c) => c.name.toLowerCase().includes(q));
    }

    // Region filter (applied immediately like search)
    if (filters.region !== 'all') {
      list = list.filter((c) => getCountyRegion(c.name) === filters.region);
    }

    if (filters.grades.length > 0) {
      list = list.filter((c) => {
        const grade = financialHealthBand(c.financial_health_score)?.grade;
        return grade != null && filters.grades.includes(grade);
      });
    }

    if (filters.auditStatuses.length > 0) {
      list = list.filter((c) => filters.auditStatuses.includes(c.auditStatus ?? 'pending'));
    }

    if (filters.spendingRange[1] < 150) {
      const maxB = filters.spendingRange[1] * 1e9;
      // A county whose budget was never published is kept rather than judged
      // against a figure it does not have.
      list = list.filter((c) => {
        const b = countyBudget(c);
        return b == null || b <= maxB;
      });
    }

    list.sort((a, b) => {
      if (auditRecord) {
        const left = auditStanding(auditRecord, a);
        const right = auditStanding(auditRecord, b);
        const leftRank = left?.rank ?? Infinity;
        const rightRank = right?.rank ?? Infinity;
        if (leftRank !== rightRank) return leftRank - rightRank;
        return (left?.county_code ?? '').localeCompare(right?.county_code ?? '')
          || a.name.localeCompare(b.name);
      }
      if (unpaidBills) {
        return compareByPublishedFigure(a, b, county => unpaidBills.amounts.get(county.id)?.value, unpaidBillsDirection);
      }
      if (perPerson) {
        return compareByPublishedFigure(a, b, county => perPerson.amounts.get(county.id)?.value, perPersonDirection);
      }
      // Handled whole rather than through the direction flip below, so a
      // county with no published figure sinks in BOTH directions.
      const pick = RANKED_FIGURE[sortField];
      if (pick) return compareByPublishedFigure(a, b, pick, sortDir);
      if (sortField === 'health') {
        return compareByPublishedFigure(a, b, rankedHealthScore, sortDir);
      }

      if (sortField === 'utilization') {
        return compareByPublishedFigure(a, b, readSpendingRate, sortDir);
      }
      return sortDir === 'asc' ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name);
    });

    return list;
  }, [auditRecord, counties, filters, perPerson, perPersonDirection, readSpendingRate, sortField, sortDir, unpaidBills, unpaidBillsDirection]);

  // Export filtered data as CSV
  const handleExport = useCallback(() => {
    if (!filtered.length) return;
    const headers = auditRecord
      ? ['Rank', 'County', 'County code', 'Audit grade', 'Audit score', 'Audit periods', 'Budget period', 'Exclusion reason']
      : unpaidBills
      ? ['Rank', 'County', 'Unpaid bills (KES)', 'Reporting date', 'Source table', 'Source URL']
      : perPerson ? [
      'Rank', 'County', 'Budget per person (KES)', 'Budget fiscal period',
      'Budget source', 'Population census year', 'Census source',
    ] : [
      'Rank',
      'County',
      'Population',
      'Health Grade',
      'Budget (KES)',
      'Spending rate (%)',
      'Debt (KES)',
      'Audit Status',
    ];
    const rows = filtered.map((c, i) => {
      if (auditRecord) {
        const row = auditStanding(auditRecord, c);
        return [row?.rank ?? '', c.name, c.code ?? '', row?.grade ?? '', row?.score ?? '',
          row?.audit_periods.join(', ') ?? '', row?.budget_period ?? '', row?.exclusion_reason ?? ''];
      }
      if (unpaidBills) {
        const row = unpaidBills.amounts.get(c.id);
        return [row ? i + 1 : '', c.name, row?.value ?? '', unpaidBills.asAt ?? '', row?.sourceTable ?? '', row?.sourceUrl ?? ''];
      }
      if (perPerson) {
        const amount = perPerson.amounts.get(c.id);
        return [
          amount ? i + 1 : '', c.name, amount ? Math.round(amount.value) : '', amount?.fiscalPeriod ?? '',
          amount?.budget.url ?? '', amount?.censusYear ?? '', amount?.censusSource.url ?? '',
        ];
      }
      return [
        i + 1,
        c.name,
        c.population ?? '',
        getGrade(c.financial_health_score).letter,
        countyBudget(c) ?? '',
        readSpendingRate(c) ?? '',
        countyDebt(c) ?? '',
        c.auditStatus ?? 'pending',
      ];
    });
    const csv = [headers, ...rows].map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = auditRecord ? 'county_audit_record.csv' : unpaidBills
      ? `county_unpaid_bills_${unpaidBills.asAt ?? 'unspecified-date'}.csv`
      : `county_data_${(selectedYear ?? 'unspecified-fy').replace('/', '-')}${perPerson ? '_budget_per_person' : ''}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [auditRecord, filtered, perPerson, readSpendingRate, selectedYear, unpaidBills]);

  if (isLoading || error || !counties) {
    return (
      <div className={styles.explorer}>
        {keepYearInSync}
        <div className={styles.container}>
          <header className={styles.explorerHeader}>
            <div>
              <p className={styles.eyebrow}>AuditGava / county evidence</p>
              <h1>{t('counties.title')}</h1>
              {isLoading && <p className={styles.intro}>Loading the latest county evidence…</p>}
            </div>
          </header>
          <div className={styles.pageState} style={isLoading ? { minHeight: 1200 } : undefined}>
            {isLoading ? (
              <div className='animate-spin rounded-full h-8 w-8 border-b-2 border-gov-forest' />
            ) : (
              <>
                <AlertTriangle size={28} aria-hidden='true' />
                <p>{t('counties.error.title')}</p>
                <button onClick={() => refetch()} className={styles.exportButton}>
                  {t('counties.header.retry')}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  const renderCountyMap = (selection?: CountyExplorerSelection) => (
    <CountyPerformanceMap
      counties={filtered}
      allCounties={counties}
      readSpendingRate={readSpendingRate}
      perPerson={perPerson}
      unpaidBills={unpaidBills}
      selectedRegion={filters.region}
      auditRecord={auditRecord}
      fiscalYear={auditRecord ? undefined : selectedYear}
      desktopSelection={selection}
    />
  );

  return (
    <div className={`${styles.explorer} ${unpaidBillsStyles.explorer}`}>
      {keepYearInSync}
      <div className={styles.container}>
        <header className={styles.explorerHeader}>
          <div>
            <p className={styles.eyebrow}>AuditGava / county evidence</p>
            <h1>{t('counties.title')}</h1>
            <p className={styles.intro}>
              {t('counties.header.subtitle_rich').replace(
                '{strong}',
                t('counties.header.subtitle_strong')
              )}
            </p>
          </div>
          <div className={styles.headerActions}>
            {!auditRecord && <label
              className={`${styles.selectField} ${styles.yearField}`}
              style={YEARS.length === 0 ? { visibility: 'hidden' } : undefined}
              aria-hidden={YEARS.length === 0 ? true : undefined}>
              <span>{t(unpaidBills ? 'counties.unpaid_bills.budget_year' : 'counties.header.year')}</span>
              <select
                disabled={hydrating || YEARS.length === 0}
                value={selectedYear ?? ''}
                onChange={(e) => changeYear(e.target.value)}>
                {YEARS.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </label>}
            <button onClick={handleExport} className={styles.exportButton} disabled={!!auditRecord && !auditRecord.comparison}>
              <Download size={16} aria-hidden='true' />
              {t('counties.header.export')}
            </button>
          </div>
        </header>
        <DataFreshnessBadge sources='COB' variant='banner' className={styles.freshness} />
        <ModelledDataNote
          className={styles.provenance}
          budgetSource={filtered.map((c) => c.budgetSource)}
        />
        <KPICards counties={counties} />
        <FiltersSidebar
          counties={counties}
          fiscalYear={selectedYear}
          filters={filters}
          setFilters={setFilters}
          collapsed={sidebarCollapsed}
          setCollapsed={setSidebarCollapsed}
          onApply={handleApply}
          onReset={handleReset}
          hideSort={showBudgetPerPerson || !!unpaidBills || !!auditRecord}
        />
        <div className={styles.explorerViewBar}>
          <div className={`${styles.explorerViewToggle} ${unpaidBillsStyles.measureSwitch}`} role='group' aria-label={t('counties.per_person.measure_group')}>
            <button type='button' disabled={hydrating} aria-pressed={measure === 'spending'} onClick={() => setMeasure('spending')}>
              {t('counties.spending.measure')}
            </button>
            <button type='button' disabled={hydrating} aria-pressed={showBudgetPerPerson} onClick={() => setMeasure('per-person')}>
              {t('counties.per_person.measure')}
            </button>
            <button type='button' disabled={hydrating} aria-pressed={measure === 'unpaid-bills'} onClick={() => setMeasure('unpaid-bills')}>
              {t('counties.unpaid_bills.measure')}
            </button>
            <button type='button' disabled={hydrating} aria-pressed={measure === 'audit-record'} onClick={() => setMeasure('audit-record')}>
              {t('counties.audit_record.measure')}
            </button>
          </div>
          {auditRecord ? (
            <div>
              {auditRecord.comparison ? <CountyAuditScope comparison={auditRecord.comparison} />
                : auditComparison.isError ? (
                  <p role='status' className={styles.spendingPeriod}>
                    {t('counties.audit_record.load_error')}{' '}
                    <button type='button' onClick={() => void auditComparison.refetch()}>{t('counties.header.retry')}</button>
                  </p>
                ) : <p role='status' className={styles.spendingPeriod}>{t('counties.audit_record.loading')}</p>}
            </div>
          ) : <div>
            <p className={styles.spendingMeasure}>
              {unpaidBills ? <><UnpaidBillsDate asAt={unpaidBills.asAt} /> <InfoTip term='pending-bills' /></> : selectedYear}
              {perPerson && census.data && (
                <>{selectedYear && ' · '}<a href={census.data.source.url}>
                  {t('counties.per_person.census').replace('{year}', String(census.data.year))}
                </a></>
              )}
            </p>
            {perPerson ? (
              <p className={styles.spendingPeriod} role='status'>
                {census.isFetching ? t('counties.per_person.loading') : census.isError ? (
                  <>
                    {t('counties.per_person.load_error')}{' '}
                    <button type='button' onClick={() => void census.refetch()}>{t('counties.header.retry')}</button>
                  </>
                ) : t('counties.per_person.coverage')
                  .replace('{reported}', String(perPerson.amounts.size))
                  .replace('{total}', String(counties.length))}
              </p>
            ) : !unpaidBills && hasAnnualSpendingTarget(selectedYear) && (
              <p className={styles.spendingPeriod}>
                {t('counties.spending.target').replace('{target}', String(COUNTY_SPENDING_TARGET))}
              </p>
            )}
          </div>}
          <div className={`${styles.explorerViewToggle} ${desktopStyles.mobileViewToggle}`} role='group' aria-label={t('counties.spending.view')}>
            {(['list', 'map'] as const).map((mode) => (
              <button key={mode} type='button' disabled={hydrating} aria-pressed={view === mode} onClick={() => setView(mode)}>
                {t(`counties.spending.${mode}`)}
              </button>
            ))}
          </div>
        </div>
        <div hidden={!desktop && view !== 'list'}>
          <CountyRankingsTable
            counties={filtered}
            sortField={sortField}
            sortDir={unpaidBills ? unpaidBillsDirection : perPerson ? perPersonDirection : sortDir}
            onSort={unpaidBills ? () => setUnpaidBillsDirection(current => current === 'asc' ? 'desc' : 'asc')
              : perPerson ? () => setPerPersonDirection(current => current === 'asc' ? 'desc' : 'asc') : handleSort}
            fiscalYear={auditRecord ? undefined : selectedYear}
            readSpendingRate={readSpendingRate}
            perPerson={perPerson}
            unpaidBills={unpaidBills}
            auditRecord={auditRecord}
            desktopMap={desktop ? renderCountyMap : undefined}
          />
        </div>
        {!desktop && view === 'map' && renderCountyMap()}
        {!auditRecord && <CountyInsightsPanel counties={filtered} />}
        <DataFreshnessBadge sources={auditRecord ? 'OAG' : 'COB'} className={styles.sourceFooter} />
      </div>
    </div>
  );
}
