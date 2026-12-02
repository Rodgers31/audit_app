'use client';

import DataFreshnessBadge from '@/components/DataFreshnessBadge';
import ConstitutionLinks from '@/components/learn/constitution/ConstitutionLinks';
import InfoSheet from '@/components/ui/InfoSheet';
import StatCard from '@/components/ui/StatCard';
import AuditCountyRanking from './AuditCountyRanking';
import AuditFindingFilters, { type FindingFilterKey } from './AuditFindingFilters';
import AuditFindingResults from './AuditFindingResults';
import AuditRecurringFindings from './AuditRecurringFindings';
import AuditSeverity from './AuditSeverity';
import AuditYearBars from './AuditYearBars';
import PageShell from '@/components/layout/PageShell';
import type { FindingsFilters } from '@/lib/api/audits';
import { useLang } from '@/lib/i18n/LangProvider';
import { AUDITS_MESSAGES } from '@/lib/i18n/messages/audits';
import {
  useAuditDashboardSummary,
  useAuditTrends,
} from '@/lib/react-query';
import { initialAuditFindingsFilters } from '@/lib/react-query/useAudits';
import {
  Loader2,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/* ═══════════════════════════════════════════════════════
   Page Component
   ═══════════════════════════════════════════════════════ */

export default function AuditFindingsPage({ countyId }: { countyId?: number } = {}) {
  const { lang } = useLang();
  const copy = (key: keyof typeof AUDITS_MESSAGES) => AUDITS_MESSAGES[key][lang];

  // --- Filters state ---
  // Seeded from the same filters as the server prefetch,
  // so the first render reads the page the server already put in the HTML.
  const [filters, setFilters] = useState<FindingsFilters>(() => initialAuditFindingsFilters(countyId));
  // Server-rendered selects are visible before React can apply their changes.
  const [filtersHydrated, setFiltersHydrated] = useState(false);
  useEffect(() => { setFiltersHydrated(true); }, []);

  // --- Data hooks ---
  const { data: summary, isLoading: summaryLoading, refetch: retrySummary } = useAuditDashboardSummary();
  const { data: trends, isLoading: trendsLoading, isError: trendsError, refetch: retryTrends } = useAuditTrends();
  const findingsHeading = useRef<HTMLHeadingElement>(null);
  const focusFindings = useCallback(() => findingsHeading.current?.focus(), []);

  // --- Derived data ---
  const adverseCount = useMemo<number | null>(() => {
    const byOpinion = summary?.findings_by_opinion;
    if (!byOpinion) return null;
    const counts = ['Adverse Opinion', 'Disclaimer of Opinion']
      .filter(opinion => Object.hasOwn(byOpinion, opinion))
      .map(opinion => byOpinion[opinion]);
    if (!counts.length || counts.some(count => !Number.isSafeInteger(count) || count < 0)) return null;
    const total = counts.reduce((sum, count) => sum + count, 0);
    return Number.isSafeInteger(total) ? total : null;
  }, [summary]);
  const hasAdverseFindings = adverseCount != null && adverseCount > 0;
  const recordedYears = summary?.year_range;
  const yearsLabel = recordedYears?.min_year != null && recordedYears.max_year != null
    ? recordedYears.min_year === recordedYears.max_year
      ? copy('audits.recorded_year').replace('{year}', String(recordedYears.min_year))
      : copy('audits.recorded_years').replace('{start}', String(recordedYears.min_year)).replace('{end}', String(recordedYears.max_year))
    : null;

  // --- Filter options ---
  const yearOptions = useMemo(() => {
    if (!summary?.year_range?.min_year || !summary?.year_range?.max_year) return [];
    const years = [];
    for (let y = summary.year_range.max_year; y >= summary.year_range.min_year; y--) {
      years.push(y);
    }
    return years;
  }, [summary]);

  const typeOptions = useMemo(() => {
    if (!summary?.findings_by_type) return [];
    return Object.keys(summary.findings_by_type).sort();
  }, [summary]);

  const opinionOptions = useMemo(() => {
    if (!summary?.findings_by_opinion) return [];
    return Object.keys(summary.findings_by_opinion).sort();
  }, [summary]);

  // --- Filter handlers ---
  const updateFilter = useCallback((key: FindingFilterKey, value: string) => {
    if (key === 'county_id' && countyId !== undefined) return;
    const selected = value === '' ? undefined : key === 'year' || key === 'county_id' ? Number(value) : value;
    setFilters(previous => previous[key] === selected ? previous : { ...previous, [key]: selected });
  }, [countyId]);

  function removeFilter(key: FindingFilterKey) {
    updateFilter(key, '');
    findingsHeading.current?.focus({ preventScroll: true });
  }

  const clearFilters = useCallback(() => {
    setFilters(initialAuditFindingsFilters(countyId));
    findingsHeading.current?.focus();
  }, [countyId]);

  const hasActiveFilters = filters.county_id !== countyId || !!(filters.year || filters.query_type || filters.severity || filters.audit_opinion || filters.status);
  const findingsTitle = copy(countyId === undefined ? 'audits.all_findings' : 'audits.county_findings');

  // --- Loading state ---
  if (summaryLoading) {
    return (
      <PageShell title={copy('audits.title')} subtitle={copy('audits.intro')}>
        <div className='flex items-center justify-center py-32'>
          <Loader2 className='w-8 h-8 animate-spin text-gov-sage' />
          <span className='ml-3 text-gov-dark/60 dark:text-white/60 font-medium'>Loading audit data...</span>
        </div>
      </PageShell>
    );
  }

  const sections = countyId === undefined ? [
    { id: 'audit-collection-heading', label: copy('audits.sections.overview'), hint: copy('audits.sections.overview_hint') },
    { id: 'audit-breakdown', label: copy('audits.sections.breakdown'), hint: copy('audits.sections.breakdown_hint') },
    { id: 'audit-years-heading', label: copy('audits.sections.years'), hint: copy('audits.sections.years_hint') },
    { id: 'audit-recurring-heading', label: copy('audits.sections.recurring'), hint: copy('audits.sections.recurring_hint') },
    { id: 'audit-findings-heading', label: copy('audits.all_findings'), hint: copy('audits.sections.findings_hint') },
  ] : undefined;

  return (
    <PageShell
      title={copy('audits.title')}
      subtitle={copy('audits.intro')}
      sections={sections}>
      <section aria-labelledby='audit-collection-heading' className='space-y-2' data-audit-headline>
        <h2 id='audit-collection-heading' className='text-sm font-semibold text-neutral-text'>{copy('audits.headline')}</h2>
        <p className='audit-figure text-audit-title text-neutral-text'>
          {summary && Number.isSafeInteger(summary.total_findings) && summary.total_findings >= 0
            ? summary.total_findings.toLocaleString(lang === 'sw' ? 'sw-KE' : 'en-KE')
            : copy('audits.count_unavailable')}
        </p>
        <div className='border-l-4 border-signal-caution-fill px-3 py-2 text-sm leading-relaxed text-signal-caution'
          style={{ backgroundColor: 'color-mix(in srgb, var(--signal-caution-fill) 10%, transparent)' }}>
          <strong className='block'>{copy('audits.loss_title')}</strong>
          <p>{copy('audits.loss_note')}</p>
        </div>
        {yearsLabel && <p className='text-sm text-neutral-muted'>{yearsLabel}</p>}
        <InfoSheet title={copy('audits.source_title')} trigger={props => (
          <button {...props} type='button' className='audit-receipt' onClick={event => {
            event.currentTarget.focus();
            props.onClick();
          }}>
            <span aria-hidden='true' className='h-2 w-2 shrink-0 bg-signal-caution' />
            {copy('audits.source')}
          </button>
        )}>
          <p>{copy('audits.source_scope')}</p>
          <p>{copy('audits.source_limits')}</p>
          <p>{summary?.withheld_findings != null && Number.isSafeInteger(summary.withheld_findings) && summary.withheld_findings >= 0
            ? copy('audits.withheld').replace('{count}', summary.withheld_findings.toLocaleString(lang === 'sw' ? 'sw-KE' : 'en-KE'))
            : copy('audits.withheld_unknown')}</p>
          <Link href='/sources' className='flex min-h-11 items-center underline underline-offset-4'>{copy('audits.view_sources')}</Link>
        </InfoSheet>
        <a href='#audit-findings-heading' className='flex min-h-11 items-center text-sm underline underline-offset-4'>{copy('audits.view_findings')}</a>
      </section>

      <div id='audit-breakdown' className={countyId === undefined ? 'grid min-w-0 items-start gap-6 lg:grid-cols-2' : undefined}>
        <AuditSeverity collectionTotal={summary?.total_findings} retryCollection={() => void retrySummary()} />
        {countyId === undefined && <AuditCountyRanking />}
      </div>

      {countyId === undefined && (
        <div className='max-w-xl'>
          <StatCard
            label={copy('audits.opinion_card_title')}
            value={adverseCount?.toLocaleString(lang === 'sw' ? 'sw-KE' : 'en-KE') ?? null}
            missingReason={copy('audits.opinion_card_unavailable')}
            comparison={hasAdverseFindings ? undefined : copy(adverseCount != null
              ? 'audits.opinion_card_comparison'
              : summary?.findings_by_opinion_reason
                ? 'audits.opinion_card_withheld'
                : 'audits.opinion_card_missing')}
            verdict={hasAdverseFindings ? {
              signal: 'alarm',
              word: copy('audits.opinion_card_alarm'),
              rule: copy('audits.opinion_card_comparison'),
              details: null,
            } : undefined}
            source={
              <InfoSheet title={copy('audits.opinion_card_source_title')} trigger={props => (
                <button {...props} type='button' className='audit-receipt'>{copy('audits.source')}</button>
              )}>
                <p>{copy('audits.opinion_card_source_scope')}</p>
                <p>{yearsLabel ?? copy('audits.opinion_card_period_unavailable')}</p>
                <p>{copy('audits.source_limits')}</p>
                <Link href='/sources' className='flex min-h-11 items-center underline underline-offset-4'>{copy('audits.view_sources')}</Link>
              </InfoSheet>
            }
          />
        </div>
      )}

      <div className='flex flex-wrap items-center gap-x-2 text-sm text-neutral-muted'>
        <p>{copy('audits.money_total_note')}</p>
        <InfoSheet title={copy('audits.money_total_title')} trigger={props => (
          <button {...props} type='button' className='audit-control underline'>{copy('audits.money_total_action')}</button>
        )}>
          <p>{copy('audits.money_total_explanation')}</p>
          <p>{copy('audits.money_total_scope')}</p>
        </InfoSheet>
      </div>

      <section aria-labelledby='audit-years-heading' className='min-w-0 space-y-3'>
        <h2 id='audit-years-heading' className='font-display text-xl text-neutral-text'>{copy('audits.years_title')}</h2>
        {trendsLoading ? (
          <p role='status' className='py-8 text-sm text-neutral-muted'>{copy('audits.years_loading')}</p>
        ) : trendsError ? (
          <div className='space-y-2 text-sm'>
            <p role='alert'>{copy('audits.years_error')}</p>
            <button type='button' onClick={() => void retryTrends()} className='audit-control underline'>{copy('audits.retry')}</button>
          </div>
        ) : trends ? <AuditYearBars trends={trends} /> : (
          <p className='text-sm text-neutral-muted'>{copy('audits.years_empty')}</p>
        )}
      </section>

      <AuditRecurringFindings />

      <section aria-labelledby='audit-findings-heading' className='min-w-0 space-y-6' data-audit-findings>
        <div className='space-y-3'>
          <div className='flex items-center justify-between gap-2'>
            <h2 id='audit-findings-heading' ref={findingsHeading} tabIndex={-1} className='scroll-mt-24 font-display text-xl text-gov-dark dark:text-white'>
              {findingsTitle}
            </h2>
            {hasActiveFilters && (
              <button
                onClick={clearFilters}
                className='audit-control'>
                <X className='w-3 h-3' aria-hidden='true' />
                {copy('audits.clear_filters')}
              </button>
            )}
          </div>
          {countyId !== undefined && (
            <Link href='/audits#audit-findings-heading' className='audit-control underline'>
              {copy('audits.view_all_findings')}
            </Link>
          )}

          <AuditFindingFilters filters={filters} fixedCounty={countyId !== undefined} hydrated={filtersHydrated}
            years={yearOptions} sections={typeOptions} opinions={opinionOptions} lang={lang} copy={copy}
            onChange={updateFilter} onRemove={removeFilter} />
        </div>
        <AuditFindingResults key={JSON.stringify(filters)} filters={filters} title={findingsTitle}
          lang={lang} copy={copy} hasActiveFilters={hasActiveFilters} focusHeading={focusFindings} />
      </section>

      {/* Data freshness badge */}
      <DataFreshnessBadge sources="OAG" className="mt-6 justify-center" />
      <ConstitutionLinks articles={[229]} />
    </PageShell>
  );
}
