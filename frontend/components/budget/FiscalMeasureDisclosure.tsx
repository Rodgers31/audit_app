import type { FiscalMeasureQualification, FiscalTaxObservation, TreasuryPlanEdition } from '@/lib/api/fiscal';
import { useLang } from '@/lib/i18n/LangProvider';

const LABELS: Record<string, string> = {
  appropriated_budget: 'Approved gross budget',
  total_revenue: 'Ordinary revenue, excluding A-i-A and grants',
  tax_revenue: 'Tax revenue',
  non_tax_revenue: 'Non-tax revenue',
  debt_service_cost: 'Debt service, interest and principal',
  debt_service_per_shilling: 'Debt service per KES 100 of ordinary revenue',
};

function formatPlanDate(plan: TreasuryPlanEdition, locale: string): string | null {
  const { document_date: date, document_date_precision: precision } = plan;
  if (typeof date !== 'string' || (precision !== 'month' && precision !== 'day')) return null;

  const iso = precision === 'month' ? `${date}-01` : date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const parsed = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== iso) return null;

  return new Intl.DateTimeFormat(locale, {
    month: 'long', year: 'numeric', timeZone: 'UTC',
    day: precision === 'day' ? 'numeric' : undefined,
  }).format(parsed);
}

export default function FiscalMeasureDisclosure({ qualifications, absentReasons, taxObservation, plans }: {
  qualifications?: Record<string, FiscalMeasureQualification>;
  absentReasons?: Record<string, string>;
  taxObservation?: FiscalTaxObservation | null;
  plans?: TreasuryPlanEdition[];
}) {
  const { t, lang } = useLang();
  const number = new Intl.NumberFormat(lang === 'sw' ? 'sw-KE' : 'en-KE');
  if (!qualifications && !absentReasons && !taxObservation && !plans?.length) return null;
  return (
    <details className='mt-3 text-xs leading-relaxed text-neutral-muted'>
      <summary className='min-h-11 cursor-pointer py-2 font-medium text-gov-forest dark:text-emerald-100'>
        Sources and withheld figures
      </summary>
      <ul className='mt-2 space-y-2'>
        {Object.entries(LABELS).map(([field, label]) => {
          const proof = qualifications?.[field];
          if (proof) return (
            <li key={field}>
              <span className='font-medium'>{label}:</span>{' '}
              {proof.vintage}; printed precision KES {proof.precision_kes.toLocaleString('en-KE')}.{' '}
              <a className='underline' href={proof.source.url} target='_blank' rel='noopener noreferrer'>
                {proof.source.title ?? 'Source document'} · {proof.source.page}
              </a>
            </li>
          );
          if (!absentReasons?.[field]) return null;
          return <li key={field}>{label}: withheld because compatible source evidence is unconfirmed. Missing values are not zero.</li>;
        })}
      </ul>
      {taxObservation && <p className='mt-2'>
        Separate BROP preliminary observation for {taxObservation.fiscal_year}: ordinary revenue KES {taxObservation.ordinary_revenue_billion.toLocaleString('en-KE')}B,
        tax KES {taxObservation.tax_revenue_billion.toLocaleString('en-KE')}B and non-tax KES {taxObservation.non_tax_revenue_billion.toLocaleString('en-KE')}B.
        Printed precision: KES 1B. {taxObservation.disclosure}{' '}
        <a className='underline' href={taxObservation.source.url} target='_blank' rel='noopener noreferrer'>{taxObservation.source.title} · {taxObservation.source.page}</a>
      </p>}
      {!!plans?.length && <div aria-label={t('budget.plans.title')} className='mt-3'>
        <h3 className='font-semibold'>{t('budget.plans.title')}</h3>
        <ul className='space-y-2 pt-1'>
          {plans.map(plan => {
            const framework = plan.stage === 'framework_budget';
            const amount = framework ? plan.cells_kes.expenditure : plan.gross_budget_kes;
            const page = framework ? plan.locator.page : plan.locator.voted;
            const documentDate = formatPlanDate(plan, lang === 'sw' ? 'sw-KE' : 'en-GB');
            const plannedDebtService = !framework && plan.basis === 'cob_gross' && plan.unit === 'KES'
              ? plan.planned_debt_service_kes : null;
            return <li key={plan.stage}>
              <span className='font-medium'>{t(`budget.plans.${plan.stage}`)} · KES {number.format(amount)}</span>{' '}
              <a href={`${plan.source.url}#page=${page}`} className='underline' target='_blank' rel='noopener noreferrer'>
                {t('budget.plans.page').replace('{page}', String(page))}
              </a>
              {!framework && <>{' · '}<a href={`${plan.source.url}#page=${plan.locator.cfs}`} className='underline' target='_blank' rel='noopener noreferrer'>
                {t('budget.plans.cfs').replace('{page}', String(plan.locator.cfs))}
              </a></>}
              {documentDate && <p>{t('budget.plans.document_date').replace('{date}', documentDate)}</p>}
              {typeof plannedDebtService === 'number' && Number.isSafeInteger(plannedDebtService) && plannedDebtService > 0 && (
                <p>{t('budget.plans.planned_debt_service').replace('{amount}', number.format(plannedDebtService))}</p>
              )}
            </li>;
          })}
        </ul>
      </div>}
    </details>
  );
}
