'use client';

import DataFreshnessBadge from '@/components/DataFreshnessBadge';
import ConstitutionLinks from '@/components/learn/constitution/ConstitutionLinks';
import InfoSheet from '@/components/ui/InfoSheet';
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
  FileWarning,
  Loader2,
  Shield,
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
  // `0` here would mean "the Auditor-General issued no adverse or disclaimer
  // opinion", which is a strong claim. Absent key -> null (renders "—");
  // present key with value 0 -> a real zero we can stand behind. Credibility
  // audit F21.
  //
  // `findings_by_opinion` is now `null` outright whenever the facet contains
  // no modified opinion at all, because the extraction records a modified
  // opinion in the finding's HEADING ("Basis for Qualified Opinion") and never
  // carries it into the opinion field — so every opinion it can show is a
  // clean one. The keys are the canonical ISA 700 names the API returns.
  const adverseCount = useMemo<number | null>(() => {
    const byOpinion = summary?.findings_by_opinion;
    if (!byOpinion) return null;
    const hasAdverse = 'Adverse Opinion' in byOpinion;
    const hasDisclaimer = 'Disclaimer of Opinion' in byOpinion;
    if (!hasAdverse && !hasDisclaimer) return null;
    return (byOpinion['Adverse Opinion'] || 0) + (byOpinion['Disclaimer of Opinion'] || 0);
  }, [summary]);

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
        {summary?.year_range?.min_year != null && summary?.year_range?.max_year != null && (
          <p className='text-sm text-neutral-muted'>
            {summary.year_range.min_year === summary.year_range.max_year
              ? copy('audits.recorded_year').replace('{year}', String(summary.year_range.min_year))
              : copy('audits.recorded_years').replace('{start}', String(summary.year_range.min_year)).replace('{end}', String(summary.year_range.max_year))}
          </p>
        )}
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

      <div>
        <div className='max-w-xl'>
          <StatCard
            label='Adverse / Disclaimer Opinions'
            value={adverseCount != null ? adverseCount.toLocaleString() : '—'}
            icon={<Shield className='w-5 h-5' />}
            color='red'
            subtitle={
              adverseCount != null
                ? 'Entities whose accounts drew a modified opinion'
                : summary?.findings_by_opinion_reason
                  ? 'Opinion mix withheld — modified opinions are not extracted'
                  : 'Opinion type not captured for this report'
            }
          />
        </div>
      </div>

      {/* Why there is no money total here.
          The two expenditure tiles that used to sit above summed
          `amount_involved`, which the loader fills from any finding paragraph
          containing exactly one `Kshs.` figure
          (backend/seeding/domains/audits/loader.py:165). That rule has no test
          of what the figure MEANS, so the total was dominated by account
          balances quoted as context — trade-payables balances, a procurement
          value against which a 0.03% levy went unremitted, one payroll balance
          counted twice — and the largest single contributor carried the
          Auditor-General's own words "My opinion is not modified in respect of
          this matter". Publishing that sum as "Unsupported Expenditure" was
          credibility-audit finding F1. Withheld until the extraction can
          separate an amount QUESTIONED from an amount DISCUSSED. */}
      <div>
        <div className='rounded-xl border border-neutral-border/60 bg-surface-sunken/40 px-4 py-3.5'>
          <div className='flex items-start gap-2.5'>
            <FileWarning className='w-4 h-4 mt-0.5 flex-shrink-0 text-gov-forest/70 dark:text-emerald-100/70' />
            <p className='text-sm leading-relaxed text-neutral-muted'>
              <span className='font-semibold text-gov-dark dark:text-white'>
                No total money figure is shown.
              </span>{' '}
              The Auditor-General&rsquo;s report does not state a headline
              questioned amount in the machine-readable part of the document, and
              the amounts written inside individual findings are usually the
              account balance under discussion rather than a sum being queried.
              Adding them up would produce a number the report does not support,
              so none is published here.
              <span className='block mt-1.5'>
                An absent total is not a finding that no public money is at
                issue. Individual findings below carry their own amounts and
                page references where the report states them.
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* The "Top 10 Worst Offenders" ranking was withdrawn (credibility audit
          F1/F34). It ordered named State Departments and the Executive Office of
          the President by a "Flagged Amount" built from the same
          amount_involved extraction described above, under a heading that
          called them offenders — while the disclaimer immediately below it says
          these are queries, not proven loss. A ranking by finding COUNT is
          defensible and is what the homepage "Top Ministries Flagged" card
          shows; a ranking by an amount the report never stated is not. */}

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

/* ═══════════════════════════════════════════════════════
   Sub-components
   ═══════════════════════════════════════════════════════ */

function StatCard({
  label,
  value,
  icon,
  color,
  subtitle,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  color: 'red' | 'amber' | 'blue' | 'green';
  subtitle?: string;
}) {
  const colorMap = {
    red: 'bg-red-50 text-red-800 border-red-200/50',
    amber: 'bg-amber-50 text-amber-800 border-amber-200/50',
    blue: 'bg-blue-50 text-blue-800 border-blue-200/50',
    green: 'bg-emerald-50 text-emerald-800 border-emerald-200/50',
  };
  const iconBg = {
    red: 'bg-red-100 text-red-500',
    amber: 'bg-amber-100 text-amber-500',
    blue: 'bg-blue-100 text-blue-500',
    green: 'bg-emerald-100 text-emerald-500',
  };

  return (
    <div className={`rounded-xl p-4 border ${colorMap[color]} transition-shadow hover:shadow-md`}>
      <div className='flex items-start justify-between mb-2'>
        <span className='text-xs font-medium uppercase tracking-wider'>{label}</span>
        <div className={`p-1.5 rounded-lg ${iconBg[color]}`}>{icon}</div>
      </div>
      <div className='font-display text-2xl font-bold tracking-tight'>{value}</div>
      {subtitle && <p className='mt-1 text-xs'>{subtitle}</p>}
    </div>
  );
}
