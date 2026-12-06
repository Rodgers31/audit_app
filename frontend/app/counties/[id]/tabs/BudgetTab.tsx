'use client';

import FigureEvidence from '@/components/evidence/FigureEvidence';
import styles from '../../CountyExperience.module.css';

/**
 * BudgetTab — deep-dive on a county's budget execution and debt position.
 *
 * Shows top-level allocation/spend KPIs, debt breakdown by lender, and
 * pending-bill aging buckets. The sector donut that used to sit between them
 * was withdrawn — see the note further down.
 */
import { useLang } from '@/lib/i18n/LangProvider';
import { useCountyPendingBills } from '@/lib/react-query/useDebt';
import { formatAsAt, pendingBillsNoteLines } from '@/lib/counties/pendingBillsNotes';
import { normalizeCountyName } from '@/lib/counties/regions';
import type { CountyTreasuryPendingBillsHistory } from '@/lib/api/debt';
import { pdfShareSource } from '@/lib/sharing/shareQualifiedFigure';
import {
  agingDistributionSupport,
  agingUnsupportedNote,
  declaresBillLevelDetail,
  normalizeAgingBuckets,
} from '@/lib/debt/pendingBillsAging';
import { useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { CountyComprehensive } from '@/types';
import { FileWarning } from 'lucide-react';
import ModelledDataNote from '@/components/ModelledDataNote';
import { fmtKES, pct } from '../shared';
import CountyDevelopmentMeter from './CountyDevelopmentMeter';
import { countyDevelopmentShare } from './developmentShare';
import KPI from './KPI';

/** Bucket colours, oldest last — kept out of the render so both the bar and
 *  its legend read from one map rather than two copies that can drift. */
const AGING_COLORS: Record<string, string> = {
  '0-30d': '#22c55e',
  '31-90d': '#f59e0b',
  '91-180d': '#f97316',
  '180d+': '#ef4444',
};

function CountyTreasuryHistory({ history }: { history: CountyTreasuryPendingBillsHistory }) {
  const { lang, t } = useLang();
  const date = formatAsAt(history.as_at, lang);
  const number = new Intl.NumberFormat(lang === 'sw' ? 'sw-KE' : 'en-KE');
  const source = pdfShareSource(history.source.url, history.source.page, lang);
  if (!date) return null;
  return (
    <section aria-labelledby='county-treasury-pending-title' className='my-4 space-y-2 rounded-lg border border-neutral-border p-4'>
      <h4 id='county-treasury-pending-title' className='text-sm font-semibold text-neutral-text'>
        {t('county.budget.pending_treasury_title')}
      </h4>
      <p className='font-semibold tabular-nums'>{history.currency} {number.format(history.total_pending)}</p>
      <p className='text-sm text-neutral-muted'>
        {t('county.budget.pending_treasury_date').replace('{date}', date)}
      </p>
      <p className='text-sm text-neutral-muted'>
        {t('county.budget.pending_treasury_assembly').replace('{amount}', `${history.currency} ${number.format(history.assembly_pending)}`)}
      </p>
      {history.component_difference_kes !== 0 && (
        <p className='text-sm text-neutral-muted'>{t('county.budget.pending_treasury_components')}</p>
      )}
      <p className='text-sm text-neutral-muted'>{t('county.budget.pending_treasury_aging')}</p>
      <a className='audit-receipt inline-flex min-h-11 items-center' href={source.url} target='_blank' rel='noopener noreferrer'>
        {t('county.budget.pending_original_report')} · {history.source.table} · {source.location}
      </a>
    </section>
  );
}

export default function BudgetTab({ data }: { data: CountyComprehensive }) {
  const { t } = useLang();
  const { budget, debt } = data;
  const development = countyDevelopmentShare(budget, data.name);
  const search = useSearchParams();
  const requestedDate = search?.get('as_at') || undefined;
  const validDate = !requestedDate || /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) && !Number.isNaN(Date.parse(requestedDate)) && new Date(requestedDate).toISOString().slice(0, 10) === requestedDate;
  const { data: countyPendingBills, isPending, error, refetch } = useCountyPendingBills(data.id.toString(), { enabled: validDate }, requestedDate);
  const treasuryHistory = countyPendingBills?.county_treasury_observation;
  const matchingHistory = validDate && requestedDate && treasuryHistory?.as_at === requestedDate
    && normalizeCountyName(data.name) === 'nandi' ? treasuryHistory : undefined;
  const pendingRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (window.location.hash === '#pending-bills') {
      pendingRef.current?.scrollIntoView?.({ block: 'start' });
      pendingRef.current?.focus({ preventScroll: true });
    }
  }, [requestedDate, countyPendingBills, error]);

  // `/pending-bills/counties/{id}` returns `aging_buckets` and
  // `breakdown_by_type` as OBJECTS, while the response type declares arrays.
  // The two guards here previously read `.length` off those objects, got
  // `undefined`, and rendered nothing — so the fabricated aging bar was held
  // back by a type error rather than by a decision. Normalising the payload
  // without also deciding what may be drawn would have put that bar on all 47
  // county pages; the two land together.
  const raw = countyPendingBills as unknown as
    | {
        total_pending?: number;
        data_source?: unknown;
        aging_buckets?: unknown;
        aging_buckets_absent_reason?: unknown;
        breakdown_by_type?: unknown;
        breakdown_by_type_absent_reason?: unknown;
      }
    | undefined;
  const totalPending = raw?.total_pending ?? null;
  const hasReportedTotal = typeof totalPending === 'number' && Number.isFinite(totalPending) && totalPending > 0;
  const agingBuckets = useMemo(
    () => normalizeAgingBuckets(raw?.aging_buckets, totalPending),
    [raw?.aging_buckets, totalPending]
  );
  const agingSupport = agingDistributionSupport(agingBuckets, raw);
  // The type split is drawn only when the source records a bill type AND the
  // backend does not itself say the rows are unclassified. PR #179 adds that
  // second signal: rows it could not classify land in one `unclassified`
  // bucket with a reason beside them, which is a stated absence, not a split.
  const billDetailDeclared =
    declaresBillLevelDetail(raw?.data_source) === true && !raw?.breakdown_by_type_absent_reason;
  const breakdownByType = useMemo(() => {
    const src = raw?.breakdown_by_type;
    const rows = Array.isArray(src)
      ? src.map((r: any) => ({
          type: String(r?.type ?? ''),
          amount: Number(r?.amount) || 0,
          percentage: Number(r?.percentage) || 0,
        }))
      : src && typeof src === 'object'
        ? Object.entries(src as Record<string, unknown>).map(([type, amount]) => ({
            type,
            amount: Number(amount) || 0,
            percentage: 0,
          }))
        : [];
    return rows.map((r) => ({
      ...r,
      percentage:
        r.percentage || (totalPending && totalPending > 0 ? (r.amount / totalPending) * 100 : 0),
    }));
  }, [raw?.breakdown_by_type, totalPending]);

  return (
    <div className='space-y-5'>
      <FigureEvidence label='county budget observations' labelKey='evidence.label.county_budget' rows={budget.figure_qualifications} table='budget_lines' />
      {/* Top-level budget stats */}
      <div className={styles.section}>
        <h3 className='text-sm font-semibold text-gray-800 dark:text-neutral-text mb-4'>
          {t('county.budget.summary')}
        </h3>
        <div className='grid grid-cols-2 sm:grid-cols-4 gap-y-4 gap-x-6'>
          <KPI
            label={t('county.budget.total_allocated')}
            value={fmtKES(budget.total_allocated)}
            accent='text-blue-700'
          />
          <KPI
            label={t('county.budget.total_spent')}
            value={fmtKES(budget.total_spent)}
            sub={`${pct(budget.utilization_rate)} ${t('county.budget.execution_suffix')}`}
            accent='text-emerald-700'
          />
          <KPI
            label={t('county.budget.development')}
            value={
              development
                ? fmtKES(development.projects)
                : t('county.budget.unavailable')
            }
            sub={development ? undefined : t('county.budget.not_classified')}
            accent='text-amber-700'
          />
          <KPI
            label={t('county.budget.recurrent')}
            value={
              development
                ? fmtKES(development.operations)
                : t('county.budget.unavailable')
            }
            sub={development ? undefined : t('county.budget.not_classified')}
            accent='text-purple-700'
          />
        </div>
      </div>

      <ModelledDataNote budgetSource={budget.source} />

      <CountyDevelopmentMeter share={development} />

      {/* The county "Sector Spending" donut and ranked list were withdrawn
          (credibility audit F11). `sector_breakdown` is not extracted from any
          county publication: across all 47 counties there is exactly ONE
          distinct set of sector shares — Health 25%, Education 20%, Roads 15%,
          Water 10%, Agriculture 8%, Administration 7%, Trade 5%, Environment
          4%, Social 3%, Other 3% — a fixed template applied to each county's
          headline budget. Two counties opened side by side falsify it. The
          per-sector "spent" figures are also mutually inconsistent with the
          county's own total_spent (Baringo's sum is 154% of it). Restore only
          when county sector lines are extracted from CoB CBIRR tables. */}

      {/* Debt breakdown */}
      {debt.breakdown.length > 0 && (
        <div className={styles.section}>
          <h3 className='text-sm font-semibold text-gray-800 dark:text-neutral-text mb-4'>
            {t('county.budget.debt_breakdown')}
          </h3>
          <div className='space-y-3'>
            {debt.breakdown.map((d, i) => {
              const pctOfTotal =
                typeof d.outstanding === 'number' && Number.isFinite(d.outstanding) && d.outstanding >= 0 &&
                typeof debt.total_debt === 'number' && Number.isFinite(debt.total_debt) && debt.total_debt > 0 &&
                d.outstanding <= debt.total_debt
                  ? (d.outstanding / debt.total_debt) * 100
                  : null;
              return (
                <div key={i}>
                  <div className='flex items-center justify-between mb-1'>
                    <span className='text-sm text-gray-700 dark:text-neutral-muted'>
                      {d.lender}
                    </span>
                    <span className='text-sm font-semibold text-gray-900 dark:text-neutral-text tabular-nums'>
                      {fmtKES(d.outstanding)}
                    </span>
                  </div>
                  {pctOfTotal != null && <div className='h-2 bg-gray-100 dark:bg-surface-elevated rounded-full overflow-hidden'>
                    <div
                      className='h-full rounded-full bg-red-400'
                      style={{ width: `${Math.min(pctOfTotal, 100)}%` }}
                    />
                  </div>}
                  <div className='text-xs text-gray-400 dark:text-neutral-muted/80 mt-0.5'>
                    {pct(pctOfTotal)} {t('county.budget.of_total_debt')}
                  </div>
                </div>
              );
            })}
          </div>
          <div className='mt-4 pt-3 border-t border-gray-100 dark:border-neutral-border flex items-center justify-between text-sm'>
            <span className='text-gray-500 dark:text-neutral-muted/80'>
              {t('county.budget.total_debt_label')}
            </span>
            <span className='font-bold text-red-700'>{fmtKES(debt.total_debt)}</span>
          </div>
        </div>
      )}

      {/* County Pending Bills Breakdown */}
      {(requestedDate || countyPendingBills || (debt.pending_bills != null && debt.pending_bills > 0)) && (
        <div id='pending-bills' ref={pendingRef} tabIndex={-1} className={styles.section} style={{ scrollMarginTop: '6rem' }}>
          <div className='flex items-center gap-2 mb-4'>
            <FileWarning size={16} className='text-red-600' />
            <h3 className='text-sm font-semibold text-gray-800 dark:text-neutral-text'>
              {t('county.budget.pending_bills_title')}
            </h3>
            <span className='text-sm font-bold text-red-700 ml-auto'>
              {fmtKES(requestedDate ? totalPending : totalPending ?? debt.pending_bills)}
            </span>
          </div>
          {requestedDate && <p className='text-sm text-gray-600 dark:text-neutral-muted mb-3'>{t('county.budget.pending_as_at').replace('{date}', requestedDate).replace('{county}', data.name)}</p>}
          {!validDate && <p role='alert'>{t('county.budget.pending_invalid_date')}</p>}
          {validDate && requestedDate && isPending && <p role='status'>{t('county.budget.pending_loading_period')}</p>}
          {validDate && error && <p role='alert'>{t('county.budget.pending_load_error')} <button type='button' onClick={() => refetch()}>{t('county.budget.pending_retry')}</button></p>}
          {validDate && requestedDate && !isPending && !error && totalPending === null && (
            <p role='status'>{matchingHistory
              ? t('county.budget.pending_treasury_comparable_unavailable')
              : t('county.budget.pending_date_unavailable').replace('{date}', requestedDate)}</p>
          )}
          {!isPending && !error && matchingHistory && <CountyTreasuryHistory history={matchingHistory} />}
          {countyPendingBills?.pending_bills_source && <p className='text-xs text-gray-600 dark:text-neutral-muted mb-3'>{t('county.budget.pending_source').replace('{publisher}', countyPendingBills.pending_bills_source.publisher ?? t('county.budget.pending_publisher_unknown'))} {countyPendingBills.pending_bills_source.url?.startsWith('https://') && <a className='underline' href={countyPendingBills.pending_bills_source.url} target='_blank' rel='noopener noreferrer'>{t('county.budget.pending_original_report')}</a>}</p>}
          {pendingBillsNoteLines(countyPendingBills?.pending_bills_notes, t, fmtKES).map(note => <p key={note} className='text-xs text-gray-600 dark:text-neutral-muted mb-2'>{note}</p>)}

          {/* Breakdown by type.
              Only drawn when the payload declares a source that records a bill
              type. The loans-table fallback does not: it returns a hardcoded
              `{"supplier_arrears": total}`, so drawing it would put a 100% bar
              under a category nobody assigned. */}
          {billDetailDeclared && breakdownByType.length > 0 && (
            <div className='space-y-2 mb-4'>
              <h4 className='text-xs font-semibold text-gray-500 dark:text-neutral-muted/80 uppercase tracking-wider'>
                {t('county.budget.pending_by_type')}
              </h4>
              {breakdownByType.map((row) => {
                const colors: Record<string, string> = {
                  supplier_arrears: 'bg-red-500',
                  salary: 'bg-blue-500',
                  pension: 'bg-purple-500',
                  statutory: 'bg-amber-500',
                  court_awards: 'bg-orange-500',
                };
                const bgColor =
                  Object.entries(colors).find(([k]) => row.type.toLowerCase().includes(k))?.[1] ||
                  'bg-gray-400';
                return (
                  <div key={row.type}>
                    <div className='flex items-center justify-between mb-0.5'>
                      <span className='text-xs text-gray-700 dark:text-neutral-muted'>
                        {row.type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                      </span>
                      <span className='text-xs font-semibold text-gray-800 dark:text-neutral-text'>
                        {fmtKES(row.amount)}
                      </span>
                    </div>
                    <div className='h-2 bg-gray-100 dark:bg-surface-elevated rounded-full overflow-hidden'>
                      <div
                        className={`h-full rounded-full ${bgColor}`}
                        style={{ width: `${Math.min(row.percentage, 100)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Aging buckets.
              This bar is only drawn on a distribution the payload can support.
              The backend has no aging observation for any county: it falls back
              to the loans table and emits {"0-30d":0,"31-90d":0,"91-180d":0,
              "180d+": total} — an assertion that 100% of the county's unpaid
              bills are past the 180-day mark that sends them to the Pending
              Bills Verification Committee. Drawn, that is a solid red bar and a
              "100.0%" tooltip on all 47 county pages, made of nothing.

              The guard is on the payload, not on the backend's current
              behaviour, so it holds whatever the backend sends next. See
              lib/debt/pendingBillsAging. */}
          {agingSupport.supported ? (
            <div>
              <h4 className='text-xs font-semibold text-gray-500 dark:text-neutral-muted/80 uppercase tracking-wider mb-2'>
                {t('county.budget.pending_aging')}
              </h4>
              <div className='flex h-4 rounded-full overflow-hidden' aria-hidden='true'>
                {agingBuckets.map((bucket) => (
                  <div
                    key={bucket.bucket}
                    className='motion-safe:transition-[width,background-color]'
                    style={{
                      width: `${bucket.percentage}%`,
                      backgroundColor: AGING_COLORS[bucket.bucket] || '#94a3b8',
                    }}
                  />
                ))}
              </div>
              <ul aria-label={t('county.budget.pending_aging')}
                className='mt-2 flex flex-wrap items-center gap-3 text-xs text-neutral-muted'>
                {agingBuckets.map((bucket) => (
                  <li key={bucket.bucket} className='flex flex-wrap items-center gap-1'>
                    <span aria-hidden='true'
                      className='h-2 w-2 shrink-0 rounded-full'
                      style={{
                        backgroundColor: AGING_COLORS[bucket.bucket] || '#94a3b8',
                      }}
                    />
                    <span>
                      {bucket.bucket}: {fmtKES(bucket.amount)}
                    </span>
                    {hasReportedTotal && Number.isFinite(bucket.percentage) && (
                      <span className='tabular-nums'>({bucket.percentage.toFixed(1)}%)</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            agingSupport.reason !== 'no-data' && (
              <div>
                <h4 className='text-xs font-semibold text-gray-500 dark:text-neutral-muted/80 uppercase tracking-wider mb-1.5'>
                  {t('county.budget.pending_aging')}
                </h4>
                <p className='text-xs leading-snug text-gray-500 dark:text-neutral-muted/80'>
                  {agingUnsupportedNote(agingSupport.reason)}
                </p>
              </div>
            )
          )}

          {!requestedDate && !countyPendingBills && debt.pending_bills != null && debt.pending_bills > 0 && (
            <p className='text-xs text-gray-500 dark:text-neutral-muted/80'>
              {t('county.budget.pending_fallback').replace('{amount}', fmtKES(debt.pending_bills))}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
