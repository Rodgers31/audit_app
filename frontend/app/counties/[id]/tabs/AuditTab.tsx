'use client';

import UnaccountedFindings from '@/components/accountability/UnaccountedFindings';
import { useLang } from '@/lib/i18n/LangProvider';
import type { CountyComprehensive } from '@/types';
import Link from 'next/link';
import { type ReactNode, useMemo, useState } from 'react';
import styles from '../../CountyExperience.module.css';
import { fmtKES, hasIngestedAudit } from '../shared';
import CountyAuditFindingsList, { CATEGORY_LABELS, STATUS_LABELS } from './CountyAuditFindingsList';
import CountyAuditSummary from './CountyAuditSummary';

export default function AuditTab({ data }: { data: CountyComprehensive }) {
  const { lang, t } = useLang();
  const { audit, missing_funds } = data;
  const [filterCategory, setFilterCategory] = useState<string>('all');

  // Group findings by category for the summary
  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, { count: number; amount: number }>();
    for (const f of audit.findings) {
      const cat = f.category;
      if (!cat) continue;
      const totals = map.get(cat) ?? { count: 0, amount: 0 };
      totals.count += 1;
      // eslint-disable-next-line local/no-zero-fallback-on-published-figure -- accumulator seed, not a published figure
      totals.amount += f.amount_involved ?? 0;
      map.set(cat, totals);
    }
    return Array.from(map).sort((a, b) => b[1].amount - a[1].amount);
  }, [audit.findings]);

  const hasCategories = categoryBreakdown.length > 1;
  const activeCategory = hasCategories && categoryBreakdown.some(([category]) => category === filterCategory)
    ? filterCategory : 'all';
  const filteredFindings = activeCategory === 'all'
    ? audit.findings
    : audit.findings.filter(finding => finding.category === activeCategory);
  const categoryLabel = (category: string) => {
    const label = CATEGORY_LABELS.get(category);
    return label ? t(label) : category;
  };

  const ingested = hasIngestedAudit(audit);
  const auditEntityId = audit.entity_id;
  const countLocale = lang === 'sw' ? 'sw-KE' : 'en-KE';
  const findingsCount = ingested && Number.isSafeInteger(audit.findings_count) && audit.findings_count >= 0
    ? audit.findings_count.toLocaleString(countLocale) : null;
  const seriousCount = ingested && Number.isSafeInteger(audit.by_severity?.critical) && audit.by_severity.critical >= 0
    ? audit.by_severity.critical.toLocaleString(countLocale) : null;
  const statedAmount = typeof audit.total_amount_involved === 'number' && Number.isFinite(audit.total_amount_involved)
    ? fmtKES(audit.total_amount_involved) : null;

  const statusCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const f of audit.findings) {
      const st = f.status?.toLowerCase();
      if (!st || !STATUS_LABELS.has(st)) continue;
      map.set(st, (map.get(st) ?? 0) + 1);
    }
    return map;
  }, [audit.findings]);

  return (
    <div className='space-y-5'>
      {ingested && <CountyAuditSummary countyName={data.name} findings={audit.findings} reportedCount={audit.findings_count} />}
      {/* ── What this means (plain language intro) ── */}
      <div className={styles.note}>
        <h3 className='text-sm font-semibold text-gov-dark dark:text-white mb-1'>
          {t('county.audit.intro_title')}
        </h3>
        <p className='text-xs text-gray-600 dark:text-neutral-muted leading-relaxed'>
          {t('county.audit.intro_body')}
        </p>
      </div>

      {!ingested && (
        <p className='rounded border border-neutral-border bg-surface-sunken px-4 py-3 text-sm text-neutral-muted'>
          {t('county.audit.no_published_findings')}
        </p>
      )}

      <dl className='grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-4'>
        <AuditMetric label={t('county.audit.kpi_total_findings')} value={findingsCount}
          unavailable={t('county.audit.count_unavailable')} />
        <AuditMetric label={t('county.audit.kpi_money_questioned')} value={statedAmount}
          unavailable={t('county.audit.amount_unavailable')}>
          {(audit.period_labels?.length ?? 0) > 0 && <p>{audit.period_labels?.join(', ')}</p>}
          {audit.amount_coverage?.status === 'partial' && (
            <p>{t('county.audit.amount_coverage')
              .replace('{count}', String(audit.amount_coverage.findings_with_amount))
              .replace('{total}', String(audit.amount_coverage.total_findings))}</p>
          )}
        </AuditMetric>
        <AuditMetric label={t('county.audit.kpi_critical_issues')} value={seriousCount}
          unavailable={t('county.audit.count_unavailable')} />
        <AuditMetric label={t('county.audit.kpi_resolved')}
          value={statusCounts.size > 0 ? (statusCounts.get('resolved') ?? 0).toLocaleString(countLocale) : null}
          unavailable={t('county.audit.status_unavailable')} />
      </dl>

      {hasCategories && (
        <div className={styles.section} role='group' aria-label={t('county.audit.findings_by_category')}>
          <h3 className='mb-3 text-sm font-semibold text-neutral-text'>
            {t('county.audit.findings_by_category')}
          </h3>
          <div className='flex flex-wrap items-center gap-2'>
            <button type='button' className='audit-control aria-pressed:border-neutral-text aria-pressed:bg-surface-sunken'
              aria-pressed={activeCategory === 'all'} onClick={() => setFilterCategory('all')}>
              {t('county.audit.show_all_categories')}
            </button>
            {categoryBreakdown.map(([category, { count, amount }]) => (
              <button key={category} type='button'
                className='audit-control min-w-0 max-w-full flex-wrap text-left [overflow-wrap:anywhere] aria-pressed:border-neutral-text aria-pressed:bg-surface-sunken'
                aria-pressed={activeCategory === category}
                onClick={() => setFilterCategory(activeCategory === category ? 'all' : category)}>
                <span>{categoryLabel(category)}</span>
                <span className='text-neutral-muted'>
                  {count} {t(count === 1 ? 'county.audit.finding_singular' : 'county.audit.finding_plural')}
                </span>
                {amount > 0 && <span>{fmtKES(amount)}</span>}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ── Status summary row ── */}
      <div className='flex flex-wrap gap-2'>
        {Array.from(statusCounts).map(([status, count]) => {
          const label = STATUS_LABELS.get(status);
          return (
            <span key={status} className='text-sm text-neutral-muted'>
              {label ? t(label) : status} · {count}
            </span>
          );
        })}
      </div>

      {/* ── Missing funds alert ── */}
      <UnaccountedFindings cases={missing_funds.cases} />

      {typeof auditEntityId === 'number' && Number.isSafeInteger(auditEntityId) && auditEntityId > 0 && (
        <Link href={`/audits/county/${auditEntityId}#audit-findings-heading`} className='audit-control underline'>
          {t('county.audit.open_all_findings')}
        </Link>
      )}
      <CountyAuditFindingsList key={activeCategory} findings={filteredFindings} sourceCases={missing_funds.cases}
        title={activeCategory === 'all'
          ? t('county.audit.all_findings_title')
          : t('county.audit.category_findings_title').replace('{category}', () => categoryLabel(activeCategory))}
      />
    </div>
  );
}


function AuditMetric({ label, value, unavailable, children }: {
  label: string;
  value: string | null;
  unavailable: string;
  children?: ReactNode;
}) {
  return (
    <div className={`${styles.tabMetric} min-w-0`}>
      <dt className='text-sm text-neutral-muted'>{label}</dt>
      <dd className='mt-1 break-words text-neutral-text'>
        {value == null
          ? <p className='text-sm font-semibold'>{unavailable}</p>
          : <p className='audit-figure text-2xl'>{value}</p>}
        {children && <div className='mt-1 space-y-1 text-sm text-neutral-muted'>{children}</div>}
      </dd>
    </div>
  );
}
