'use client';

import { evidenceUrl } from '@/lib/evidence/qualification';
import { useLang } from '@/lib/i18n/LangProvider';
import type { CountyPovertyContext } from '@/types';
import styles from '../../CountyExperience.module.css';

export const POVERTY_MEASURES = ['overall', 'food', 'hardcore', 'gap', 'gini'] as const;
type PovertyMeasure = typeof POVERTY_MEASURES[number];
type Locator = { table: string; pdf_page: number };

export const COUNTY_POVERTY_COPY = {
  en: {
    title: 'KNBS poverty and inequality',
    overall: 'Overall poverty',
    food: 'Food poverty',
    hardcore: 'Hardcore poverty',
    gap: 'Overall poverty gap',
    gini: 'Consumption Gini index',
    population: 'Estimated survey population',
    printed: 'Report and survey definitions',
    basis: '2022 weighted estimates for individuals. Standard errors describe sampling uncertainty.',
    definition: 'Overall poverty covers food and basic non-food needs. Food poverty measures food consumption below the food poverty line. Hardcore poverty measures total consumption below that food poverty line.',
    distribution: 'The poverty gap measures the shortfall from the overall poverty line. The Gini index measures inequality in consumption on a scale from 0 to 100.',
    unavailable: 'Unavailable in this report',
    noError: 'Standard error unavailable',
    error: 'Standard error',
    points: 'pp',
  },
  sw: {
    title: 'Umaskini na ukosefu wa usawa — KNBS',
    overall: 'Umaskini wa jumla',
    food: 'Umaskini wa chakula',
    hardcore: 'Umaskini mkali',
    gap: 'Pengo la umaskini wa jumla',
    gini: 'Faharasa ya Gini ya matumizi',
    population: 'Makadirio ya idadi ya watu ya utafiti',
    printed: 'Ripoti na maana za vipimo',
    basis: 'Makadirio ya watu binafsi ya 2022 yaliyozingatia uzito wa sampuli. Hitilafu za kawaida huonyesha kutokuwa na uhakika kutokana na sampuli.',
    definition: 'Umaskini wa jumla unahusu chakula na mahitaji mengine ya msingi. Umaskini wa chakula hupima matumizi ya chakula yaliyo chini ya mstari wa umaskini wa chakula. Umaskini mkali hupima jumla ya matumizi yaliyo chini ya mstari huo wa chakula.',
    distribution: 'Pengo la umaskini hupima upungufu kutoka mstari wa umaskini wa jumla. Faharasa ya Gini hupima ukosefu wa usawa wa matumizi kwa kipimo cha 0 hadi 100.',
    unavailable: 'Haipatikani katika ripoti hii',
    noError: 'Hitilafu ya kawaida haipatikani',
    error: 'Hitilafu ya kawaida',
    points: 'pointi za asilimia',
  },
  plain: {
    title: 'KNBS poverty and inequality',
    overall: 'Overall poverty',
    food: 'Food poverty',
    hardcore: 'Hardcore poverty',
    gap: 'Overall poverty gap',
    gini: 'Inequality in spending (Gini)',
    population: 'Estimated survey population',
    printed: 'Report and definitions',
    basis: 'The report estimates how many people faced poverty in 2022. A standard error shows how uncertain a survey estimate is.',
    definition: 'Overall poverty covers food and other basic needs. Food poverty means spending too little on food to reach the food poverty line. Hardcore poverty means all spending combined falls below that food poverty line.',
    distribution: 'The poverty gap measures how far people fall below the overall poverty line. The Gini index measures how equally people spend, from 0 to 100.',
    unavailable: 'Unavailable in this report',
    noError: 'Standard error unavailable',
    error: 'Standard error',
    points: 'percentage points',
  },
} as const;

export function povertyObservation(context: CountyPovertyContext, measure: PovertyMeasure) {
  const item = measure === 'gini' ? context.consumption_gini : measure === 'gap' ? context.overall : context[measure];
  const value = measure === 'gini' ? context.consumption_gini?.index_0_100 :
    measure === 'gap' ? context.overall.gap_pct : context[measure].headcount_pct;
  const standardError = measure === 'gini' ? null :
    measure === 'gap' ? context.overall.gap_se_pp : context[measure].headcount_se_pp;
  const standardErrorSource = measure === 'gini' || measure === 'gap'
    ? null : context[measure].standard_error_source;
  return { value: verifiedDecimal(value), standardError: verifiedDecimal(standardError), standardErrorSource, item };
}

function verifiedDecimal(value: string | null | undefined) {
  return typeof value === 'string' && /^\d{1,3}(\.\d{1,2})?$/.test(value) && Number(value) <= 100 ? value : null;
}

function sourceAt(url: string, locator: Locator | null | undefined) {
  const href = evidenceUrl(url);
  return href && locator && Number.isInteger(locator.pdf_page) && locator.pdf_page > 0
    ? `${href.split('#')[0]}#page=${locator.pdf_page}` : undefined;
}

export default function CountyPoverty({ context }: { context: CountyPovertyContext }) {
  const { lang } = useLang();
  const text = COUNTY_POVERTY_COPY[lang];
  const heading = `knbs-poverty-${context.county_code}`;
  const report = evidenceUrl(context.source.url);
  return (
    <section className={styles.section} aria-labelledby={heading}>
      <h3 id={heading} className='font-semibold'>{text.title} · {context.reference_year}</h3>
      <p className='mt-1 text-sm text-neutral-muted'>{text.basis}</p>
      <dl className='mt-2 divide-y divide-neutral-border'>
        {POVERTY_MEASURES.map((measure) => {
          const observation = povertyObservation(context, measure);
          const href = sourceAt(context.source.url, observation.item);
          const seHref = sourceAt(context.source.url, observation.standardErrorSource);
          return (
            <div key={measure} className='grid grid-cols-2 gap-2 py-1 text-sm'>
              <dt className='self-center'>{text[measure]}</dt>
              <dd className='min-w-0 self-center text-right tabular-nums'>
                {observation.value !== null && href ? (
                  <a className='inline-flex min-h-11 items-center font-semibold text-link underline' href={href}
                    aria-label={`${text[measure]} ${observation.value}${measure === 'gini' ? '' : '%'} · ${observation.item?.table}`}>
                    {observation.value}{measure === 'gini' ? '' : '%'}
                  </a>
                ) : <span>{text.unavailable}</span>}
                {measure !== 'gini' && observation.value !== null && (
                  <p className='text-xs text-neutral-muted'>
                    {observation.standardError === null ? text.noError :
                      seHref ? <a className='inline-flex min-h-11 items-center text-link underline' href={seHref}>{text.error} {observation.standardError} {text.points}</a>
                        : `${text.error} ${observation.standardError} ${text.points}`}
                  </p>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      <details className='mt-2 space-y-2 text-sm'>
        <summary className='audit-control inline-flex cursor-pointer'>{text.printed}</summary>
        <p>{text.definition}</p>
        <p>{text.distribution}</p>
        {context.survey_population_thousands !== null && (
          <p>{text.population} · {new Intl.NumberFormat(lang === 'sw' ? 'sw-KE' : 'en-KE').format(context.survey_population_thousands * 1000)}</p>
        )}
        {report && <a className='audit-control inline-flex text-link underline' href={report}>
          {context.source.publisher} · {context.source.title} ({context.source.publication_year})
        </a>}
      </details>
    </section>
  );
}
