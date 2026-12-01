'use client';

/**
 * BudgetSourceReconciliation
 *
 * Surfaces the data
 * provenance and known caveats about where the numbers come from so a
 * citizen can trust what they're reading or follow the chain back to the
 * primary documents.
 *
 *   Primary source: Controller of Budget (CoB) — Annual NG-BIRR
 *   Reference:      National Treasury — Appropriation Act / BPS
 *   Caveats:        Personnel Emoluments not always broken out; actuals
 *                   lag 6–9 months; CRA-formula modeling for county lines
 *                   when fresh BIRR data isn't yet available.
 */

import { useAnnualDebtReports } from '@/lib/react-query/useDebt';
import { motion } from 'framer-motion';
import {
  BookOpen,
  Database,
  ExternalLink,
  FileText,
  GitCompareArrows,
  Info,
  Landmark,
} from 'lucide-react';

export interface BudgetMeta {
  data_quality?: string;
  scope_detail?: string;
  quality_notes?: string[];
  source_updated_at?: string;
  covers_through?: string;
}

interface Props {
  meta?: BudgetMeta | null;
  lastUpdated?: string | null;
  fiscalPeriod?: string | null;
}

/**
 * How many of Treasury's Annual Public Debt Reports to list, newest first.
 * The rest are one click away on Treasury's own listing page.
 */
const REPORTS_SHOWN = 6;

function fmtDate(iso?: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('en-KE', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

export default function BudgetSourceReconciliation({
  meta,
  lastUpdated,
  fiscalPeriod,
}: Props) {
  const qualityLabel = meta?.data_quality ?? 'estimated';
  // Discovered from Treasury's listing page, not written here. The four
  // literal links this replaced all returned 404 on 2026-09-26 — Treasury
  // moved from WordPress to Drupal — and the list stopped at FY2025/26
  // (issue #235).
  const { data: apdr, isLoading: apdrLoading, isError: apdrError } = useAnnualDebtReports();
  const apdrReports = apdr?.status === 'success' ? apdr.reports : [];
  const notes = meta?.quality_notes ?? [];

  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.5 }}
      className='rounded-2xl border border-neutral-border/40 bg-white/70 dark:bg-surface-elevated backdrop-blur-sm overflow-hidden'>
      <div className='border-b border-neutral-border/40 bg-gradient-to-r from-gov-sand/40 via-white to-transparent dark:from-surface-elevated/40 dark:via-surface-base/20 dark:to-transparent px-5 sm:px-7 py-4'>
        <div className='flex items-start gap-3'>
          <div className='rounded-lg bg-gov-forest/10 text-gov-forest dark:text-emerald-100 p-2 mt-0.5'>
            <GitCompareArrows size={18} />
          </div>
          <div className='flex-1 min-w-0'>
            <h3 className='font-display text-lg sm:text-xl text-gov-dark dark:text-white leading-tight'>
              Sources &amp; Reconciliation
            </h3>
            <p className='text-xs sm:text-sm text-neutral-muted mt-0.5'>
              Who published these numbers, what they measure, and what they leave out.
            </p>
          </div>
        </div>
      </div>

      <div className='grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-neutral-border/40'>
        {/* Execution / actuals */}
        <div className='p-5 sm:p-6 relative'>
          <div className='absolute top-4 right-4 inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-gov-forest dark:text-emerald-100 bg-gov-forest/10 px-2 py-0.5 rounded-full'>
            <span className='relative flex h-1.5 w-1.5'>
              <span className='animate-ping absolute inline-flex h-full w-full rounded-full bg-gov-forest opacity-60' />
              <span className='relative inline-flex rounded-full h-1.5 w-1.5 bg-gov-forest' />
            </span>
            Actuals
          </div>
          <div className='flex items-center gap-2 mb-2'>
            <Database size={14} className='text-gov-forest dark:text-emerald-100' />
            <span className='text-xs font-semibold uppercase tracking-wider text-gov-forest dark:text-emerald-100'>
              Controller of Budget
            </span>
          </div>
          <div className='font-display text-lg text-gov-dark dark:text-white'>
            Budget Implementation Review
          </div>
          <p className='text-xs text-neutral-muted mt-2 leading-relaxed'>
            Execution rates, sector spend, and county utilisation come from the CoB&apos;s
            quarterly and annual BIRR reports to Parliament, per Article 228(6) of the
            Constitution. Published with a 3–6 month lag after quarter close.
          </p>
          <dl className='mt-4 space-y-1.5 text-[11px]'>
            <div className='flex justify-between gap-3'>
              <dt className='text-neutral-muted'>Source</dt>
              <dd className='text-gov-dark dark:text-white font-medium text-right'>CoB Annual NG-BIRR</dd>
            </div>
            <div className='flex justify-between gap-3'>
              <dt className='text-neutral-muted'>Fetch</dt>
              <dd className='text-gov-dark dark:text-white font-medium text-right'>Quarterly · PDF parsed</dd>
            </div>
            <div className='flex justify-between gap-3'>
              <dt className='text-neutral-muted'>Last updated</dt>
              <dd className='text-gov-dark dark:text-white font-medium text-right'>{fmtDate(lastUpdated)}</dd>
            </div>
          </dl>
        </div>

        {/* Plan / appropriations */}
        <div className='p-5 sm:p-6 relative'>
          <div className='absolute top-4 right-4 inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-gov-gold bg-gov-gold/15 px-2 py-0.5 rounded-full'>
            <BookOpen size={10} />
            Plan
          </div>
          <div className='flex items-center gap-2 mb-2'>
            <FileText size={14} className='text-gov-gold' />
            <span className='text-xs font-semibold uppercase tracking-wider text-gov-gold'>
              National Treasury
            </span>
          </div>
          <div className='font-display text-lg text-gov-dark dark:text-white'>
            Appropriation Act &amp; BPS
          </div>
          <p className='text-xs text-neutral-muted mt-2 leading-relaxed'>
            Headline budget ceilings, fiscal aggregates, revenue targets, and borrowing
            plans come from the Budget Policy Statement and the Appropriation Act passed
            by the National Assembly before each FY begins.
          </p>
          <dl className='mt-4 space-y-1.5 text-[11px]'>
            <div className='flex justify-between gap-3'>
              <dt className='text-neutral-muted'>Source</dt>
              <dd className='text-gov-dark dark:text-white font-medium text-right'>
                National Treasury BPS
              </dd>
            </div>
            <div className='flex justify-between gap-3'>
              <dt className='text-neutral-muted'>Fetch</dt>
              <dd className='text-gov-dark dark:text-white font-medium text-right'>Annual publication</dd>
            </div>
            <div className='flex justify-between gap-3'>
              <dt className='text-neutral-muted'>Covers</dt>
              <dd className='text-gov-dark dark:text-white font-medium text-right'>
                {fiscalPeriod ?? meta?.covers_through ?? '—'}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      {/* APDMR per-FY source strip — makes the debt-service headline traceable */}
      <div className='border-t border-neutral-border/40 bg-surface-base px-5 py-4 dark:bg-surface-elevated sm:px-7'>
        <div className='flex items-start gap-3'>
          <div className='rounded-lg bg-gov-copper/10 text-gov-copper p-2 mt-0.5 flex-shrink-0'>
            <Landmark size={16} />
          </div>
          <div className='flex-1 min-w-0'>
            <div className='flex items-baseline justify-between flex-wrap gap-x-3 gap-y-0.5'>
              <span className='text-sm font-semibold text-gov-dark dark:text-white'>
                Annual Public Debt Reports
              </span>
              <span className='text-xs font-semibold text-neutral-muted'>
                National Treasury
              </span>
            </div>
            <p className='mt-1 text-sm leading-relaxed text-neutral-muted'>
              Treasury&rsquo;s yearly account of public debt and its cost, listed as Treasury
              publishes them. Each links to the report on treasury.go.ke.
            </p>
            {apdrLoading ? (
              <p className='mt-2.5 text-sm text-neutral-muted'>Reading Treasury&rsquo;s listing…</p>
            ) : apdrReports.length > 0 ? (
              <ul className='mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-1.5' data-testid='apdr-links'>
                {apdrReports.slice(0, REPORTS_SHOWN).map((r) => (
                  <li key={r.fiscal_year}>
                    <a
                      href={r.url}
                      target='_blank'
                      rel='noopener noreferrer'
                      className='group flex min-h-11 items-center justify-between gap-2 rounded-md border border-neutral-border/40 bg-surface-base px-2.5 py-1.5 text-xs hover:border-gov-copper/50 hover:bg-gov-copper/5 transition-colors'>
                      <span className='flex items-center gap-2 min-w-0'>
                        <span className='font-semibold text-gov-dark dark:text-white tabular-nums flex-shrink-0'>
                          {r.fiscal_year.replace('FY ', '')}
                        </span>
                        <span className='min-w-0 break-words text-neutral-muted'>{r.title}</span>
                      </span>
                      <ExternalLink
                        size={11}
                        className='text-neutral-muted group-hover:text-gov-copper flex-shrink-0'
                      />
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              // Unavailable is said, not hidden, and the reader still gets the
              // one link that cannot go stale.
              <p className='mt-2.5 text-sm text-neutral-muted' data-testid='apdr-unavailable'>
                Treasury&rsquo;s report listing could not be read just now
                {apdrError ? '' : apdr?.reason ? ` (${apdr.reason.split(':')[0]})` : ''}.
              </p>
            )}
            <a
              href={apdr?.listing_url ?? 'https://www.treasury.go.ke/annual-debt-management-reports-0'}
              target='_blank'
              rel='noopener noreferrer'
              className='mt-2 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-gov-forest dark:text-emerald-300 hover:underline'>
              {apdrReports.length > REPORTS_SHOWN
                ? `All ${apdrReports.length} reports on treasury.go.ke`
                : 'Treasury’s list of Annual Public Debt Reports'}
              <ExternalLink size={11} aria-hidden='true' className='shrink-0' />
            </a>
          </div>
        </div>
      </div>

      {/* Quality / caveats strip */}
      {(notes.length > 0 || meta?.scope_detail) && (
        <div className='border-t border-neutral-border/40 bg-gov-sand/30 px-5 sm:px-7 py-4'>
          <div className='flex items-start gap-3'>
            <div className='rounded-full bg-white dark:bg-surface-base border border-gov-gold/40 text-gov-gold p-1.5 mt-0.5 flex-shrink-0'>
              <Info size={14} />
            </div>
            <div className='flex-1'>
              <div className='flex flex-wrap items-baseline gap-x-2 gap-y-0.5'>
                <span className='text-sm font-semibold text-gov-dark dark:text-white'>
                  Data quality: <span className='capitalize'>{qualityLabel}</span>
                </span>
                <span className='text-xs text-neutral-muted'>
                  What these numbers don&apos;t tell you
                </span>
              </div>
              {meta?.scope_detail && (
                <p className='text-[12px] text-neutral-muted leading-relaxed mt-1'>
                  {meta.scope_detail}
                </p>
              )}
              {notes.length > 0 && (
                <ul className='mt-2 space-y-1.5 text-[11.5px] text-neutral-muted/90 leading-relaxed list-disc pl-4'>
                  {notes.slice(0, 4).map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </motion.section>
  );
}
