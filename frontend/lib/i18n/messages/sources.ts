import type { Translation } from '@/lib/i18n/messages';
import { same } from '../words';

/** What the Data and sources page says. */
export const SOURCES_PAGE = {
  title: same('Data and sources', 'Data na vyanzo'),
  line: same('Every figure here comes from a published report. These are the seven publishers we use.', 'Kila takwimu hapa inatoka kwenye ripoti iliyochapishwa. Hawa ndio wachapishaji saba tunaowatumia.'),
  newest: same('The newest report from each publisher', 'Ripoti mpya zaidi ya kila mchapishaji'),
  coverDate: same('The date on each cover is the newest one we show.', 'Tarehe iliyo kwenye kila jalada ndiyo mpya zaidi tunayoonyesha.'),
  missingDates: same('Some dates did not load.', 'Baadhi ya tarehe hazikupakia.'),

  cob: same('Controller of Budget', 'Mdhibiti wa Bajeti'),
  cobGives: same('What counties and ministries were given and spent', 'Pesa ambazo kaunti na wizara zilipewa na kutumia'),
  oag: same('Auditor-General', 'Mkaguzi Mkuu'),
  oagGives: same('What was found when accounts were checked', 'Yaliyopatikana hesabu zilipokaguliwa'),
  treasury: same('National Treasury', 'Hazina ya Taifa'),
  treasuryGives: same('The budget and the national debt', 'Bajeti na deni la taifa'),
  cbk: same('Central Bank', 'Benki Kuu'),
  cbkGives: same('Debt since 2013, bonds and prices', 'Deni tangu 2013, hati fungani na bei za bidhaa'),
  kra: same('Kenya Revenue Authority', 'Mamlaka ya Mapato ya Kenya'),
  kraGives: same('Taxes collected', 'Kodi zilizokusanywa'),
  knbs: same('Bureau of Statistics', 'Shirika la Takwimu'),
  knbsGives: same('Population, prices and growth', 'Idadi ya watu, bei za bidhaa na ukuaji wa uchumi'),
  worldBank: same('World Bank', 'Benki ya Dunia'),
  worldBankGives: same('Loans from abroad', 'Mikopo kutoka nje ya nchi'),

  yearTo: same('Year to {date}', 'Mwaka hadi {date}'),
  monthsTo: same('{count} months to {date}', 'Miezi {count} hadi {date}'),
  everyMonth: same('New one every month', 'Mpya kila mwezi'),
  everyThreeMonths: same('New one every three months', 'Mpya kila miezi mitatu'),
  everyYear: same('New one every year', 'Mpya kila mwaka'),

  how: same('How a figure gets here', 'Jinsi takwimu inavyofika hapa'),
  read: same('We read the report', 'Tunasoma ripoti'),
  readWhy: same('Our program takes the figure from the page it is printed on.', 'Programu yetu huchukua takwimu kwenye ukurasa ilipochapishwa.'),
  check: same('We check it', 'Tunaikagua'),
  checkWhy: same('Totals must match the report’s own total. If they don’t, the figure stays off the site.', 'Jumla lazima ilingane na jumla ya ripoti yenyewe. Isipolingana, takwimu haiwekwi kwenye tovuti.'),
  show: same('We show the page', 'Tunaonyesha ukurasa'),
  showWhy: same('Every figure has a line under it with the publisher and the page.', 'Kila takwimu ina mstari chini yake wenye jina la mchapishaji na ukurasa.'),
  report: same('Report a wrong figure', 'Ripoti takwimu isiyo sahihi'),
  corrections: same('See corrections', 'Tazama masahihisho'),
  download: same('Download the data', 'Pakua data'),
  downloadFailed: same('The data did not load. Try again.', 'Data haikupakia. Jaribu tena.'),
} as const satisfies Record<string, Translation>;
