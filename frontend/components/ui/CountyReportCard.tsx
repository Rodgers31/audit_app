'use client';

import Link from 'next/link';
import { useId, type MouseEventHandler, type ReactNode } from 'react';
import { FINANCIAL_HEALTH_BANDS, financialHealthBand } from '@/lib/counties/financialHealth';
import { useLang } from '@/lib/i18n/LangProvider';
import InfoSheet from './InfoSheet';

const auditGrades = ['A', 'B', 'C', 'D', 'F'];
const gradeScale = ['#174a34', '#4b7b63', '#769e88', '#a1bfb0', '#c9dad2'];

interface ReportGrade {
  score?: number | null;
  grade?: string | null;
}

export function roundedCountyScore(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100 ? Math.round(value) : null;
}

export default function CountyReportCard({
  county, money, audit, opinion, seriousFindings, methodHref, onOpenScore, details,
  moneyHistory, auditHistory,
}: {
  county: string;
  money: ReportGrade;
  audit?: ReportGrade | null;
  opinion?: string | null;
  seriousFindings?: number | null;
  methodHref: string;
  onOpenScore?: MouseEventHandler<HTMLAnchorElement>;
  details?: ReactNode;
  moneyHistory?: ReactNode;
  auditHistory?: ReactNode;
}) {
  const { lang, t } = useLang();
  const headingId = useId();
  const number = new Intl.NumberFormat(lang === 'sw' ? 'sw-KE' : 'en-KE');
  const moneyGrade = money.grade ?? financialHealthBand(money.score)?.grade;
  const rows = [{
    id: 'money',
    label: t('foundation.county_money_management'),
    score: roundedCountyScore(money.score),
    band: FINANCIAL_HEALTH_BANDS.findIndex(({ grade }) => grade === moneyGrade),
    grade: moneyGrade,
    history: moneyHistory,
  }];
  if (audit !== undefined) {
    rows.push({
      id: 'audit',
      label: t('counties.audit_record.measure'),
      score: roundedCountyScore(audit?.score),
      band: auditGrades.findIndex(grade => grade === audit?.grade),
      grade: audit?.grade ?? undefined,
      history: auditHistory,
    });
  }
  const opinionKey = opinion === 'clean' || opinion === 'qualified' || opinion === 'adverse' || opinion === 'disclaimer'
    ? opinion : null;
  const hasSeriousCount = typeof seriousFindings === 'number' && Number.isSafeInteger(seriousFindings) && seriousFindings >= 0;

  return (
    <section aria-labelledby={headingId} className='audit-panel min-w-0 space-y-2 p-3'>
      <h3 id={headingId} className='text-sm font-semibold'>
        {t('foundation.county_report_card')}<span className='sr-only'> · {county}</span>
      </h3>
      <dl>
        {rows.map(({ id, label, score, band, grade, history }) => {
          const assessed = band >= 0;
          return (
            <div key={id} data-county-report-grade={id} data-report-letter={assessed ? grade : undefined}
              className='grid min-w-0 grid-cols-[2.5rem_minmax(0,1fr)] items-start gap-2 border-t border-neutral-border py-2'>
              <dt className='col-span-2 flex min-w-0 items-center gap-2 text-sm font-semibold'>
                {assessed && (
                  <span aria-hidden='true' className='flex min-h-9 w-10 shrink-0 items-center justify-center rounded border border-neutral-border bg-surface-sunken font-display text-xl font-semibold'>
                    {grade}
                  </span>
                )}
                {id === 'audit' && onOpenScore ? (
                  <Link href={methodHref} onClick={onOpenScore}
                    className='inline-flex min-h-11 items-center underline underline-offset-4'>
                    {label}
                  </Link>
                ) : label}
              </dt>
              <dd className={assessed ? 'col-start-2 min-w-0 space-y-1 text-sm' : 'col-span-2 text-sm text-neutral-muted'}>
                {assessed ? (
                  <>
                    <p>
                      <span className='sr-only'>{grade} · </span>
                      {t(FINANCIAL_HEALTH_BANDS[band].labelKey)} · <span className='tabular-nums'>
                        {score === null ? t('foundation.not_published') : `${number.format(score)} / 100`}
                      </span>
                    </p>
                    <div aria-hidden='true' className='grid grid-cols-5 gap-1.5'>
                      {gradeScale.map((color, index) =>
                        <span key={color} style={{ backgroundColor: color }}
                          className={`h-2 rounded-sm border border-neutral-border ${band === index ? 'outline outline-2 outline-offset-1 outline-current' : ''}`} />)}
                    </div>
                    {history}
                  </>
                ) : t('county.grade.not_assessed')}
              </dd>
            </div>
          );
        })}
      </dl>
      {opinionKey && <p className='text-sm'>{t(`home.map.legend.${opinionKey}`)}</p>}
      {hasSeriousCount && <p className='text-sm'>{t('foundation.county_serious_findings')
        .replace('{count}', number.format(seriousFindings))}</p>}
      <InfoSheet title={t('foundation.county_grade_method')} trigger={props => (
        <button {...props} type='button' className='audit-control min-w-11 underline underline-offset-4'>
          {t('foundation.county_grade_method')}
        </button>
      )}>
        <p>{t('foundation.grade_basis')}</p>
        {!details && <p>{t('glossary.financial_health.body')}</p>}
        <p>{t('foundation.county_audit_grade_basis')}</p>
        <Link href={methodHref} onClick={onOpenScore} className='audit-control min-w-11 underline underline-offset-4'>
          {t('foundation.county_score_method')}
        </Link>
        {details}
      </InfoSheet>
      {rows.some(({ band }) => band >= 0) && (
        <p className='text-sm text-neutral-muted'>{t('foundation.grade_basis')}</p>
      )}
    </section>
  );
}
