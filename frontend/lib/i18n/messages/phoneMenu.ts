import type { Lang } from '@/lib/i18n/messages';

const same = (en: string, sw: string): Record<Lang, string> => ({ en, sw, plain: en });

/** The approved phone menu, word for word. */
export const PHONE_MENU_MESSAGES = {
  close: same('Close', 'Funga'),
  pages: same('Pages', 'Kurasa'),
  here: same('You’re here', 'Uko hapa'),
  myAccount: same('My account', 'Akaunti yangu'),
  searchPlaceholder: same('County, ministry or word', 'Kaunti, wizara au neno'),
  nothing: same('Nothing matches “{query}”. Try a county, a ministry or a word like audit.', 'Hakuna kinacholingana na “{query}”. Jaribu kaunti, wizara au neno kama ukaguzi.'),
  page: same('Page', 'Ukurasa'),
  county: same('County', 'Kaunti'),
  ministry: same('Ministry', 'Wizara'),
  word: same('Word', 'Neno'),
  home: same('Home', 'Mwanzo'),
  homeLine: same('The main figures on one page', 'Takwimu kuu katika ukurasa mmoja'),
  debt: same('National debt', 'Deni la taifa'),
  debtLine: same('What Kenya owes, and to whom', 'Kenya inadaiwa nini, na nani'),
  budget: same('Budget', 'Bajeti'),
  budgetLine: same('Where this year’s money goes', 'Pesa za mwaka huu zinaenda wapi'),
  counties: same('Counties', 'Kaunti'),
  countiesLine: same('Your county’s money and audit', 'Pesa na ukaguzi wa kaunti yako'),
  money: same('Follow the money', 'Fuatilia pesa'),
  moneyLine: same('What counties got and spent', 'Kaunti zilipata na kutumia nini'),
  audits: same('Audits', 'Ukaguzi'),
  auditsLine: same('What the auditor found', 'Mkaguzi alipata nini'),
  learn: same('Learn', 'Jifunze'),
  learnLine: same('The Constitution and guides', 'Katiba na miongozo'),
  words: same('Words made simple', 'Maneno kwa lugha rahisi'),
  sources: same('Data and sources', 'Data na vyanzo'),
  corrections: same('Corrections', 'Masahihisho'),
  about: same('About AuditGava', 'Kuhusu AuditGava'),
} as const;
