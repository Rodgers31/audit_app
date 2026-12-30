import type { Lang } from '@/lib/i18n/messages';

/**
 * One thing the auditor questioned in each group of ministries, picked by hand.
 *
 * No route sends these picks, so they live here with their proof. Each was read
 * in the report: `quote` is the auditor's own words on `page`, and `printed` is
 * the sum as it stands on `amountPage` (PDF pages). `key` is the same finding
 * in the audit records. The biggest sum isn't always the fairest example, so
 * these are not sorted by size.
 */
export interface AuditorPick {
  group: string;
  key: string;
  office: Record<'en' | 'sw', string>;
  title: Record<'en' | 'sw', string>;
  quote: string;
  page: number;
  kes: number;
  printed: string;
  amountPage: number;
  label: Record<'en' | 'sw', string>;
  /** False when the sum itself is not in doubt, such as what a building cost. It is then not red. */
  inQuestion: boolean;
}

export const AUDIT_REPORT = {
  publisher: { en: 'Auditor-General', sw: 'Mkaguzi Mkuu' },
  title: 'Report of the Auditor-General on National Government for the year 2024/2025',
  year: '2024/25',
  url: 'https://oagkenya.go.ke/audit-reports/auditor-general-s-report-on-national-government/view',
} as const satisfies { publisher: Record<Exclude<Lang, 'plain'>, string>; title: string; year: string; url: string };

const IN_QUESTION = { en: 'Amount in question', sw: 'Kiasi kinachohojiwa' };

export const AUDITOR_PICKS: readonly AuditorPick[] = [
  {
    group: 'education', key: 'oag:d8c72b4fbda2:p245:716',
    office: { en: 'Basic Education', sw: 'Elimu ya Msingi' },
    title: { en: 'Money for pupils, with the numbers not checked', sw: 'Pesa za wanafunzi, bila idadi yao kuthibitishwa' },
    quote: 'Management did not provide for audit review evidence of the students’ enrollment data in NEMIS having been verified',
    page: 245, kes: 92_806_469_242, printed: '92,806,469,242', amountPage: 245, label: IN_QUESTION, inQuestion: true,
  },
  {
    group: 'energy-roads-ict', key: 'oag:d8c72b4fbda2:p539:1694',
    office: { en: 'Energy', sw: 'Nishati' },
    title: { en: 'Rent for geothermal land not collected', sw: 'Kodi ya ardhi ya mvuke haikukusanywa' },
    quote: 'the State Department had not collected geothermal rental license revenue from twelve (12) companies',
    page: 539, kes: 1_474_293_587, printed: '1,474,293,587', amountPage: 539,
    label: { en: 'Not collected', sw: 'Hazikukusanywa' }, inQuestion: true,
  },
  {
    group: 'public-administration', key: 'oag:d8c72b4fbda2:p15:7',
    office: { en: 'The National Treasury', sw: 'Hazina ya Taifa' },
    title: { en: 'Sent to pay bills that a department had not declared', sw: 'Zilitumwa kulipa madeni ambayo idara haikuwa imetangaza' },
    quote: 'the subject State Department had no pending bills declared in the previous year’s audited financial statements',
    page: 16, kes: 1_884_170_000, printed: '1,884,170,000', amountPage: 16, label: IN_QUESTION, inQuestion: true,
  },
  {
    group: 'justice-law-order', key: 'oag:d8c72b4fbda2:p142:375',
    office: { en: 'National Police Service', sw: 'Huduma ya Taifa ya Polisi' },
    title: { en: 'A police hospital finished in 2022/23, not handed over', sw: 'Hospitali ya polisi iliyokamilika 2022/23, haijakabidhiwa' },
    quote: 'official handing over of the hospital had not been done',
    page: 142, kes: 1_233_628_135, printed: '1,233,628,135', amountPage: 142,
    label: { en: 'What it cost', sw: 'Gharama yake' }, inQuestion: false,
  },
  {
    group: 'national-security', key: 'oag:d8c72b4fbda2:p188:556',
    office: { en: 'Ministry of Defence', sw: 'Wizara ya Ulinzi' },
    title: { en: 'A Nairobi hospital that stopped at 20% built', sw: 'Hospitali ya Nairobi iliyokwama ikiwa 20%' },
    quote: 'the contractor was not on site and no work was ongoing',
    page: 188, kes: 2_902_054_096, printed: '2,902,054,096', amountPage: 188,
    label: { en: 'Paid or approved so far', sw: 'Zilizolipwa au kuidhinishwa hadi sasa' }, inQuestion: true,
  },
  {
    group: 'health', key: 'oag:d8c72b4fbda2:p266:779',
    office: { en: 'Medical Services', sw: 'Huduma za Matibabu' },
    title: { en: 'A 1995 malaria drugs bill, grown from KES 1.16B', sw: 'Deni la dawa za malaria la 1995, lililokua kutoka KES 1.16B' },
    quote: 'The amount had escalated to Kshs.15,250,000,000 as at 30 June, 2025 due to accrued interest.',
    page: 266, kes: 15_250_000_000, printed: '15,250,000,000', amountPage: 266,
    label: { en: 'Owed on 30 June 2025', sw: 'Deni kufikia 30 Juni 2025' }, inQuestion: true,
  },
  {
    group: 'agriculture', key: 'oag:d8c72b4fbda2:p628:1976',
    office: { en: 'Agriculture', sw: 'Kilimo' },
    title: { en: 'Taken out of an unused bank account', sw: 'Zilitolewa kwenye akaunti ya benki isiyotumika' },
    quote: 'This indicates probable loss of public funds totalling Kshs.275,000,000.',
    page: 628, kes: 275_000_000, printed: '275,000,000', amountPage: 628,
    label: { en: 'Probably lost', sw: 'Huenda zimepotea' }, inQuestion: true,
  },
  {
    group: 'environment-water', key: 'oag:d8c72b4fbda2:p450:1407',
    office: { en: 'Water and Sanitation', sw: 'Maji na Usafi wa Mazingira' },
    title: { en: 'A new school borehole with no water', sw: 'Kisima kipya cha shule kisicho na maji' },
    quote: 'physical verification conducted in July, 2025 revealed that the borehole did not have water.',
    page: 451, kes: 9_270_830, printed: '9,270,830', amountPage: 451,
    label: { en: 'Paid', sw: 'Zilizolipwa' }, inQuestion: true,
  },
  {
    group: 'social-protection', key: 'oag:d8c72b4fbda2:p704:2203',
    office: { en: 'Social Protection', sw: 'Ulinzi wa Jamii' },
    title: { en: 'Cash for older people paid to people on a state pension', sw: 'Pesa za wazee zililipwa watu wanaopokea pensheni ya serikali' },
    quote: 'one thousand seven hundred ninety (1,790) beneficiaries are former civil servants who receive monthly government pension',
    page: 704, kes: 26_937_000, printed: '26,937,000', amountPage: 704, label: IN_QUESTION, inQuestion: true,
  },
  {
    group: 'trade-economy', key: 'oag:d8c72b4fbda2:p677:2118',
    office: { en: 'Small Business', sw: 'Biashara Ndogo' },
    title: { en: 'Two years of rent before staff moved in', sw: 'Miaka miwili ya kodi kabla ya wafanyakazi kuhamia' },
    quote: 'the State Department occupied the premises in October 2025',
    page: 677, kes: 66_140_848, printed: '66,140,848', amountPage: 678,
    label: { en: 'Spent on the lease', sw: 'Zilizotumika kwa upangaji' }, inQuestion: true,
  },
];
