'use client';

import { apiClient } from '@/lib/api/axios';
import { apiGet } from '@/lib/api/request';
import { evidenceUrl } from '@/lib/evidence/qualification';
import { useLang } from '@/lib/i18n/LangProvider';
import { useQuery } from '@tanstack/react-query';

const services = ['health', 'education', 'roads'] as const;
type Service = typeof services[number];

type Example = {
  service: Service;
  approved_budget_kes: number;
  actual_expenditure_kes: number;
  locator: { page: number; table: string };
};

type Report = {
  status: 'success' | 'no_data';
  coverage: 'selected_development_programmes';
  county_count: number;
  total_counties: number;
  period: string;
  as_at: string;
  counties: {
    county_code: string;
    county_name: string;
    source: { url: string; publisher: string };
    programmes: Example[];
  }[];
};

const copy = {
  en: {
    heading: 'Selected county development programmes',
    coverage: '{count} of {total} counties covered here',
    description: 'These examples show county-reported development budgets and spending through the end of June. They cover the named programmes.',
    health: 'Health infrastructure and equipment',
    education: 'Early childhood development education',
    roads: 'Road transport',
    roadScope: 'Includes fuel, administration and support services. The report lists public works separately.',
    budget: 'Development budget',
    actual: 'Reported development spending',
  },
  sw: {
    heading: 'Mifano ya programu za maendeleo za kaunti',
    coverage: 'Kaunti {count} kati ya {total} zimejumuishwa hapa',
    description: 'Mifano hii inaonyesha bajeti na matumizi ya maendeleo yaliyoripotiwa na kaunti hadi mwisho wa Juni kwa programu zilizotajwa.',
    health: 'Miundombinu na vifaa vya afya',
    education: 'Elimu ya awali kwa watoto',
    roads: 'Usafiri wa barabarani',
    roadScope: 'Inajumuisha mafuta, utawala na huduma za usaidizi. Ripoti inaorodhesha kazi za umma kando.',
    budget: 'Bajeti ya maendeleo',
    actual: 'Matumizi ya maendeleo yaliyoripotiwa',
  },
  plain: {
    heading: 'Examples of county development spending',
    coverage: 'Examples from {count} of {total} counties',
    description: 'The county report shows what it budgeted and spent on the listed development programmes by the end of June.',
    health: 'Health facilities and equipment',
    education: 'Early childhood education',
    roads: 'Road transport',
    roadScope: 'Includes fuel, administration and support services. The report gives public works a separate line.',
    budget: 'Development budget',
    actual: 'Development spending reported',
  },
} as const;

function completeProgrammes(county: Report['counties'][number]) {
  if (!county?.source?.publisher || !evidenceUrl(county.source.url) ||
      !Array.isArray(county.programmes) || county.programmes.length !== services.length) return false;
  return services.every(service => county.programmes.some(item =>
    item.service === service && item.locator?.table &&
    Number.isSafeInteger(item.locator.page) && item.locator.page > 0 &&
    Number.isSafeInteger(item.approved_budget_kes) && item.approved_budget_kes >= 0 &&
    Number.isSafeInteger(item.actual_expenditure_kes) && item.actual_expenditure_kes >= 0,
  ));
}

export default function CountyProgrammeExamples() {
  const { lang } = useLang();
  const text = copy[lang];
  const { data } = useQuery({
    queryKey: ['county-service-programme-examples'],
    queryFn: async ({ signal }) => (await apiGet<Report>(apiClient, '/sectors/county-programmes', signal)).data,
    staleTime: 0,
    retry: false,
  });
  if (data?.status !== 'success' || data.coverage !== 'selected_development_programmes' ||
      !Array.isArray(data.counties) || !data.counties.length || data.county_count !== data.counties.length ||
      !Number.isSafeInteger(data.total_counties) || data.total_counties < data.county_count ||
      !data.counties.every(completeProgrammes)) return null;
  const formatKES = new Intl.NumberFormat(lang === 'sw' ? 'sw-KE' : 'en-KE');
  const coverage = text.coverage.replace('{count}', String(data.county_count)).replace('{total}', String(data.total_counties));
  return (
    <section aria-labelledby='why-county-programme-title' className='min-w-0 space-y-3'>
      <h2 id='why-county-programme-title' className='font-display text-audit-heading font-semibold'>{text.heading}</h2>
      <p className='text-sm text-neutral-muted'>{coverage} · {data.period}</p>
      <p className='text-sm text-neutral-muted'>{text.description}</p>
      {data.counties.map(county => (
        <div key={county.county_code} className='space-y-2'>
          <h3 className='font-semibold'>{county.county_name}</h3>
          <div className='grid min-w-0 grid-cols-1 gap-3 md:grid-cols-3'>
            {county.programmes.map(row => (
              <section key={row.service} aria-labelledby={`why-programme-${county.county_code}-${row.service}`}
                className='min-w-0 space-y-2 border-y border-neutral-border py-3'>
                <h4 id={`why-programme-${county.county_code}-${row.service}`} className='font-semibold'>{text[row.service]}</h4>
                {row.service === 'roads' && <p className='text-sm text-neutral-muted'>{text.roadScope}</p>}
                <dl className='divide-y divide-neutral-border text-sm'>
                  <div className='flex flex-wrap items-baseline justify-between gap-x-2 py-2'>
                    <dt>{text.budget}</dt><dd className='font-semibold tabular-nums'>KES {formatKES.format(row.approved_budget_kes)}</dd>
                  </div>
                  <div className='flex flex-wrap items-baseline justify-between gap-x-2 py-2'>
                    <dt>{text.actual}</dt><dd className='font-semibold tabular-nums'>KES {formatKES.format(row.actual_expenditure_kes)}</dd>
                  </div>
                </dl>
                <a className='audit-receipt max-w-full break-words' href={`${evidenceUrl(county.source.url)}#page=${row.locator.page}`}
                  aria-label={`${text[row.service]} · ${county.source.publisher} · ${row.locator.table}`}>
                  {county.source.publisher} · {row.locator.table}
                </a>
              </section>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
