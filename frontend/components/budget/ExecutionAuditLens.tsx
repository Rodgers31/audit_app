'use client';

/**
 * ExecutionAuditLens
 *
 * The audit-focused view of budget execution: for each sector, how much of
 * the approved allocation did the government actually manage to spend, and
 * how much sits UNSPENT at year-end?
 *
 * Sorted by unspent amount DESCENDING so the sector with the biggest
 * gap appears first. Open a row for the basis of the spending measure.
 */

import FigureEvidence from '@/components/evidence/FigureEvidence';
import FigureShareAction from '@/components/sharing/FigureShareAction';
import { useLang } from '@/lib/i18n/LangProvider';
import { shareQualifiedFigure } from '@/lib/sharing/shareQualifiedFigure';
import { fmtKES } from '@/lib/utils';
import { ChevronDown } from 'lucide-react';
import { useId, useMemo, useState } from 'react';

import type { Qualifications } from '@/lib/evidence/qualification';

export interface ExecutionRow {
  qualifications?: Qualifications;
  sector: string;
  allocated: number; // KES — revised gross estimates (see ExecutionMeasure)
  spent: number; // KES — actual expenditure
  unspent: number;
  execution_rate: number; // %
  /** Page of the COB report the row's Sector Summary is on, e.g. "p.94". */
  page_ref?: string | null;
}

/** The document the rows come from (`execution_source`). */
export interface ExecutionSource {
  publisher?: string | null;
  title?: string | null;
  url?: string | null;
}

/** How much of the ministerial budget the rows cover (`execution_coverage`). */
export interface ExecutionCoverage {
  sectors_expected?: number;
  sectors_reported?: number;
  sectors_missing?: string[];
  sector_expenditure_bn?: string | null;
  mda_expenditure_bn?: string | null;
  /** null = not checked; false = the sectors do not sum to the report's MDA total. */
  reconciles?: boolean | null;
}

/** What the rows leave out (`execution_excludes`). */
export interface ExecutionExcludes {
  label: string;
  description: string;
  expenditure_bn: string;
}

interface Props {
  rows: ExecutionRow[];
  /** FY the CoB execution figures actually cover (may lag the page's selected FY). */
  fiscalYear?: string;
  source?: ExecutionSource | null;
  coverage?: ExecutionCoverage | null;
  excludes?: ExecutionExcludes | null;
}

const EXECUTION_SHARE_CELLS = [
  { measure: 'actual_spent', field: 'spent', column: 'Expenditure', label: 'budget.execution.actual_expenditure' },
  { measure: 'allocated_amount', field: 'allocated', column: 'Revised Gross', label: 'budget.execution.revised_gross' },
] as const;

/** Format KSh-billion strings from the API as a currency amount. */
function fmtBn(bn?: string | null): string | null {
  if (bn == null) return null;
  const v = Number(bn);
  if (!Number.isFinite(v)) return null;
  return fmtKES(v * 1_000_000_000);
}

export default function ExecutionAuditLens({ rows, fiscalYear, source, coverage, excludes }: Props) {
  const { t, lang } = useLang();
  const [expanded, setExpanded] = useState<string | null>(null);
  const detailIdPrefix = useId();

  const sorted = useMemo(() => {
    return (rows ?? [])
      .filter((r) => r.allocated > 0)
      .map((r) => ({ ...r }))
      .sort((a, b) => b.unspent - a.unspent);
  }, [rows]);

  const totals = useMemo(() => {
    const alloc = sorted.reduce((s, r) => s + r.allocated, 0);
    const spent = sorted.reduce((s, r) => s + r.spent, 0);
    const unspent = sorted.reduce((s, r) => s + r.unspent, 0);
    const rate = alloc > 0 ? (spent / alloc) * 100 : 0;
    return { alloc, spent, unspent, rate };
  }, [sorted]);

  if (sorted.length === 0) return null;

  // Scale bars to the largest allocation across all sectors (not sorted[0],
  // which is the largest UNSPENT row — those differ whenever a well-funded
  // sector also absorbs well). Using sorted[0] produced >100% widths.
  const maxAlloc = Math.max(...sorted.map((r) => r.allocated), 1);
  const exactKes = new Intl.NumberFormat(lang === 'sw' ? 'sw-KE' : 'en-KE', { maximumFractionDigits: 2 });
  const observations = sorted.flatMap(row => EXECUTION_SHARE_CELLS.map(({ measure, field, column, label }) => {
    const id = `${row.sector}-${measure}`;
    // The annual budget endpoint verifies this cell against the amount on this row.
    const q = row.qualifications?.[measure];
    const entity = q?.identity?.entity_id;
    const value = row[field];
    if (!fiscalYear || !q || !Number.isSafeInteger(entity) || !entity || entity < 1
        || !Number.isFinite(value) || value < 0 || q.source_kind !== 'pdf'
        || q.publisher !== 'Controller of Budget'
        || !/^https:\/\/(www\.)?cob\.go\.ke\//i.test(q.source_url ?? '')
        || q.locator?.cell !== `Sector Summary / Total / ${column}`) return { id, figure: null };
    return {
      id,
      figure: shareQualifiedFigure(q, {
        measure, entity_id: entity, geography: 'KEN', period: fiscalYear, unit: 'KES', basis: 'actual',
        dimensions: { category: row.sector, subcategory: 'Recurrent & Development', line_type: null },
      }, { metric: `Kenya · ${row.sector} · ${t(label)}`, value: `KES ${exactKes.format(value)}` }, lang),
    };
  }));
  const heading = t('budget.execution.heading');

  return (
    <section className='min-w-0 sm:rounded-2xl sm:border sm:border-neutral-border/40 sm:bg-surface-base sm:p-7 sm:shadow-surface'>
      <div className='flex items-start justify-between gap-4 flex-wrap mb-5'>
        <div>
          <div className='text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-muted'>
            The audit lens · execution{fiscalYear ? ` · ${fiscalYear}` : ''}
          </div>
          <h3 className='font-display text-xl sm:text-[22px] text-gov-dark dark:text-white leading-tight mt-0.5'>
            {heading}
          </h3>
          <p className='text-[12.5px] text-neutral-muted mt-1 max-w-2xl'>{t('budget.execution.unspent_explanation')}</p>
          {fiscalYear && (
            <p className='text-[11px] text-neutral-muted mt-1.5 font-medium'>
              Actual expenditure against revised gross estimates for the whole of {fiscalYear} —
              the latest full-year report from the Controller of Budget — and may lag the fiscal
              year selected above.
            </p>
          )}
          {/* What the rows cover and what they leave out. Stated, because a
              total over ministries alone reads as the whole budget otherwise. */}
          {(coverage || excludes) && (
            <p className='text-[11px] text-neutral-muted mt-1 max-w-2xl' data-testid='execution-coverage'>
              {coverage?.sectors_reported != null && coverage?.sectors_expected != null && (
                <>
                  Ministerial spending, {coverage.sectors_reported} of {coverage.sectors_expected}{' '}
                  sectors
                  {coverage.sectors_missing && coverage.sectors_missing.length > 0 && (
                    <> (not shown: {coverage.sectors_missing.join(', ')} — figures did not reconcile)</>
                  )}
                  {/* In billions, as COB prints them: at trillion precision a
                      2.77B gap rounds to "2.21T vs 2.22T" and reads as noise. */}
                  {coverage.reconciles === false && coverage.mda_expenditure_bn && coverage.sector_expenditure_bn && (
                    <>
                      ; the sectors sum to KES {coverage.sector_expenditure_bn}B against the
                      report&apos;s ministerial total of KES {coverage.mda_expenditure_bn}B
                    </>
                  )}
                  .{' '}
                </>
              )}
              {excludes && fmtBn(excludes.expenditure_bn) && (
                <>
                  Excludes {excludes.label} ({fmtBn(excludes.expenditure_bn)} spent:{' '}
                  {excludes.description}).
                </>
              )}
            </p>
          )}
        </div>
        <div className='rounded-lg border border-neutral-border bg-surface-elevated px-4 py-2 text-right'>
          <div className='text-[11px] uppercase tracking-wider font-semibold text-neutral-muted'>
            {t(totals.unspent < 0 ? 'budget.execution.total_above' : 'budget.execution.total_unspent')}
          </div>
          <div className={`font-display text-xl leading-tight tabular-nums ${totals.unspent > 0 ? 'text-signal-caution' : 'text-neutral-text'}`}>
            {fmtKES(Math.abs(totals.unspent))}
          </div>
          <div className='text-[11px] text-neutral-muted leading-tight tabular-nums'>
            across {sorted.length} sectors · {totals.rate.toFixed(1)}% overall execution
          </div>
        </div>
      </div>

      {/* Rows */}
      <div className='space-y-2'>
        {sorted.map((r, i) => {
          const execPct = r.allocated > 0 ? (r.spent / r.allocated) * 100 : 0;
          const allocBarW = (r.allocated / maxAlloc) * 100;
          const isOpen = expanded === r.sector;
          const detailId = `${detailIdPrefix}-${i}`;
          return (
            <div key={r.sector} className='rounded-md border border-neutral-border/30 bg-surface-base'>
              <button
                type='button'
                aria-expanded={isOpen}
                aria-controls={detailId}
                onClick={() => setExpanded(isOpen ? null : r.sector)}
                onKeyDown={event => {
                  if (event.key === 'Escape' && isOpen) setExpanded(null);
                }}
                className='grid min-h-11 w-full grid-cols-[minmax(0,2.1fr)_minmax(0,.8fr)_auto] items-center gap-x-2 gap-y-1.5 rounded-md px-2 py-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gov-forest sm:px-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,.75fr)_minmax(0,.55fr)_auto] lg:gap-x-3'>
                {/* Label */}
                <span className='col-start-1 row-start-1 min-w-0 break-words text-xs font-semibold text-neutral-text sm:text-[13px]'>{r.sector}</span>
                {/* Bar */}
                <span className='col-start-2 row-start-1 grid min-w-0 gap-0.5'>
                  <span className='block text-xs font-semibold text-neutral-text tabular-nums'>{execPct.toFixed(0)}% spent</span>
                  <span
                    aria-hidden='true'
                    className='h-2 overflow-hidden rounded-sm bg-neutral-border/40'
                    style={{ width: `${allocBarW}%` }}>
                    <span
                      className='block h-full rounded-sm bg-[var(--chart-teal)]'
                      style={{ width: `${execPct}%` }}
                    />
                  </span>
                </span>
                {/* Values */}
                <span className='col-start-1 row-start-2 lg:col-start-3 lg:row-start-1 lg:text-right'>
                  <span className='block text-xs font-semibold text-neutral-text tabular-nums'>
                    {fmtKES(r.spent)}
                  </span>
                  <span className='block text-xs text-neutral-muted tabular-nums'>
                    of {fmtKES(r.allocated)}
                  </span>
                </span>
                {/* Gap chip */}
                <span className='col-span-2 col-start-2 row-start-2 text-right lg:col-span-1 lg:col-start-4 lg:row-start-1'>
                  <span className={`text-xs font-semibold tabular-nums ${r.unspent > 0 ? 'text-signal-caution' : 'text-neutral-text'}`}>
                    {fmtKES(Math.abs(r.unspent))}
                  </span>
                  <span className='mt-0.5 block text-xs text-neutral-muted tabular-nums'>
                    {t(r.unspent < 0 ? 'budget.execution.above' : 'budget.execution.unspent')}
                  </span>
                </span>
                <ChevronDown
                  size={14}
                  aria-hidden='true'
                  className={`col-start-3 row-start-1 text-neutral-muted motion-safe:transition-transform lg:col-start-5 ${
                    isOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              <div className='px-4'><FigureEvidence label={`${r.sector} allocation and expenditure`} labelKey='evidence.label.sector_allocation' labelValues={{ sector: r.sector }} qualifications={r.qualifications} /></div>
              <div id={detailId} hidden={!isOpen} className='border-t border-neutral-border/30 px-4 py-3'>
                <p className='text-xs leading-relaxed text-neutral-muted'>{t('budget.execution.readout')}</p>
              </div>
            </div>
          );
        })}
      </div>

      <div className='mt-4 flex flex-wrap items-center gap-x-4 border-t border-neutral-border/30 pt-3 text-xs text-neutral-muted'>
        <FigureShareAction label={heading} observations={observations} />
        <span data-testid='execution-source'>
          Source:{' '}
          {source?.url ? (
            <a href={source.url} target='_blank' rel='noopener noreferrer' className='underline'>
              {source.publisher ?? 'Controller of Budget'} · {source.title ?? 'Budget Implementation Review'}
            </a>
          ) : (
            <>Controller of Budget · Budget Implementation Review</>
          )}
          {' '}· sector summaries, Section 4
        </span>
      </div>
    </section>
  );
}
