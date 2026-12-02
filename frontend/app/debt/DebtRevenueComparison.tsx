'use client';

import { useLang } from '@/lib/i18n/LangProvider';
import type { TranslationKey } from '@/lib/i18n/messages';
import type { RevenueBreakdown } from '@/lib/debt/revenueAllocation';

type Entry = {
  label: TranslationKey;
  amount: number;
  fill: string;
};

export default function DebtRevenueComparison({
  breakdown,
  edition,
  page,
}: {
  breakdown: RevenueBreakdown;
  edition?: string | null;
  page?: string | null;
}) {
  const { lang, t } = useLang();
  const format = new Intl.NumberFormat(lang === 'sw' ? 'sw-KE' : 'en-KE', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const spending: Entry[] = [
    { label: 'debt.revenue.interest', amount: breakdown.interestPerRev, fill: 'bg-signal-alarm' },
    { label: 'debt.revenue.recurrent', amount: breakdown.recPerRev, fill: 'bg-chart-context' },
    { label: 'debt.revenue.development', amount: breakdown.devPerRev, fill: 'bg-chart-teal' },
    { label: 'debt.revenue.counties', amount: breakdown.countiesPerRev, fill: 'bg-chart-blue' },
    { label: 'debt.revenue.contingency', amount: breakdown.contingencyPerRev, fill: 'bg-chart-clay' },
  ];
  const financing: Entry[] = [
    { label: 'debt.revenue.fees', amount: breakdown.aiaPerRev, fill: 'bg-chart-teal' },
    { label: 'debt.revenue.grants', amount: breakdown.grantsPerRev, fill: 'bg-chart-blue' },
    { label: 'debt.revenue.borrowing', amount: breakdown.borrowingPerRev, fill: 'bg-chart-gold' },
  ];
  if (Math.abs(breakdown.cashAdjustmentPerRev) >= 0.05) {
    financing.push({
      label: 'debt.revenue.cash_adjustment',
      amount: breakdown.cashAdjustmentPerRev,
      fill: 'bg-chart-context',
    });
  }
  const gap = breakdown.spendingPerRev - 100;
  const scale = Math.max(100, breakdown.spendingPerRev);
  const width = (amount: number) => `${(amount / scale) * 100}%`;
  // Signed adjustments still appear in the receipt. Only draw a financing
  // stack when the visible, positive pieces add up to the spending gap.
  const financeStack = gap > 0 && financing.every(entry => entry.amount >= 0) &&
    Math.abs(financing.reduce((sum, entry) => sum + entry.amount, 0) - gap) < 0.05;

  const entries = (rows: Entry[]) => (
    <dl className='grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2'>
      {rows.map(entry => (
        <div key={entry.label} className='flex min-w-0 items-baseline gap-2'>
          <span aria-hidden='true' className={`inline-block size-2 shrink-0 rounded-sm ${entry.fill}`} />
          <dt className='min-w-0 break-words text-neutral-muted'>{t(entry.label)}</dt>
          <dd className='ml-auto shrink-0 font-semibold tabular-nums'>{format.format(entry.amount)}</dd>
        </div>
      ))}
    </dl>
  );
  const segments = (rows: Entry[]) => rows.map(entry => (
    <span key={entry.label} className={`h-full shrink-0 ${entry.fill}`} style={{ width: width(entry.amount) }} />
  ));

  return (
    <figure aria-label={t('debt.revenue.comparison')} className='min-w-0 space-y-4 border-t border-neutral-border px-4 py-5 text-neutral-text sm:px-6'>
      <figcaption className='text-base font-semibold'>
        {t('debt.revenue.spending').replace('{amount}', format.format(breakdown.spendingPerRev))}
      </figcaption>
      <div>
        <div className='flex flex-wrap justify-between gap-2 text-sm font-semibold'>
          <span>{t('debt.revenue.collected')}</span>
          <span>KES 100</span>
        </div>
        <div aria-hidden='true' className='mt-1.5 h-5 min-w-0 overflow-hidden rounded-sm bg-surface-sunken'>
          <div className='h-full bg-neutral-text' style={{ width: width(100) }} />
        </div>
      </div>
      <div>
        <p className='text-sm font-semibold'>{t('debt.revenue.spent')}</p>
        <div aria-hidden='true' className='mb-3 mt-1.5 flex h-5 overflow-hidden rounded-sm bg-surface-sunken'>
          {segments(spending)}
        </div>
        {entries(spending)}
      </div>
      {gap > 0 && (
        <div>
          <p className='text-sm leading-relaxed text-neutral-muted'>
            {t('debt.revenue.financing')
              .replace('{gap}', format.format(gap))
              .replace('{sources}', financing.map(entry => `${t(entry.label)} (${format.format(entry.amount)})`).join(', '))}
          </p>
          {financeStack && (
            <div aria-hidden='true' className='mt-1.5 flex h-5 overflow-hidden rounded-sm bg-surface-sunken'>
              <span className='shrink-0 border-r border-neutral-text' style={{ width: width(100) }} />
              {segments(financing)}
            </div>
          )}
        </div>
      )}
      <p className='text-xs leading-relaxed text-neutral-muted'>
        {[t('debt.revenue.issuer'), edition ?? t('debt.revenue.edition'), page].filter(Boolean).join(' · ')}. {t('debt.revenue.basis')}
      </p>
    </figure>
  );
}
