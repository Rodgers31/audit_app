'use client';

import type { DebtHeadlineObservation, DebtHeadlineSource } from '@/lib/api/debt';
import { registerDateLabel } from '@/lib/debt/registerScope';
import { useLang } from '@/lib/i18n/LangProvider';
import { pdfShareSource } from '@/lib/sharing/shareQualifiedFigure';

export default function DebtHeadlineEvidence({ observation }: { observation: DebtHeadlineObservation }) {
  const { lang, t } = useLang();
  const { as_of, precision_kes, scope, source, component_rounding_difference_kes: rounding } = observation;
  const coverage = scope === 'gross_public_and_publicly_guaranteed_debt' ? t('debt.headline.scope_ppg') : scope;
  const format = new Intl.NumberFormat(lang === 'sw' ? 'sw-KE' : 'en-KE', { maximumFractionDigits: 20 });
  const sources = [source, observation.corroboration?.source].filter((item): item is DebtHeadlineSource => !!item);
  return (
    <div className='space-y-1'>
      <p>{t('debt.headline.reporting_date').replace('{date}', () => registerDateLabel(as_of, lang))}</p>
      <p>{t('debt.headline.scope').replace('{scope}', () => coverage)}</p>
      <p>{t('debt.headline.precision').replace('{amount}', () => format.format(precision_kes))}</p>
      {!!rounding && (
        <p>{t('debt.headline.component_rounding').replace('{amount}', () => format.format(Math.abs(rounding)))}</p>
      )}
      <ul>
        {sources.map(report => (
          <li key={`${report.url}#${report.page}`}>
            <a href={pdfShareSource(report.url, report.page, lang).url} target='_blank' rel='noopener noreferrer'
              className='inline-flex min-h-11 items-center break-words underline underline-offset-4'>
              {t('debt.headline.source_page').replace('{title}', () => report.title).replace('{page}', String(report.page))}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
