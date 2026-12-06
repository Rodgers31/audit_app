'use client';

import { frameworkOf, frameworkSources, frameworkUses } from '@/lib/fiscal/framework';
import { toRawKES } from '@/lib/utils';
/**
 * Budget & Spending — redesigned page
 *
 * The page is composed from domain-specific components under
 * `/components/budget`, each of which owns one clear chapter of the story:
 *
 *   1. BudgetFlowHero              — "where money comes from / where it goes"
 *   2. FiscalTrendStrip            — aligned budget history by measure
 *   3. RevenueMix                  — KRA revenue streams with YoY deltas
 *   4. ExecutionAuditLens          — sectors ranked by unspent (the audit lens)
 *   5. CountyUtilizationStrip      — best / worst absorbers + link to /counties
 *   6. EconomicContextStrip        — GDP ratios, inflation, per-capita
 *   7. BudgetSourceReconciliation  — sources and known caveats
 *
 * The previous version of this file was ~1,620 lines of inline chart JSX.
 * Breaking it into chapters makes each section independently auditable
 * and mirrors the narrative arc we adopted on the National Debt page.
 */

import DataFreshnessBadge from '@/components/DataFreshnessBadge';
import DataIntegrityBanner from '@/components/DataIntegrityBanner';
import PageShell from '@/components/layout/PageShell';
import ConstitutionLinks from '@/components/learn/constitution/ConstitutionLinks';
import InfoSheet from '@/components/ui/InfoSheet';
import { PageSkeleton } from '@/components/ui/Skeleton';
import PagePdfActions from '@/components/layout/PagePdfActions';
import BudgetFlowHero, {
  type FlowHeroInput,
} from '@/components/budget/BudgetFlowHero';
import BudgetSourceReconciliation, {
  type BudgetMeta,
} from '@/components/budget/BudgetSourceReconciliation';
import CountyUtilizationStrip from '@/components/budget/CountyUtilizationStrip';
import EconomicContextStrip from '@/components/budget/EconomicContextStrip';
import ExecutionAuditLens, { type ExecutionRow } from '@/components/budget/ExecutionAuditLens';
import FiscalTrendStrip from '@/components/budget/FiscalTrendStrip';
import FiscalYearPicker from '@/components/budget/FiscalYearPicker';
import RevenueMix from '@/components/budget/RevenueMix';
import { revenueRanking, type RevFy } from '@/components/budget/RevenueMix.data';
import { historyPeriods } from '@/components/budget/fiscalHistory';
import { useBudgetEnhanced, useBudgetOverview } from '@/lib/react-query';
import { useCivicFigures } from '@/lib/react-query/useCivicFigures';
import { useFiscalSummary } from '@/lib/react-query/useFiscal';
import { useLang } from '@/lib/i18n/LangProvider';
import { AlertTriangle, ExternalLink, Info } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { DATA_SOURCES } from './dataSources';

function BudgetSources() {
  const { t } = useLang();

  return (
    <InfoSheet title={t('shell.footer_sources')} trigger={props => (
      <button {...props} type='button' className='audit-control gap-2 text-sm'>
        <Info size={16} aria-hidden='true' />
        {t('shell.footer_sources')}
      </button>
    )}>
      <ul role='list' className='divide-y divide-neutral-border text-sm leading-relaxed' lang='en'>
        {DATA_SOURCES.map(source => (
          <li key={source.section} className='space-y-2 py-3 first:pt-0'>
            <h3 className='text-base font-semibold'>{source.section}</h3>
            <p className='font-semibold text-neutral-muted'>{source.authority}</p>
            <p>{source.description}</p>
            {source.methodology && <p>{source.methodology}</p>}
            <a href={source.url} target='_blank' rel='noopener noreferrer' className='audit-receipt break-words'>
              {source.urlLabel}
              <ExternalLink size={14} aria-hidden='true' className='shrink-0' />
            </a>
          </li>
        ))}
      </ul>
    </InfoSheet>
  );
}

/* ═══════════════════════════════════════════════════════
   Main page
   ═══════════════════════════════════════════════════════ */

/** "FY 2026/27" -> "202627"; tolerant of spacing and punctuation. */
const fyKeyOf = (v?: string | null) => (v ?? '').replace(/\D/g, '').slice(0, 6);

export default function BudgetSpendingPage() {
  const { t } = useLang();
  const {
    data: overview,
    isLoading: loadingOverview,
    isError: errorOverview,
    refetch: refetchOverview,
  } = useBudgetOverview();
  const {
    data: fiscal,
    isLoading: loadingFiscal,
    isError: errorFiscal,
    refetch: refetchFiscal,
  } = useFiscalSummary();
  const { data: enhanced } = useBudgetEnhanced();


  const isLoading = loadingOverview || loadingFiscal;
  const isError = errorOverview || errorFiscal;

  /* ── Derived data ── */
  // Prefer the fiscal endpoint's history — it carries debt_service_per_shilling
  // (the Treasury APDMR ratio) which the budget/overview endpoint doesn't surface.
  //
  // Downstream flow components work in BILLIONS. /fiscal/summary rows declare
  // unit "KES" (raw, since the stage1 3a migration) and are converted here;
  // budget/overview fiscal_history rows are billion_kes by contract and pass
  // through unchanged (toRawKES treats an undeclared unit as billions).
  const asBillions = (v: number | null | undefined, unit?: string | null) => {
    const raw = toRawKES(v ?? null, unit);
    return raw == null ? (v ?? null) : raw / 1e9;
  };
  const normaliseFiscalRow = (row: any) =>
    row && {
      ...row,
      appropriated_budget: asBillions(row.appropriated_budget, row.unit),
      total_revenue: asBillions(row.total_revenue, row.unit),
      tax_revenue: asBillions(row.tax_revenue, row.unit),
      non_tax_revenue: asBillions(row.non_tax_revenue, row.unit),
      total_borrowing: asBillions(row.total_borrowing, row.unit),
      debt_service_cost: asBillions(row.debt_service_cost, row.unit),
      development_spending: asBillions(row.development_spending, row.unit),
      recurrent_spending: asBillions(row.recurrent_spending, row.unit),
      county_allocation: asBillions(row.county_allocation, row.unit),
    };
  const fiscalHistoryRaw = (
    fiscal?.history?.map(normaliseFiscalRow) ??
    overview?.fiscal_history ??
    []
  ) as any[];
  const fiscalHistory = useMemo(
    () =>
      fiscalHistoryRaw.filter((f: any) =>
        [
          f.appropriated_budget,
          f.total_revenue,
          f.total_borrowing,
          f.debt_service_cost,
          f.county_allocation,
        ].some((v) => v != null && v > 0)
      ),
    [fiscalHistoryRaw]
  );

  // Row for the current fiscal year — comes from fiscal.current.
  const currentFiscal: FlowHeroInput | null = useMemo(() => {
    const cur = normaliseFiscalRow(fiscal?.current) as
      | Record<string, any>
      | undefined;
    if (cur && cur.fiscal_year) return cur as FlowHeroInput;
    return fiscalHistory[fiscalHistory.length - 1] ?? null;
  }, [fiscal, fiscalHistory]);

  // Unique list of fiscal years available for the picker — most recent first.
  const availableYears = useMemo(() => {
    const byYear = new Map<string, { fiscal_year: string; is_current: boolean }>();
    for (const row of fiscalHistory) {
      if (!row?.fiscal_year) continue;
      byYear.set(row.fiscal_year, {
        fiscal_year: row.fiscal_year,
        is_current: row.fiscal_year === currentFiscal?.fiscal_year,
      });
    }
    if (currentFiscal?.fiscal_year && !byYear.has(currentFiscal.fiscal_year)) {
      byYear.set(currentFiscal.fiscal_year, {
        fiscal_year: currentFiscal.fiscal_year,
        is_current: true,
      });
    }
    return Array.from(byYear.values()).sort((a, b) =>
      a.fiscal_year < b.fiscal_year ? 1 : -1
    );
  }, [fiscalHistory, currentFiscal]);

  // The newest fiscal year whose revenue/spending decomposition is actually
  // published. `fiscal.current` runs ahead of it: the FY2026/27 row carries an
  // approved budget total but null revenue, borrowing and debt-service, because
  // those series have not been re-sourced onto the COB gross basis yet
  // (DATA_CORRECTIONS_2026-08-29 §4). Landing on it made the flow hero the
  // first thing a reader saw and it was entirely zeros (credibility audit F2).
  // Derived from the data, so the page moves itself forward the moment the
  // FY2026/27 series lands — no date to remember to change.
  const newestFYWithFlow = useMemo(() => {
    // "Complete" = the flow hero can draw it: a fiscal-framework split that
    // reconciles on both sides (issue #237). The old test counted populated
    // columns, which a split on a different basis from the total satisfied.
    const complete = (r: any) =>
      r &&
      r.appropriated_budget != null &&
      frameworkUses(frameworkOf(r)) != null &&
      frameworkSources(frameworkOf(r)) != null;
    if (complete(currentFiscal)) return currentFiscal!.fiscal_year;
    for (let i = fiscalHistory.length - 1; i >= 0; i--) {
      if (complete(fiscalHistory[i])) return fiscalHistory[i].fiscal_year;
    }
    return null;
  }, [fiscalHistory, currentFiscal]);

  // User-selected fiscal year — defaults to the newest year that EXISTS.
  //
  // This used to default to the newest year with a COMPLETE sources/uses
  // decomposition, which skipped past the fiscal year Kenya is actually in:
  // Treasury publishes the enacted Budget Estimates in June, but the revenue
  // and spending split only follows in COB's first implementation review
  // (quarter-end + 45 days, so ~15 November). Between those two dates the year
  // has a real, enacted, citable budget and no flow — and defaulting away from
  // it removed a published figure from the site rather than reporting it.
  //
  // The right behaviour is the audit's own rule applied at the right level:
  // publish what is sourced, withhold only the parts that are not. The hero
  // withholds each incomplete decomposition independently.
  const [selectedFY, setSelectedFY] = useState<string | null>(null);
  useEffect(() => {
    const newest = currentFiscal?.fiscal_year ?? newestFYWithFlow;
    if (!selectedFY && newest) {
      // Initialization may commit after the reader has already selected a year.
      // Consult the queued state, rather than overwriting it from this render.
      setSelectedFY((previous) => previous || newest);
    }
  }, [selectedFY, currentFiscal, newestFYWithFlow]);

  // Row matching the user's selection — falls back to current.
  const selectedFiscal: FlowHeroInput | null = useMemo(() => {
    if (!selectedFY) return currentFiscal;
    const match = fiscalHistory.find((r: any) => r.fiscal_year === selectedFY);
    if (match) return match as FlowHeroInput;
    if (currentFiscal?.fiscal_year === selectedFY) return currentFiscal;
    return currentFiscal;
  }, [selectedFY, fiscalHistory, currentFiscal]);

  const { data: civic } = useCivicFigures(Boolean(selectedFiscal));

  const selectedHasFlow = useMemo(() => {
    const framework = frameworkOf(selectedFiscal);
    return frameworkSources(framework) != null && frameworkUses(framework) != null;
  }, [selectedFiscal]);

  // The selected year controls the hero. Sector-level execution +
  // county utilisation come from the overview endpoint, which is pinned to
  // ONE fiscal period of its own (`_meta.fiscal_period`, e.g. "FY2025/26 9M").
  // Compare against that period rather than against `fiscal.current` — those
  // two drifted apart once the fiscal_summary gained an FY2026/27 row, so the
  // COB execution panels were rendering under an FY2026/27 heading.
  const fyKey = fyKeyOf;
  const overviewFY =
    (overview as any)?._meta?.fiscal_period ?? (overview as any)?.fiscal_period ?? null;
  const viewingCurrentFY =
    !selectedFY || !overviewFY || fyKey(selectedFY) === fyKey(overviewFY);
  const countyOverviewYear = availableYears.find(
    ({ fiscal_year }) => fyKey(fiscal_year) === fyKey(overviewFY)
  )?.fiscal_year;

  // The execution-by-sector panel is NOT from the overview: it carries its own
  // fiscal year — the newest ANNUAL COB report (#241). Gate it on that. The
  // county overview moves to a new FY as soon as COB's first quarterly county
  // report lands, months before the annual national one, so gating on the
  // overview would show an FY2025/26 panel under FY2026/27 and hide it under
  // FY2025/26 — the mismatch the comment above exists to prevent.
  const executionFY = (enhanced as any)?.execution_fiscal_year ?? null;
  const viewingExecutionFY =
    !selectedFY || !executionFY || fyKey(selectedFY) === fyKey(executionFY);

  const countyUtil = overview?.county_utilization ?? {};
  const hasCountyUtilization = Boolean(countyUtil.top_5?.length || countyUtil.bottom_5?.length);
  const executionBySector: ExecutionRow[] = enhanced?.execution_by_sector ?? [];
  const revenueBySource: RevFy[] = enhanced?.revenue_by_source ?? [];
  const economicContext = enhanced?.economic_context ?? null;

  const meta: BudgetMeta | undefined = (overview as any)?._meta;
  const fiscalPeriod: string | undefined = (overview as any)?.fiscal_period;

  /* ─────────────── render ─────────────── */

  if (isLoading) {
    return (
      <PageShell
        title="Kenya's Budget &amp; Spending"
        subtitle='Understanding how public funds are allocated and spent'>
        <PageSkeleton />
      </PageShell>
    );
  }

  if (isError) {
    return (
      <PageShell title="Kenya's Budget &amp; Spending" subtitle='Something went wrong'>
        <div className='max-w-md mx-auto py-20 text-center'>
          <AlertTriangle size={40} className='mx-auto text-red-400 mb-3' />
          <p className='text-red-600 mb-4'>Failed to load budget data. Please try again.</p>
          <button
            onClick={() => {
              refetchOverview();
              refetchFiscal();
            }}
            className='px-4 py-2 bg-gov-dark text-white rounded-lg text-sm hover:bg-gov-dark/90 transition-colors'>
            Retry
          </button>
        </div>
      </PageShell>
    );
  }

  const showHistory = historyPeriods(fiscalHistoryRaw).length > 1;
  const showRevenue = revenueRanking(revenueBySource) != null;
  const showSectorExecution = viewingExecutionFY && executionBySector.some(row => row.allocated > 0);
  const showCountyUtilization = viewingCurrentFY && hasCountyUtilization;
  const showExecution = showSectorExecution || showCountyUtilization;
  const sections = [
    { id: 'budget-flow', label: t('budget.sections.flow'), hint: t('budget.sections.flow_hint'), visible: !!selectedFiscal },
    { id: 'budget-history', label: t('budget.history.title'), hint: t('budget.sections.history_hint'), visible: showHistory },
    { id: 'budget-revenue', label: t('budget.sections.revenue'), hint: t('budget.sections.revenue_hint'), visible: showRevenue },
    {
      id: 'budget-execution', label: t('budget.sections.execution'), visible: showExecution,
      hint: t(showCountyUtilization
        ? (showSectorExecution ? 'budget.sections.execution_both' : 'budget.sections.execution_counties')
        : 'budget.sections.execution_sectors'),
    },
    { id: 'budget-economy', label: t('budget.context.title'), hint: t('budget.sections.context_hint'), visible: !!economicContext },
    { id: 'budget-sources', label: t('shell.footer_sources'), hint: t('budget.sections.sources_hint'), visible: true },
  ].filter(({ visible }) => visible);

  return (
    <PageShell
      title="Kenya's Budget & Spending"
      subtitle='How public funds are raised, allocated, and spent — with the audit lens on what actually reached citizens.'
      sections={sections.length > 1 ? sections : undefined}
      actions={<PagePdfActions documentTitle='Kenya Budget & Spending Report' />}>
      {/* Freshness + toolbar */}
      <DataFreshnessBadge sources='COB/Treasury' variant='banner' />
      <ConstitutionLinks articles={[201]} />

      {!overview && !fiscal && (
        <DataIntegrityBanner
          message='Budget data returned empty from the backend. Figures below may show zeros or dashes instead of real values.'
          severity='warning'
        />
      )}

      <div className='flex justify-end items-center gap-2 -mb-2'>
        <BudgetSources />
      </div>

      {/* ─── Fiscal-year picker ─── */}
      <FiscalYearPicker
        years={availableYears}
        selected={selectedFY}
        onSelect={setSelectedFY}
      />

      {selectedFiscal && (
        <div id='budget-flow' className='min-w-0'>
          <BudgetFlowHero data={selectedFiscal} enactedShareFigure={civic?.figures.enacted_equitable_share} />
        </div>
      )}

      {showHistory && <div id='budget-history' className='min-w-0'><FiscalTrendStrip history={fiscalHistoryRaw} /></div>}

      {showRevenue && <div id='budget-revenue' className='min-w-0'><RevenueMix revenueBySource={revenueBySource} /></div>}

      {showExecution && (
        <div id='budget-execution' className='min-w-0 space-y-6'>
          {showSectorExecution && (
            <ExecutionAuditLens
              rows={executionBySector}
              fiscalYear={executionFY ?? undefined}
              source={(enhanced as any)?.execution_source ?? null}
              coverage={(enhanced as any)?.execution_coverage ?? null}
              excludes={(enhanced as any)?.execution_excludes ?? null}
            />
          )}
          {showCountyUtilization && (
            <CountyUtilizationStrip
              top={countyUtil?.top_5 ?? []}
              bottom={countyUtil?.bottom_5 ?? []}
              average={countyUtil?.average}
            />
          )}
        </div>
      )}

      {/* Help readers find a year with both qualified breakdowns. */}
      {!selectedHasFlow && selectedFiscal?.appropriated_budget != null && (
        <div className='rounded-xl border border-gov-gold/40 bg-gov-gold/[0.07] px-5 py-4 flex items-start gap-3 text-[12.5px] text-neutral-muted'>
          <Info size={15} className='mt-0.5 text-gov-gold flex-shrink-0' />
          <div>
            <span className='font-semibold text-gov-dark dark:text-white'>
              {selectedFY}: the full Treasury breakdown is unavailable.
            </span>{' '}
            Parliament approves the Estimates in June, so the budget total above is
            sourced separately. The breakdowns above use Treasury figures that
            reconcile on the same basis. The execution panels use Controller of
            Budget implementation reports when available.
            {newestFYWithFlow && (
              <>
                {' '}For a year with the full picture, see{' '}
                <button
                  onClick={() => setSelectedFY(newestFYWithFlow)}
                  className='font-semibold text-gov-forest dark:text-emerald-100 hover:underline'>
                  {newestFYWithFlow}
                </button>
                .
              </>
            )}
          </div>
        </div>
      )}

      {/* County utilisation and national sector execution use different periods. */}
      {!viewingCurrentFY && selectedHasFlow && hasCountyUtilization && (
        <div className='rounded-xl border border-neutral-border bg-surface-elevated px-5 py-4 flex items-start gap-3 text-[12px] text-neutral-text'>
          <Info size={15} className='mt-0.5 text-gov-forest/70 dark:text-emerald-100/70 flex-shrink-0' />
          <span>
            County utilisation is shown for {overviewFY}.
            {countyOverviewYear && (
              <>
                {' '}
                <button
                  onClick={() => setSelectedFY(countyOverviewYear)}
                  className='font-semibold text-gov-forest dark:text-emerald-100 hover:underline'>
                  View county utilisation
                </button>
              </>
            )}
          </span>
        </div>
      )}

      {economicContext && <div id='budget-economy' className='min-w-0'><EconomicContextStrip ctx={economicContext} /></div>}

      <div id='budget-sources' className='min-w-0'>
        <BudgetSourceReconciliation meta={meta} lastUpdated={overview?.last_updated} fiscalPeriod={fiscalPeriod} />
      </div>

      {/* Attribution footer */}
      <p className='pt-2 text-center text-xs text-neutral-muted'>
        Data: National Treasury Budget Policy Statement · Controller of Budget · CRA ·
        Kenya Revenue Authority
        {overview?.last_updated && (
          <span> · Updated {new Date(overview.last_updated).toLocaleDateString()}</span>
        )}
      </p>
    </PageShell>
  );
}
