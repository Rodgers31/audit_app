import type { Translation } from '@/lib/i18n/messages';
import { same } from '@/lib/i18n/words';

/** What the About page says. Publishers' names and what we take from them are in the Sources page's words. */
export const ABOUT_MESSAGES = {
  title: same('About AuditGava', 'Kuhusu AuditGava'),
  intro: same(
    'AuditGava is not part of the government. We use official records to show Kenya’s budgets, spending, debt and what auditors found.',
    'AuditGava si sehemu ya serikali. Tunatumia rekodi rasmi kuonyesha bajeti, matumizi na madeni ya Kenya, na yale wakaguzi waliyopata.',
  ),
  practices: same('How we work', 'Jinsi tunavyofanya kazi'),
  figures: same('Figures link to their sources', 'Takwimu zina viungo vya vyanzo vyake'),
  figuresDetail: same(
    'A source link shows you the report, table or page a figure came from.',
    'Kiungo cha chanzo kinakuonyesha ripoti, jedwali au ukurasa ambapo takwimu ilitoka.',
  ),
  findings: same('Findings in the auditor’s own words', 'Hoja kwa maneno ya mkaguzi mwenyewe'),
  findingsDetail: same(
    'We quote the Auditor-General and link to the report, so you can read each finding for yourself.',
    'Tunamnukuu Mkaguzi Mkuu na kuweka kiungo cha ripoti, ili usome kila hoja mwenyewe.',
  ),
  modelled: same('Estimates have a label', 'Makadirio yana alama'),
  modelledDetail: same(
    'When we estimate a figure ourselves, we label it “modelled”.',
    'Tunapokadiria takwimu wenyewe, tunaiwekea alama ya “imekadiriwa”.',
  ),
  corrections: same('Corrections show a date', 'Masahihisho yana tarehe'),
  correctionsLog: same('See corrections', 'Tazama masahihisho'),
  sources: same('Where the figures come from', 'Takwimu zinatoka wapi'),
  viewSources: same('See all seven publishers', 'Tazama wachapishaji wote saba'),
  contact: same('Contact', 'Mawasiliano'),
  contactDetail: same(
    'To report an error or reply to a finding, email us the page link and the details.',
    'Ili kuripoti kosa au kujibu hoja, tutumie kiungo cha ukurasa na maelezo kwa barua pepe.',
  ),
  name: same('In Kenya, “Gava” is an informal word for government.', 'Nchini Kenya, “Gava” ni neno la mtaani linalomaanisha serikali.'),
  reuse: same('Our code (MIT) and our text and charts (CC BY 4.0)', 'Msimbo wetu (MIT), na maandishi na chati zetu (CC BY 4.0)'),
  policies: same('Privacy and terms', 'Faragha na masharti'),
  privacy: same('Privacy policy', 'Sera ya faragha'),
  terms: same('Terms of use', 'Masharti ya matumizi'),
} satisfies Record<string, Translation>;
