'use client';

import { useId } from 'react';
import { useLang } from '@/lib/i18n/LangProvider';
import type { CountyGcpHistory } from '@/types';

export const COUNTY_PRODUCT_COPY = {
  en: {
    title: 'Gross county product',
    description: 'Value of goods and services produced in the county.',
    current: 'Current prices',
    constant: '2016 prices',
    provisional: 'Provisional',
    revised: 'Revised',
    history: 'Past years and source',
    year: 'Year',
    source: 'KNBS 2025 Gross County Product',
  },
  sw: {
    title: 'Pato la kaunti',
    description: 'Thamani ya bidhaa na huduma zinazozalishwa katika kaunti.',
    current: 'Bei za mwaka husika',
    constant: 'Bei za mwaka 2016',
    provisional: 'Ya muda',
    revised: 'Imerekebishwa',
    history: 'Miaka iliyopita na chanzo',
    year: 'Mwaka',
    source: 'KNBS Pato la Kaunti 2025',
  },
  plain: {
    title: 'County economic output',
    description: 'Value of goods and services produced in the county.',
    current: 'Prices that year',
    constant: '2016 prices',
    provisional: 'Early estimate',
    revised: 'Updated',
    history: 'Past years and source',
    year: 'Year',
    source: 'KNBS 2025 Gross County Product',
  },
};

export default function CountyProductHistory({ history }: { history: CountyGcpHistory }) {
  const { lang } = useLang();
  const strings = COUNTY_PRODUCT_COPY[lang];
  const title = useId();
  const number = new Intl.NumberFormat(lang === 'sw' ? 'sw-KE' : 'en-KE');
  const pairs = Array.from(new Set(history.observations.map(observation => observation.year))).sort((a, b) => b - a)
    .flatMap(year => {
      const current = history.observations.find(observation => observation.year === year && observation.price_basis === 'current_prices');
      const constant = history.observations.find(observation => observation.year === year && observation.price_basis === 'constant_2016_prices' && observation.base_year === 2016);
      return current && constant && current.vintage === constant.vintage ? [{ year, current, constant }] : [];
    });
  const latest = pairs[0];
  if (!latest) return null;

  const amount = (value: number) => `KES ${number.format(value)}`;
  return (
    <section className='min-w-0 space-y-2 rounded-lg border border-neutral-border p-3 text-sm' aria-labelledby={title}>
      <h3 id={title} className='font-semibold'>{strings.title} · {latest.year}</h3>
      <p className='text-neutral-muted'>{strings.description} {strings[latest.current.vintage]}.</p>
      <dl className='grid gap-2 min-[360px]:grid-cols-2'>
        <div><dt>{strings.current}</dt><dd className='font-semibold tabular-nums'>{amount(latest.current.amount_kes)}</dd></div>
        <div><dt>{strings.constant}</dt><dd className='font-semibold tabular-nums'>{amount(latest.constant.amount_kes)}</dd></div>
      </dl>
      <details className='border-t border-neutral-border'>
        <summary className='min-h-11 cursor-pointer py-3 font-semibold'>{strings.history}</summary>
        <div className='space-y-2'>
          <p className='text-neutral-muted'>{strings.source}</p>
          <table className='w-full table-fixed text-left text-xs [overflow-wrap:anywhere]'>
            <thead>
              <tr>
                <th scope='col' className='w-1/5'>{strings.year}</th>
                <th scope='col' className='pr-2'>{strings.current}</th>
                <th scope='col'>{strings.constant}</th>
              </tr>
            </thead>
            <tbody>
              {pairs.map(({ year, current, constant }) => (
                <tr key={year} className='border-t border-neutral-border align-top'>
                  <th scope='row' className='py-2 pr-2'>
                    {year}<span className='block font-normal text-neutral-muted'>{strings[current.vintage]}</span>
                  </th>
                  {[current, constant].map(observation => (
                    <td key={observation.price_basis} className='pr-2'>
                      <a className='inline-flex min-h-11 flex-col justify-center text-link underline tabular-nums'
                        href={`${history.source.url}#page=${observation.pdf_page}`}>
                        {amount(observation.amount_kes)}
                        <span className='block text-neutral-muted'>{observation.table} · PDF {observation.pdf_page}</span>
                      </a>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
