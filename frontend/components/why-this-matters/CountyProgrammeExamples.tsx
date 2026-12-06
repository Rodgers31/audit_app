'use client';

import { apiClient } from '@/lib/api/axios';
import { apiGet } from '@/lib/api/request';
import { evidenceUrl } from '@/lib/evidence/qualification';
import { useLang } from '@/lib/i18n/LangProvider';
import { useQuery } from '@tanstack/react-query';

const services = ['health', 'education', 'roads'] as const;
type Service = typeof services[number];
type CountyCoverage = 'selected_development_programme' | 'selected_county_programme';
type Comparison = { table: string; page: number; reported_kes: number; difference_kes: number };

type Example = {
  service: Service;
  approved_budget_kes: number;
  actual_expenditure_kes: number;
  locator: { page: number; table: string };
  components_kes?: { actual_development: number };
  development_actual_comparison?: Comparison;
  approved_budget_comparison?: Comparison & { url: string };
};

type Report = {
  status: 'success' | 'no_data';
  coverage: 'selected_development_programmes' | 'selected_county_programmes';
  county_count: number;
  total_counties: number;
  period: string;
  as_at: string;
  counties: {
    county_code: string;
    county_name: string;
    coverage?: CountyCoverage;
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
    namedHeading: 'Selected county spending examples',
    namedDescription: 'The figures cover the rows listed. Each county uses its own source and expenditure basis.',
    namedBudget: 'Approved budget',
    namedActual: 'Reported year-end spending',
    nyeri: { health: 'Health Services and Public Health', education: 'ECDE Management', roads: 'County access and feeder roads improvement' },
    nyeriScope: {
      health: 'This is the department’s subtotal. The county reports Health Services Fund revenue separately.',
      education: 'The education vote reports shared administration, donor support and youth training separately.',
      roads: 'This row covers access and feeder roads. The county reports shared support, buildings and bridges, and municipal works separately.',
    },
    comparison: 'Development spending in Table 6 is KES {actual}. Table 5 (PDF p. {page}) reports KES {reference}, a difference of KES {difference}. The figures here use Table 6.',
    makueni: { health: 'Preventive and promotive health care', education: 'Early childhood development education', roads: 'Road transport' },
    makueniScope: {
      health: 'This is one health programme. The county and Controller of Budget report different totals for the wider health department.',
      education: 'The county reports shared administration, technical training, ICT and internships separately.',
      roads: 'This is the Road Transport sub-programme. Other infrastructure, energy and municipal spending are separate.',
    },
    approvedBudgetComparison: 'Table 7 and the annual implementation report use the same road transport budget. Another schedule in the approved April budget lists KES {reference}, which is KES {difference} higher.',
    approvedBudgetSource: 'Approved April budget · PDF p. {page}',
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
    namedHeading: 'Mifano teule ya matumizi ya kaunti',
    namedDescription: 'Takwimu zinahusu mistari iliyoorodheshwa. Kila kaunti hutumia chanzo na msingi wake wa kuripoti matumizi.',
    namedBudget: 'Bajeti iliyoidhinishwa',
    namedActual: 'Matumizi yaliyoripotiwa hadi mwisho wa mwaka',
    nyeri: { health: 'Huduma za afya na afya ya umma', education: 'Usimamizi wa elimu ya awali', roads: 'Uboreshaji wa barabara za kufikia maeneo na za kuunganisha' },
    nyeriScope: {
      health: 'Hii ni jumla ya idara. Kaunti inaripoti mapato ya Mfuko wa Huduma za Afya kando.',
      education: 'Sehemu ya bajeti ya elimu inaripoti utawala wa pamoja, msaada wa wafadhili na mafunzo ya vijana kando.',
      roads: 'Mstari huu unahusu barabara za kufikia maeneo na za kuunganisha. Kaunti inaripoti usaidizi wa pamoja, majengo na madaraja, na kazi za manispaa kando.',
    },
    comparison: 'Jedwali la 6 linaonyesha matumizi ya maendeleo ya KES {actual}. Jedwali la 5 (PDF, ukurasa wa {page}) linaonyesha KES {reference}, tofauti ya KES {difference}. Takwimu hapa zinatoka Jedwali la 6.',
    makueni: { health: 'Huduma za kinga na uhamasishaji wa afya', education: 'Elimu ya awali kwa watoto', roads: 'Usafiri wa barabarani' },
    makueniScope: {
      health: 'Hii ni programu moja ya afya. Kaunti na Mdhibiti wa Bajeti wanaripoti jumla tofauti kwa idara nzima ya afya.',
      education: 'Kaunti inaripoti utawala wa pamoja, mafunzo ya ufundi, TEHAMA na mafunzo kazini kando.',
      roads: 'Hii ni programu ndogo ya usafiri wa barabarani. Miundombinu mingine, nishati na matumizi ya manispaa yanaripotiwa kando.',
    },
    approvedBudgetComparison: 'Jedwali la 7 na ripoti ya utekelezaji ya mwaka zinatumia bajeti ileile ya usafiri wa barabarani. Jedwali jingine katika bajeti iliyoidhinishwa Aprili linaonyesha KES {reference}, kiasi cha KES {difference} zaidi.',
    approvedBudgetSource: 'Bajeti iliyoidhinishwa Aprili · PDF, ukurasa wa {page}',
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
    namedHeading: 'Examples of county spending',
    namedDescription: 'These figures come from each county’s report. They cover only the rows listed.',
    namedBudget: 'Approved budget',
    namedActual: 'Spending reported by year end',
    nyeri: { health: 'Health Services and Public Health', education: 'Early childhood education management', roads: 'County access and feeder roads improvement' },
    nyeriScope: {
      health: 'This is the department total. The report shows Health Services Fund revenue separately.',
      education: 'The report lists shared support, donor support and youth training separately.',
      roads: 'This line covers access and feeder roads. The report gives shared support, buildings and bridges, and town works their own lines.',
    },
    comparison: 'Table 6 reports KES {actual} in development spending. Table 5 (PDF page {page}) reports KES {reference}, a difference of KES {difference}. This example uses Table 6.',
    makueni: { health: 'Preventing illness and promoting health', education: 'Early childhood education', roads: 'Road transport' },
    makueniScope: {
      health: 'This covers one health programme. The county and Controller of Budget give different figures for the full health department.',
      education: 'The county lists shared administration, technical training, technology and internships separately.',
      roads: 'This covers the road transport line. Other infrastructure, energy and town spending have separate lines.',
    },
    approvedBudgetComparison: 'Table 7 and the annual report give the same budget for road transport. One table in the approved April budget gives KES {reference}, which is KES {difference} higher.',
    approvedBudgetSource: 'Approved April budget · PDF page {page}',
  },
} as const;

function matchesComparison(amount: number | undefined, comparison: Comparison | undefined) {
  return amount != null && Number.isSafeInteger(amount) && comparison != null &&
    Number.isSafeInteger(comparison.reported_kes) && Number.isSafeInteger(comparison.difference_kes) &&
    comparison.reported_kes - amount === comparison.difference_kes &&
    Number.isSafeInteger(comparison.page) && comparison.page > 0;
}

function completeProgrammes(county: Report['counties'][number]) {
  if (!county?.source?.publisher || !evidenceUrl(county.source.url) ||
      !Array.isArray(county.programmes) || county.programmes.length !== services.length) return false;
  if (county.coverage === 'selected_county_programme') {
    if (county.county_code === '019') {
      const health = county.programmes.find(row => row.service === 'health');
      if (!matchesComparison(health?.components_kes?.actual_development, health?.development_actual_comparison)) return false;
    } else if (county.county_code === '017') {
      const roads = county.programmes.find(row => row.service === 'roads');
      const comparison = roads?.approved_budget_comparison;
      if (!comparison || !evidenceUrl(comparison.url) || !matchesComparison(roads?.approved_budget_kes, comparison)) return false;
    } else return false;
  } else if (county.coverage != null && county.coverage !== 'selected_development_programme') return false;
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
  if (data?.status !== 'success' ||
      (data.coverage !== 'selected_development_programmes' && data.coverage !== 'selected_county_programmes') ||
      !Array.isArray(data.counties) || !data.counties.length || data.county_count !== data.counties.length ||
      !Number.isSafeInteger(data.total_counties) || data.total_counties < data.county_count ||
      !data.counties.every(completeProgrammes)) return null;
  const formatKES = new Intl.NumberFormat(lang === 'sw' ? 'sw-KE' : 'en-KE');
  const coverage = text.coverage.replace('{count}', String(data.county_count)).replace('{total}', String(data.total_counties));
  const named = data.coverage === 'selected_county_programmes';
  return (
    <section aria-labelledby='why-county-programme-title' className='min-w-0 space-y-3'>
      <h2 id='why-county-programme-title' className='font-display text-audit-heading font-semibold'>{named ? text.namedHeading : text.heading}</h2>
      <p className='text-sm text-neutral-muted'>{coverage} · {data.period}</p>
      <p className='text-sm text-neutral-muted'>{named ? text.namedDescription : text.description}</p>
      {data.counties.map(county => (
        <div key={county.county_code} className='space-y-2'>
          <h3 className='font-semibold'>{county.county_name}</h3>
          <div className='grid min-w-0 grid-cols-1 gap-3 md:grid-cols-3'>
            {county.programmes.map(row => {
              const namedCounty = county.coverage === 'selected_county_programme';
              const nyeri = namedCounty && county.county_code === '019';
              const makueni = namedCounty && county.county_code === '017';
              const label = nyeri ? text.nyeri[row.service] : makueni ? text.makueni[row.service] : text[row.service];
              const scope = nyeri ? text.nyeriScope[row.service] : makueni ? text.makueniScope[row.service] :
                row.service === 'roads' ? text.roadScope : null;
              const comparison = nyeri && row.development_actual_comparison;
              const budgetComparison = makueni && row.approved_budget_comparison;
              const budgetSource = budgetComparison && evidenceUrl(budgetComparison.url);
              return (
                <section key={row.service} aria-labelledby={`why-programme-${county.county_code}-${row.service}`}
                  className='min-w-0 space-y-2 border-y border-neutral-border py-3'>
                  <h4 id={`why-programme-${county.county_code}-${row.service}`} className='font-semibold'>{label}</h4>
                  {scope && <p className='text-sm text-neutral-muted'>{scope}</p>}
                  <dl className='divide-y divide-neutral-border text-sm'>
                    <div className='flex flex-wrap items-baseline justify-between gap-x-2 py-2'>
                      <dt>{namedCounty ? text.namedBudget : text.budget}</dt><dd className='font-semibold tabular-nums'>KES {formatKES.format(row.approved_budget_kes)}</dd>
                    </div>
                    <div className='flex flex-wrap items-baseline justify-between gap-x-2 py-2'>
                      <dt>{namedCounty ? text.namedActual : text.actual}</dt><dd className='font-semibold tabular-nums'>KES {formatKES.format(row.actual_expenditure_kes)}</dd>
                    </div>
                  </dl>
                  {comparison && row.components_kes && <p className='text-xs text-neutral-muted'>
                    {text.comparison.replace('{actual}', formatKES.format(row.components_kes.actual_development))
                      .replace('{reference}', formatKES.format(comparison.reported_kes))
                      .replace('{difference}', formatKES.format(comparison.difference_kes))
                      .replace('{page}', String(comparison.page))}
                  </p>}
                  {budgetComparison && budgetSource && <p className='text-xs text-neutral-muted'>
                    {text.approvedBudgetComparison.replace('{reference}', formatKES.format(budgetComparison.reported_kes))
                      .replace('{difference}', formatKES.format(budgetComparison.difference_kes))}{' '}
                    <a href={`${budgetSource}#page=${budgetComparison.page}`} className='underline underline-offset-2'>
                      {text.approvedBudgetSource.replace('{page}', String(budgetComparison.page))}
                    </a>
                  </p>}
                  <a className='audit-receipt max-w-full break-words' href={`${evidenceUrl(county.source.url)}#page=${row.locator.page}`}
                    aria-label={`${label} · ${county.source.publisher} · ${row.locator.table}`}>
                    {county.source.publisher} · {row.locator.table}
                  </a>
                </section>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}
