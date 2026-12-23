import type { Translation } from '@/lib/i18n/messages';
import { say } from '@/lib/i18n/messages/learnHome';

/**
 * Who does what. Pages are the PDF pages of the Constitution on Parliament's site,
 * and `words` are copied from its Fourth Schedule: Part 1 is national, Part 2 is county.
 */
export interface Problem {
  id: string;
  problem: Translation;
  level: 'county' | 'national';
  /** The office, split where a phone breaks the line */
  office: readonly [Translation, Translation];
  words: string;
  page: number;
  /** Its number in Part 1 or Part 2 */
  item: string;
}

const county = (id: string, problem: Translation, department: Translation, words: string, page: number, item: string): Problem =>
  ({ id, problem, level: 'county', office: [say('The county', 'Idara ya kaunti'), department], words, page, item });
const national = (id: string, problem: Translation, office: Problem['office'], words: string, page: number, item: string): Problem =>
  ({ id, problem, level: 'national', office, words, page, item });

export const PROBLEMS: readonly Problem[] = [
  county('medicine', say('The clinic has no medicine', 'Kliniki haina dawa'), say('health department', 'ya afya'), 'county health facilities and pharmacies', 174, '2(a)'),
  county('ambulance', say('No ambulance came', 'Hakuna ambulensi iliyokuja'), say('health department', 'ya afya'), 'ambulance services', 174, '2(b)'),
  county('rubbish', say('Rubbish is not collected', 'Takataka hazizolewi'), say('environment department', 'ya mazingira'), 'refuse removal, refuse dumps and solid waste disposal', 174, '2(g)'),
  county('taps', say('The taps are dry', 'Mifereji haina maji'), say('water department', 'ya maji'), 'water and sanitation services', 175, '11(b)'),
  county('street-lights', say('Street lights are out', 'Taa za barabarani haziwaki'), say('roads department', 'ya barabara'), 'street lighting', 174, '5(b)'),
  county('local-road', say('Potholes on a local road', 'Mashimo kwenye barabara ya mtaani'), say('roads department', 'ya barabara'), 'county roads', 174, '5(a)'),
  national('highway', say('Potholes on a highway', 'Mashimo kwenye barabara kuu'), [say('Ministry of', 'Wizara ya'), say('Roads and Transport', 'Barabara na Uchukuzi')], 'the construction and operation of national trunk roads', 172, '18(b)'),
  county('nursery', say('The nursery school has no teacher', 'Shule ya chekechea haina mwalimu'), say('education department', 'ya elimu'), 'Pre-primary education', 175, '9'),
  national('secondary', say('The secondary school has no teacher', 'Shule ya sekondari haina mwalimu'), [say('Teachers Service', 'Tume ya Huduma'), say('Commission', 'za Walimu')], 'secondary schools', 172, '16'),
  county('market', say('The market is falling apart', 'Soko linaharibika'), say('trade department', 'ya biashara'), 'markets', 175, '7(a)'),
  national('police', say('The police did not help', 'Polisi hawakusaidia'), [say('National Police', 'Huduma ya Taifa'), say('Service', 'ya Polisi')], 'Police services', 172, '7'),
  national('passport', say('My passport is late', 'Pasipoti yangu imechelewa'), [say('Department of', 'Idara ya'), say('Immigration', 'Uhamiaji')], 'Immigration and citizenship', 172, '3'),
];

export const STEPS = [
  { title: say('Treasury plans it', 'Hazina huipanga'), line: say('It must show Parliament the plan two months before the year starts.', 'Lazima ilionyeshe Bunge mpango miezi miwili kabla ya mwaka kuanza.'), law: { article: 221, page: 130 } },
  { title: say('National Assembly approves it', 'Bunge la Kitaifa huidhinisha'), line: say('It votes on how much ministries can spend.', 'Hupiga kura kuhusu kiasi ambacho wizara zinaweza kutumia.'), law: { article: 95, page: 58 } },
  { title: say('Controller of Budget releases it', 'Mdhibiti wa Bajeti huziachilia'), line: say('Each withdrawal needs approval.', 'Kila utoaji wa pesa unahitaji idhini.'), law: { article: 228, page: 135 } },
  { title: say('Ministries spend it', 'Wizara huzitumia'), line: say('On salaries, services and building.', 'Kwa mishahara, huduma na ujenzi.'), law: null },
  { title: say('Auditor-General checks it', 'Mkaguzi Mkuu hukagua'), line: say('Within six months of the year ending.', 'Ndani ya miezi sita baada ya mwaka kuisha.'), law: { article: 229, page: 135 } },
] as const;

export const JOBS = {
  county: {
    pages: [174, 175],
    items: [
      say('Clinics, pharmacies and ambulances', 'Kliniki, maduka ya dawa na ambulensi'),
      say('Local roads, street lights and parking', 'Barabara za mtaani, taa za barabarani na maegesho'),
      say('Water, drains and rubbish', 'Maji, mitaro na takataka'),
      say('Nursery schools and village polytechnics', 'Shule za chekechea na vyuo vya ufundi vya vijijini'),
      say('Markets and trade licences', 'Masoko na leseni za biashara'),
      say('Farming, livestock and fisheries', 'Kilimo, mifugo na uvuvi'),
      say('Fire fighting', 'Kuzima moto'),
    ],
  },
  national: {
    pages: [172, 173],
    items: [
      say('Police, prisons and courts', 'Polisi, magereza na mahakama'),
      say('Primary, secondary and university education', 'Elimu ya msingi, sekondari na chuo kikuu'),
      say('Highways, railways and airports', 'Barabara kuu, reli na viwanja vya ndege'),
      say('Big referral hospitals', 'Hospitali kubwa za rufaa'),
      say('Passports and citizenship', 'Pasipoti na uraia'),
      say('Defence and foreign affairs', 'Ulinzi na mambo ya nje'),
      say('Money, banks and national planning', 'Pesa, benki na mipango ya kitaifa'),
    ],
  },
} as const;

export const BRANCHES = [
  { article: 95, title: say('Parliament', 'Bunge'), line: say('Makes laws, approves the budget and asks questions about spending.', 'Hutunga sheria, huidhinisha bajeti na huuliza maswali kuhusu matumizi.') },
  { article: 129, title: say('The President and ministries', 'Rais na wizara'), line: say('Run the country and carry out the laws.', 'Huendesha nchi na kutekeleza sheria.') },
  { article: 159, title: say('Courts', 'Mahakama'), line: say('Settle disputes and say what the law means.', 'Husuluhisha migogoro na kueleza maana ya sheria.') },
] as const;

export const ACTIONS = [
  { title: say('Read your county’s report', 'Soma ripoti ya kaunti yako'), line: say('See what the auditor questioned where you live.', 'Ona mkaguzi alihoji nini unakoishi.'), link: { href: '/counties', label: say('Find your county', 'Tafuta kaunti yako') } },
  { title: say('Go to a budget meeting', 'Nenda kwenye mkutano wa bajeti'), line: say('Your county assembly must let people take part.', 'Bunge la kaunti yako lazima liruhusu watu kushiriki.'), law: { article: 196, page: 119 } },
  { title: say('Write to Parliament', 'Andikia Bunge'), line: say('Everyone has the right to petition it.', 'Kila mtu ana haki ya kuliwasilishia ombi.'), law: { article: 119, page: 70 } },
  { title: say('Tell us about a mistake', 'Tuambie kuhusu kosa'), line: say('If a figure looks wrong, we will check it.', 'Ikiwa takwimu inaonekana si sahihi, tutaikagua.'), link: { href: 'mailto:auditgava@gmail.com', label: say('auditgava@gmail.com', 'auditgava@gmail.com') } },
] as const;
