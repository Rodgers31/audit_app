'use client';

import FigureEvidence from '@/components/evidence/FigureEvidence';
import LoanInterestNotes from '@/components/debt/LoanInterestNotes';
import InfoTip from '@/components/InfoTip';
import { SkeletonTable } from '@/components/ui/Skeleton';
import InfoSheet from '@/components/ui/InfoSheet';
import { NationalLoan } from '@/lib/api/debt';
import { annualCostCell, annualDebtServiceHeadline, rateCell, sortLoans } from '@/lib/debt/loanInterest';
import { displayLenderName } from '@/lib/debt/lenderName';
import { evidenceUrl } from '@/lib/evidence/qualification';
import { useLang } from '@/lib/i18n/LangProvider';
import type { TranslationKey } from '@/lib/i18n/messages';
import { useNationalLoans } from '@/lib/react-query/useDebt';
import { fmtKES } from '@/lib/utils';
import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import DebtExplainerModal from './DebtExplainerModal';

// fmtKES imported from @/lib/utils — expects raw KES input (Loan table data)

function creditorName(name: string): string {
  // A register row can wrap the creditor in the category shown by the badge.
  // Preserve the spelling and any qualifiers inside that wrapper.
  const clean = displayLenderName(name);
  const creditor = /^(?:Multilateral|Bilateral|Commercial banks)\s*\((.+)\)$/i.exec(clean);
  return creditor?.[1] ?? clean;
}

const TYPE_LABEL: Record<string, TranslationKey> = {
  external_multilateral: 'home.loans.type.multilateral',
  external_bilateral: 'home.loans.type.bilateral',
  external_commercial: 'home.loans.type.commercial',
  domestic_bond: 'home.loans.type.domestic',
  domestic_tbill: 'home.loans.type.tbill',
  domestic_cbk: 'home.loans.type.cbk',
  domestic_legacy: 'home.loans.type.legacy',
};

const VISIBLE_ROWS = 5;

export default function NationalLoansCard() {
  const { t } = useLang();
  const { data, isLoading, error } = useNationalLoans();

  if (isLoading) {
    return <SkeletonTable rows={8} cols={4} />;
  }

  if (error || !data) {
    return (
      <div className='audit-panel p-8 flex flex-col items-center justify-center min-h-[340px]'>
        <p className='text-xs text-neutral-muted'>{t('home.loans.unavailable')}</p>
      </div>
    );
  }

  // The register supplies publisher groupings as well as individual lines.
  // Rank their outstanding balances without combining sources or instruments.
  const rankedLoans = data.loans.filter(
    loan => Number.isFinite(loan.outstanding_numeric) && loan.outstanding_numeric > 0 &&
      creditorName(loan.lender)
  );
  const topLoans = sortLoans(rankedLoans, 'outstanding').slice(0, VISIBLE_ROWS);
  const largestBalance = topLoans[0]?.outstanding_numeric;
  // The published debt-service figure for the current fiscal year, from the
  // same row /fiscal/summary calls current. This card used to total its own
  // rows' "annual cost" — three April-2025 fixture rates × three balances,
  // KES 1.02T — beside rows reading 0.00% (issue #235).
  const service = annualDebtServiceHeadline(data.annual_debt_service);
  const serviceSource = evidenceUrl(data.annual_debt_service?.source?.url);
  const serviceLabel = t('home.loans.annual_service');

  return (
    <section aria-labelledby='home-loans-heading' className='audit-panel overflow-hidden flex flex-col'>
      {/* Header */}
      <div className='bg-surface-elevated px-6 sm:px-8 pt-5 pb-4 border-b border-neutral-border'>
        <div className='flex items-start justify-between gap-3'>
          <div>
            <h2 id='home-loans-heading' className='font-display text-xl text-gov-dark dark:text-white mb-0.5'>{t('home.loans.header_title')}</h2>
            {data.total_loans > 0 && (
              <p className='text-xs text-neutral-muted'>
                {t('home.loans.header_sub')
                  .replace('{n}', String(data.total_loans))
                  .replace('{src}', data.source || '')}
              </p>
            )}
          </div>
          {data.total_loans > 0 && data.source_url && (
            <a
              href={data.source_url}
              target='_blank'
              rel='noopener noreferrer'
              className='inline-flex min-h-11 shrink-0 items-center gap-1 text-xs text-neutral-muted transition-colors hover:text-gov-forest dark:text-emerald-100'>
              {t('home.loans.source_label')} <ExternalLink aria-hidden='true' className='w-3 h-3' />
            </a>
          )}
        </div>
      </div>

      <div className='px-6 sm:px-8 py-5 flex flex-col flex-1'>
        {/* Headline stats */}
        <div className='grid grid-cols-2 gap-3 mb-5'>
          <div className='rounded bg-surface-elevated border border-neutral-border px-4 py-3'>
            <div className='flex flex-wrap items-center gap-1.5 mb-1'>
              <span className='text-xs text-neutral-muted font-medium'>
                {t('home.loans.outstanding')}
              </span>
              <InfoTip term='outstanding' size={11} className='[&>button]:min-h-11 [&>button]:min-w-11' />
              <DebtExplainerModal context='loans' className='min-h-11 min-w-11' />
            </div>
            <span className='font-display text-xl font-semibold text-neutral-text leading-none'>
              {data.total_outstanding != null ? fmtKES(data.total_outstanding) : t('foundation.not_published')}
            </span>
          </div>
          <div className='rounded bg-surface-elevated border border-neutral-border px-4 py-3'>
            <div className='flex flex-wrap items-center gap-1.5 mb-1'>
              <span className='text-xs text-neutral-muted font-medium'>
                {serviceLabel}
              </span>
            </div>
            <p className='font-display text-xl font-semibold leading-none text-neutral-text'
              data-testid='loans-annual-debt-service'>
              {service.value != null ? fmtKES(service.value) : t('foundation.not_published')}
            </p>
            {service.period && (
              <p className='mt-1 text-sm text-neutral-muted'>{service.period}</p>
            )}
            {(service.value != null || data.annual_debt_service?.absent_reason) && (
              <InfoSheet title={serviceLabel} trigger={props => (
                <button {...props} type='button' className='audit-receipt mt-1 text-left'
                  aria-label={`${t('foundation.sources')} · ${serviceLabel}`}>
                  {t('foundation.sources')}
                </button>
              )}>
                <p>{service.title}</p>
                {serviceSource && <a href={serviceSource} target='_blank' rel='noopener noreferrer'
                  className='inline-flex min-h-11 items-center underline underline-offset-4'>
                  {service.sourceTitle ?? t('evidence.open_source')}
                </a>}
              </InfoSheet>
            )}
          </div>
        </div>

        {/* Loan table */}
        {!topLoans.length && <p className='text-xs text-neutral-muted'>{t('home.loans.unavailable')}</p>}
        <ul role='list' aria-label={t('debt.register.sort_balance')} className='divide-y divide-neutral-border border-y border-neutral-border'>
          {topLoans.map((loan: NationalLoan, i: number) => {
            const typeLabel = TYPE_LABEL[loan.lender_type] ?? 'debt.register.other';
            const domestic = loan.lender_type.startsWith('domestic_');
            const external = loan.lender_type.startsWith('external_');
            const category = domestic ? 'debt.lenders.domestic' : external ? 'debt.lenders.external' : null;
            const lender = creditorName(loan.lender);
            // The receipt gives the basis or reason for an absent figure.
            const rate = rateCell(loan);
            const cost = annualCostCell(loan);
            return (
              <li key={loan.record_id ?? loan.id ?? loan.lender + i} className='min-w-0 space-y-1 py-2.5'>
                <div className='flex min-w-0 flex-wrap items-baseline gap-x-3'>
                  <span className='min-w-0 max-w-full text-sm font-semibold text-neutral-text [overflow-wrap:anywhere]'>
                    {lender}
                  </span>
                  <span className='ml-auto shrink-0 text-xs font-bold text-neutral-text tabular-nums'>
                    {fmtKES(loan.outstanding_numeric)}
                  </span>
                </div>
                {largestBalance && (
                  <div aria-hidden='true' className='h-1.5 overflow-hidden rounded-full bg-surface-sunken'>
                    <div
                      className={`h-full rounded-full ${domestic ? 'bg-chart-teal' : external ? 'bg-chart-gold' : 'bg-neutral-muted'}`}
                      style={{ width: `${loan.outstanding_numeric / largestBalance * 100}%` }}
                    />
                  </div>
                )}
                <div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
                  <div className='flex min-w-0 items-center gap-1'>
                    <span className='min-w-0 break-words text-xs text-neutral-muted'>
                      {category && typeLabel !== 'home.loans.type.domestic' && `${t(category)} · `}
                      {t(typeLabel)}
                    </span>
                    {(typeLabel === 'home.loans.type.multilateral' ||
                      typeLabel === 'home.loans.type.bilateral' ||
                      typeLabel === 'home.loans.type.commercial') && (
                      <InfoTip
                        term={
                          typeLabel === 'home.loans.type.multilateral'
                            ? 'multilateral'
                            : typeLabel === 'home.loans.type.bilateral'
                              ? 'bilateral'
                              : 'commercial'
                        }
                        size={10}
                        className='[&>button]:min-h-11 [&>button]:min-w-11'
                      />
                    )}
                  </div>
                  <span className='text-xs text-neutral-muted tabular-nums'>
                    {rate.value != null ? `${rate.value.toFixed(2)}%` : '—'}
                  </span>
                  <span className='text-xs font-semibold text-neutral-text tabular-nums'>
                    {cost.value != null ? fmtKES(cost.value) : '—'}
                    {cost.tag === 'modelled' ? '*' : ''}
                  </span>
                </div>
                <FigureEvidence label={lender} qualifications={loan.qualifications} table='loans' recordId={loan.record_id ?? loan.id}>
                  <LoanInterestNotes loan={loan} />
                </FigureEvidence>
              </li>
            );
          })}
        </ul>

        {/* A published KES 0 (IDS reports no interest paid to a few creditors
            in the year) must not look like the old manufactured zero. */}
        <p className='mt-2 text-xs leading-snug text-neutral-muted'>
          Rate: — where no publisher gives one. Interest: paid in the year World Bank IDS
          reports; * modelled as balance × a published CBK rate. {t('home.loans.open_sources')}
        </p>

        {data.total_loans > 0 && (
          <Link
            href='/debt#loan-register'
            className='mt-3 flex min-h-11 w-full items-center justify-center rounded border border-neutral-border bg-surface-elevated px-4 py-2.5 text-sm font-medium text-neutral-text transition-colors hover:bg-surface-sunken'>
            {t('home.loans.see_all_n').replace('{n}', String(data.total_loans))}
          </Link>
        )}
      </div>
    </section>
  );
}
