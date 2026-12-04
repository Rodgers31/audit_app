'use client';

import { TimelinePlot } from '@/components/dashboard/NationalDebtChart';
import { timelineStock } from '@/components/dashboard/homeDebtFacts';
import type { DebtTimelineEntry } from '@/lib/api/debt';
import { registerDateLabel } from '@/lib/debt/registerScope';
import { useLang } from '@/lib/i18n/LangProvider';
import { lastMatchingIndex } from '@/lib/lastMatchingIndex';
import { fmtKES } from '@/lib/utils';
import { ChevronDown } from 'lucide-react';
import { useId, useState } from 'react';

function stockYears(timeline: DebtTimelineEntry[]) {
  const byYear = new Map<number, ReturnType<typeof timelineStock>>();
  for (const row of timeline) {
    if (!Number.isInteger(row.year) || row.year < 1900 || row.year > new Date().getUTCFullYear()) continue;
    const stock = !byYear.has(row.year) && row.qualifications?.total?.publisher === 'Central Bank of Kenya'
      ? timelineStock(row) : null;
    byYear.set(row.year, stock);
  }
  if (byYear.size === 0) return [];
  const years = Array.from(byYear.keys());
  const first = Math.min(...years);
  const last = Math.max(...years);
  return Array.from({ length: last - first + 1 }, (_, index) => {
    const year = first + index;
    const stock = byYear.get(year) ?? null;
    return { year: String(year), stock, total: stock ? stock.value / 1e9 : null };
  });
}

export default function DebtStockHistory({ timeline }: { timeline: DebtTimelineEntry[] }) {
  const { lang, t } = useLang();
  const selectId = useId();
  const [year, selectYear] = useState<string>();
  const rows = stockYears(timeline);
  const latestIndex = lastMatchingIndex(rows, row => row.stock !== null);
  const latest = rows[latestIndex]?.stock;
  const selectedIndex = rows.findIndex(row => row.year === year);
  const selection = selectedIndex < 0 ? latestIndex : selectedIndex;
  const selected = rows[selection];
  const dates = new Map(rows.flatMap(({ year: label, stock }) => stock ? [[label, registerDateLabel(stock.month, lang)]] : []));
  const available = dates.size;
  const previous = rows[latestIndex - 1]?.stock;
  // The latest row may describe a partial year. Compare the same calendar month
  // in consecutive years, and do not substitute an earlier pair for missing data.
  const annualChange = latest && latestIndex === rows.length - 1 && previous && previous.value > 0 &&
    latest.month.slice(5) === previous.month.slice(5)
    ? (latest.value - previous.value) / previous.value * 100 : null;
  const compare = annualChange != null && Number.isFinite(annualChange);
  const locale = lang === 'sw' ? 'sw-KE' : 'en-KE';
  const exact = new Intl.NumberFormat(locale, { maximumFractionDigits: 20 });
  const ticks = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
  const date = (row: typeof rows[number]) => dates.get(row.year) ?? row.year;
  const source = (href: string) => (
    <a href={href} target='_blank' rel='noopener noreferrer' className='audit-receipt break-words'>
      {t('debt.stock.source_link')}
    </a>
  );

  return (
    <section aria-label={t('debt.stock.title')} className='min-w-0 space-y-3'>
      <TimelinePlot rows={rows} metric='total' selected={selection} select={selectYear}
        title='debt.stock.title' empty='debt.stock.empty' dates={dates} stockHistory
        format={value => fmtKES(value * 1e9)}
        axisFormat={value => value === 0 ? '0' : value >= 1000 ? `${ticks.format(value / 1000)}T` : `${ticks.format(value)}B`}>
        {compare && <p className='text-sm text-neutral-muted'>
          {t(annualChange === 0 ? 'debt.stock.same' : annualChange > 0 ? 'debt.stock.rose' : 'debt.stock.fell')
            .replace('{change}', Math.abs(annualChange) < 0.05 ? `<${percent.format(0.001)}` : percent.format(Math.abs(annualChange) / 100))
            .replace('{start}', date(rows[latestIndex - 1]))
            .replace('{end}', date(rows[latestIndex]))}
        </p>}
        {available < rows.length && <p className='text-sm text-neutral-muted'>
          {t('debt.stock.coverage').replace('{count}', String(available)).replace('{total}', String(rows.length))}
        </p>}
        {selected && <div className='flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm'>
          <p aria-live='polite' aria-atomic='true' className='font-semibold text-neutral-text'>
            {date(selected)} · {selected.stock ? fmtKES(selected.stock.value) : t('home.debt.chart_unavailable')}
          </p>
          {selected.stock && source(selected.stock.href)}
        </div>}
      </TimelinePlot>
      {selected && <>
        {rows.length > 1 && <div className='flex flex-wrap items-center gap-2'>
          <label htmlFor={selectId} className='text-sm font-semibold text-neutral-text'>{t('home.debt.chart_year')}</label>
          <div className='relative'>
            <select id={selectId} value={selected.year} onChange={event => selectYear(event.currentTarget.value)}
              onKeyDown={event => {
                if (event.altKey || event.metaKey || event.ctrlKey) return;
                const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
                if (step === 0) return;
                event.preventDefault();
                const next = Math.max(0, Math.min(rows.length - 1, selection + step));
                selectYear(rows[next].year);
              }}
              className='min-h-11 appearance-none rounded border border-neutral-border bg-surface-base pl-3 pr-9 text-base text-neutral-text'>
              {rows.map(row => <option key={row.year} value={row.year}>{row.year}</option>)}
            </select>
            <ChevronDown size={16} aria-hidden='true' className='pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-neutral-text' />
          </div>
        </div>}
        <details>
          <summary className='audit-control w-fit cursor-pointer list-none px-2 underline-offset-2 hover:underline'>
            <ChevronDown size={14} aria-hidden='true' /> {t('foundation.chart_table')}
          </summary>
          <table className='w-full table-fixed border-collapse text-left text-sm text-neutral-text [overflow-wrap:anywhere]'>
            <caption className='sr-only'>{t('home.debt.chart_table')}</caption>
            <thead className='border-b border-neutral-border'>
              <tr>
                <th scope='col' className='w-1/3 py-2 pr-2'>{t('debt.stock.date')}</th>
                <th scope='col' className='py-2 pr-2'>{t('home.debt.chart_nominal_short')}</th>
                <th scope='col' className='py-2'>{t('debt.cost.source')}</th>
              </tr>
            </thead>
            <tbody className='divide-y divide-neutral-border'>
              {rows.map(row => <tr key={row.year} className='align-top'>
                <th scope='row' className='py-2 pr-2 font-medium'>{date(row)}</th>
                <td className='py-2 pr-2 tabular-nums'>
                  {row.stock ? `KES ${exact.format(row.stock.value)}` : t('home.debt.chart_unavailable')}
                </td>
                <td className='py-2'>{row.stock && source(row.stock.href)}</td>
              </tr>)}
            </tbody>
          </table>
        </details>
      </>}
    </section>
  );
}
