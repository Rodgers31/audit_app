'use client';

import type { NationalLoan } from '@/lib/api/debt';
import { formatAsAt } from '@/lib/counties/pendingBillsNotes';
import { annualCostCell } from '@/lib/debt/loanInterest';
import { useLang } from '@/lib/i18n/LangProvider';

export default function LoanInterestNotes({ loan }: { loan: NationalLoan }) {
  const { t, lang } = useLang();
  const reported = formatAsAt(loan.reporting_date, lang);
  const maturity = formatAsAt(loan.maturity_date, lang);
  const hasRate = loan.interest_rate_pct != null && Number.isFinite(loan.interest_rate_pct) && loan.interest_rate_pct >= 0;
  const rateBasis = loan.interest_rate_basis === 'auction_yield' ? 'debt.register.rate_yield'
    : loan.interest_rate_basis === 'coupon_weighted_average' ? 'debt.register.rate_coupon' : 'debt.register.basis_not_stated';
  const rateNote = hasRate ? loan.interest_rate_label : loan.interest_rate_absent_reason;
  const rateDate = hasRate ? loan.interest_rate_source?.as_of : null;

  const interest = annualCostCell(loan);
  const hasInterest = interest.value != null && Number.isFinite(interest.value);
  const paidYear = interest.tag?.startsWith('paid ') ? interest.tag.slice(5) : null;
  const interestBasis = loan.annual_service_basis === 'modelled' ? t('debt.register.modelled')
    : loan.annual_service_basis === 'published' ? (
        paidYear ? t('debt.register.paid_in').replace('{year}', paidYear) : t('debt.register.paid')
      ) : t('debt.register.basis_not_stated');
  const interestNote = hasInterest ? loan.annual_service_label : loan.annual_service_absent_reason;

  return (
    <dl className='space-y-2'>
      {reported && (
        <div>
          <dt className='font-semibold'>{t('debt.stock.date')}</dt>
          <dd><time dateTime={loan.reporting_date ?? undefined}>{reported}</time></dd>
        </div>
      )}
      {!reported && maturity && <div>
        <dt className='font-semibold'>{t('debt.register.maturity')}</dt>
        <dd><time dateTime={loan.maturity_date}>{maturity}</time></dd>
      </div>}
      <div>
        <dt className='font-semibold'>{t('debt.register.rate')}</dt>
        <dd>
          <p>{t(hasRate ? rateBasis : 'debt.register.not_published')}</p>
          {rateNote && <p>{rateNote}</p>}
          {rateDate && <p>{t('debt.register.rate_as_of').replace('{date}', () => rateDate)}</p>}
        </dd>
      </div>
      <div>
        <dt className='font-semibold'>{t('debt.register.annual_interest')}</dt>
        <dd>
          <p>{hasInterest ? interestBasis : t('debt.register.not_published')}</p>
          {interestNote && <p>{interestNote}</p>}
        </dd>
      </div>
    </dl>
  );
}
