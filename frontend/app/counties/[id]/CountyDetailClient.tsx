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
import CountyReportCard from '@/components/ui/CountyReportCard';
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
import {
  ArrowLeft,
  Clock,
  Ellipsis,
  ExternalLink,
  Grid3x3,
  ShieldAlert,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import SmartBackLink from '@/lib/navigation/SmartBackLink';
import { useReconcileInitialQuery } from '@/lib/navigation/useReconcileInitialQuery';
import { useParams, useSearchParams } from 'next/navigation';
import React, { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { ABSENT, fmtKES, fmtLabel, fmtPop, hasIngestedAudit, pct, Tab } from './shared';
import TabSkeleton from './tabs/TabSkeleton';
import TabErrorBoundary from './tabs/TabErrorBoundary';
import styles from '../CountyExperience.module.css';
import tabStyles from './CountyTabs.module.css';
import CountyDetailSkeleton from './CountyDetailSkeleton';
import CountyHealthScoreDetails from './CountyHealthScoreDetails';

const CountyFollowEmail = dynamic(() => import('@/components/county/CountyFollowEmail'), { ssr: false });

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

const countyActionsLabel = {
  en: 'County actions',
  sw: 'Vitendo vya kaunti',
  plain: 'County actions',
} as const;

function CountyHeaderActions({ countyId, countyName, reportTitle }: {
  countyId: string;
  countyName: string;
  reportTitle: string;
}) {
  const { lang } = useLang();
  const [open, setOpen] = useState(false);
  const popupId = useId();
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !menu.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', dismissOutside);
    return () => document.removeEventListener('pointerdown', dismissOutside);
  }, [open]);

  return (
    <div ref={menu} className='relative shrink-0 print:hidden' onKeyDown={event => {
      if (event.key !== 'Escape' || !open) return;
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    }}>
      <button ref={trigger} type='button' aria-label={countyActionsLabel[lang]}
        aria-expanded={open} aria-controls={popupId} onClick={() => setOpen(current => !current)}
        className='audit-control min-h-11 min-w-11 justify-center px-0'>
        <Ellipsis size={21} aria-hidden='true' />
      </button>
      <div id={popupId} hidden={!open}
        className='absolute right-0 top-full z-30 mt-1 w-max min-w-40 rounded border border-neutral-border bg-surface-base p-2 text-neutral-text shadow-elevated'>
        <div className='grid gap-2'>
          <WatchButton itemType='county' itemId={countyId} label={countyName} className='min-h-11'
            followingDetails={open ? <CountyFollowEmail key={countyId} countyId={countyId} open /> : undefined} />
          <PDFExportButton documentTitle={reportTitle} />
        </div>
      </div>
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

  const scoreQuery = new URLSearchParams(searchParams.toString());
  scoreQuery.set('tab', 'accountability');
  const scoreMethodHref = `/counties/${countyId}?${scoreQuery}`;

  function openScoreMethod(event: React.MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const selectScore = () => {
      handleTabChange('accountability');
      tabButtons.current.accountability?.focus({ preventScroll: true });
    };
    const sheet = event.currentTarget.closest('dialog');
    if (sheet?.open) {
      sheet.addEventListener('close', () => requestAnimationFrame(selectScore), { once: true });
      sheet.close();
    } else {
      selectScore();
    }
  }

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
                    <div className='grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2'>
                      <p className={`col-span-2 ${styles.eyebrow} ${tabStyles.headerContext}`}>{t('county.hero.eyebrow')}</p>
                      <h1 className='min-w-0 break-words'>
                        {data.name} {t('county.page.name_suffix')}
                      </h1>
                      <CountyHeaderActions
                        countyId={countyId}
                        countyName={`${data.name} ${t('county.page.name_suffix')}`}
                        reportTitle={`${data.name} ${t('county.pdf.report_suffix')}`}
                      />
                    </div>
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
                    <div className={styles.detailGrades}>
                      <div className='w-full min-w-0'>
                        <CountyReportCard
                          county={data.name}
                          money={{ score: data.financial_summary.health_score, grade: data.financial_summary.grade }}
                          audit={acctData ? { score: acctData.accountability_score, grade: acctData.accountability_grade } : null}
                          opinion={data.audit.signal?.published_executive_opinion?.code}
                          seriousFindings={hasIngestedAudit(data.audit) ? data.audit.by_severity?.critical : undefined}
                          methodHref={scoreMethodHref}
                          onOpenScore={openScoreMethod}
                          details={<CountyHealthScoreDetails data={data} />}
                          moneyHistory={data.health_history && data.health_history.length >= 2
                            ? <div aria-hidden='true'><Sparkline values={data.health_history.map(({ score }) => score)}
                                width={72} height={14} /></div>
                            : undefined}
                          auditHistory={acctData?.audit_severity_history && acctData.audit_severity_history.length >= 2
                            ? <div aria-hidden='true'><Sparkline values={acctData.audit_severity_history.map(({ score }) => score)}
                                width={72} height={14} /></div>
                            : undefined}
                        />
                      </div>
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
                      value: hasIngestedAudit(data.audit) &&
                        Number.isSafeInteger(data.audit.findings_count) && data.audit.findings_count >= 0
                        ? String(data.audit.findings_count)
                        : ABSENT,
                      tone: data.audit.findings_count > 0 ? 'low' : 'neutral',
                    },
                  ].map((kpi) => {
                    const unavailable = kpi.value === ABSENT;
                    return (
                      <div key={kpi.label}>
                        <strong data-tone={unavailable ? 'neutral' : kpi.tone} data-unavailable={unavailable || undefined}>
                          {unavailable ? t('county.hero.kpi.unavailable') : kpi.value}
                        </strong>
                        <p>{kpi.label}</p>
                      </div>
                    );
                  })}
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
    </>
  );
}
