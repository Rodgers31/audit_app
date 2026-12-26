/**
 * The meanings behind the (i) marks, the dotted words in the Constitution and
 * the site search. "Words made simple" has its own list, in data/simpleWords.ts.
 */
import { MESSAGES, type TranslationKey } from '@/lib/i18n/messages';

type GlossarySource = { href: string; label: string };

export interface GlossaryTerm {
  id: string;
  term: string;
  /** Such as "GDP" */
  abbreviation?: string;
  aliases?: string[];
  shortDef: string;
  longDef: string;
  definitionSource?: GlossarySource | GlossarySource[];
}

export const glossaryTerms: GlossaryTerm[] = [
  {
    id: 'budget',
    term: 'Budget',
    shortDef: 'A plan for how government will spend money over a year.',
    longDef:
      "A budget is the country's spending plan for the year ahead. It lists how much government expects to collect (from taxes, fees, and loans) and how it plans to spend it on schools, hospitals, roads, security, and everything else.",
  },
  {
    id: 'revenue',
    term: 'Government Revenue',
    shortDef: 'Every shilling government takes in — taxes, fees, and grants.',
    longDef:
      'Revenue is the income side of the budget. Most of it comes from taxes you already pay (PAYE, VAT, excise, fuel levy), but it also includes licences, fines, court fees, dividends from state-owned enterprises, and development aid.',
  },
  {
    id: 'taxation',
    term: 'Taxation',
    shortDef: 'The legal system by which citizens and firms fund the state.',
    longDef:
      'Taxes are the main way government raises money to pay for shared services. Kenya uses a mix of taxes — on income, spending, business profits, and specific goods — and the rules sit in the Income Tax Act, VAT Act, and the Finance Act passed each year.',
  },
  {
    id: 'expenditure',
    term: 'Government Expenditure',
    shortDef: 'Money the government actually pays out.',
    longDef:
      'Expenditure is the outgoing side of the budget — salaries, medicines, textbooks, road works, debt interest, and every other payment government makes. It splits into recurrent (running costs) and development (projects that create new assets).',
  },
  {
    id: 'deficit',
    term: 'Budget Deficit',
    shortDef: 'When spending overshoots revenue and the gap is covered by borrowing.',
    longDef:
      'A deficit is the shortfall between what government collects and what it spends. The difference has to come from somewhere — usually loans at home (Treasury bills and bonds) or abroad (multilateral lenders, Eurobonds), which all add to public debt.',
  },
  {
    id: 'debt',
    term: 'National Debt',
    shortDef: 'Money the state has borrowed and must pay back with interest.',
    longDef:
      'Public debt covers obligations from national government loans and securities, including guarantees. The Constitution charges it to the Consolidated Fund unless Parliament provides for another public fund.',
    definitionSource: {
      href: 'https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/September%202026%20Monthly%20Bulletin.pdf#page=1',
      label: 'National Treasury, Public Debt Bulletin, September 2026, p. 1',
    },
  },
  {
    id: 'audit',
    term: 'Government Audit',
    shortDef: 'An independent check of whether public money was used lawfully and effectively.',
    longDef:
      'An audit examines how a public entity raised and used its money. The Auditor-General audits national and county accounts each year and sends reports to Parliament or the relevant county assembly.',
  },
  {
    id: 'controller-of-budget',
    term: 'Controller of Budget',
    abbreviation: 'CoB',
    shortDef: 'The officer who approves every withdrawal from public funds.',
    longDef:
      "No shilling leaves the Consolidated Fund or a County Revenue Fund without the Controller of Budget authorising it. The CoB publishes quarterly implementation reports showing how much of the approved budget has actually been spent — line by line, ministry by ministry.",
  },
  {
    id: 'consolidated-fund',
    term: 'Consolidated Fund',
    shortDef: 'The main fund for national government receipts, subject to exceptions set by law.',
    longDef:
      'Money raised or received by or for the national government normally goes into this fund. An Act of Parliament can set aside certain receipts for another public fund created for a specific purpose, or let the state body that received the money keep it to cover its own expenses. Withdrawals need legal authority and approval from the Controller of Budget.',
  },
  {
    id: 'equitable-share',
    term: 'Equitable Share',
    shortDef: 'The counties’ share of revenue raised nationally.',
    longDef:
      'Counties are entitled to at least 15% of revenue collected by the national government, calculated from the latest audited revenue accounts approved by the National Assembly. Each year the Division of Revenue Bill proposes the total for all counties. The County Allocation of Revenue Bill proposes how to divide that total among individual counties.',
    definitionSource: [
      {
        href: 'https://klrc.go.ke/index.php/constitution-of-kenya/146-chapter-twelve-public-finance/147-part-1-principles-and-framework-of-public-finance/372-203-equitable-share-and-other-financial-laws',
        label: 'Constitution of Kenya, Article 203(2)–(3) · Minimum share and audited revenue',
      },
      {
        href: 'https://klrc.go.ke/index.php/constitution-of-kenya/146-chapter-twelve-public-finance/150-part-4-revenue-allocation/387-218-annual-division-and-allocation-of-revenue-bills',
        label: 'Constitution of Kenya, Article 218(1) · Division and allocation of revenue bills',
      },
    ],
  },
  {
    id: 'gdp',
    term: 'Gross Domestic Product',
    abbreviation: 'GDP',
    shortDef: 'The total value of everything produced in the country in a year.',
    longDef:
      "GDP adds up the market value of all final goods and services made in Kenya over a year — from tea at Kericho to code in Nairobi. It's the baseline most budget ratios (debt, deficit, tax) are measured against.",
  },
  {
    id: 'procurement',
    term: 'Public Procurement',
    shortDef: 'The rules government must follow when buying goods or services.',
    longDef:
      'When a ministry, agency, or county buys anything — pencils, ambulances, bridges — it has to follow the Public Procurement and Asset Disposal Act: open tendering, transparent evaluation, published awards. These rules are what make audits possible later.',
  },
  {
    id: 'pending-bills',
    term: 'Pending bills',
    aliases: ['Unpaid bills', 'Trade payables', 'Supplier arrears'],
    shortDef: 'Money reported as unpaid to suppliers and contractors at a given date.',
    longDef: 'Pending bills are reported separately from borrowing. Some claims may still need verification or be disputed. Compare bills for the same institution and reporting date. A missing balance does not establish that all bills were paid.',
    definitionSource: {
      href: 'https://bomet.go.ke/wp-content/uploads/2026/03/CGBIRR.pdf',
      label: 'Controller of Budget · County Budget Implementation Review Report FY 2024/25',
    },
  },
  {
    id: 'budget-execution',
    term: 'Absorption rate',
    aliases: ['Budget execution rate', 'Budget utilization', 'Budget utilisation', 'Share of the budget spent'],
    shortDef: 'The share of an approved budget actually spent in the reporting period.',
    longDef: 'Divide reported spending by the approved budget for the same institution and reporting period. A low rate can reflect delays, funding shortfalls or incomplete reporting. The rate alone cannot establish why spending was low.',
    definitionSource: {
      href: 'https://bomet.go.ke/wp-content/uploads/2026/03/CGBIRR.pdf',
      label: 'Controller of Budget · County Budget Implementation Review Report FY 2024/25',
    },
  },
  {
    id: 'audit-qualified',
    term: 'Qualified opinion',
    aliases: ['Qualified audit opinion', 'Basis for qualified opinion'],
    shortDef: 'An audit opinion that identifies significant problems with specific parts of the financial statements.',
    longDef: 'A qualified opinion concerns the financial statements for the period audited. The auditor identifies material issues, such as errors, omissions or missing evidence, that affect specific parts of the statements. The audit report explains the issues under the basis for the opinion.',
    definitionSource: {
      href: 'https://libraryir.parliament.go.ke/server/api/core/bitstreams/86995048-f127-46ed-b34c-1fb783cb85fa/content',
      label: 'Office of the Auditor-General · County Assemblies 2024/25, volume 2, section 1.5(b)',
    },
  },
  {
    id: 'appropriations-in-aid',
    term: 'Appropriations in aid',
    abbreviation: 'A-i-A',
    aliases: ['AIA', 'Gross and net estimates'],
    shortDef: 'Receipts budgeted to help finance spending for a particular vote.',
    longDef: 'Treasury budget estimates show gross expenditure, the portion financed through appropriations in aid, and the net amount after subtracting that portion.',
    definitionSource: {
      href: 'https://www.treasury.go.ke/sites/default/files/Budget%20Books/Recurrent-Vol.-1.pdf#page=8',
      label: 'National Treasury · Summary of Recurrent Expenditure',
    },
  },
  {
    id: 'consolidated-fund-services',
    term: 'Consolidated Fund Services',
    abbreviation: 'CFS',
    shortDef: 'Obligations charged to the Consolidated Fund under the Constitution or law.',
    longDef: 'Treasury shows Consolidated Fund Services separately from ministry votes. Public debt is one of the items in that schedule.',
    definitionSource: {
      href: 'https://www.treasury.go.ke/sites/default/files/Budget%20Books/Recurrent-Vol.-1.pdf#page=8',
      label: 'National Treasury · Summary of Recurrent Expenditure',
    },
  },
  {
    id: 'eurobond',
    term: 'Eurobond',
    aliases: ['International sovereign bond'],
    shortDef: 'A government bond sold to international investors.',
    longDef: 'Treasury raises part of the national government’s borrowing through international sovereign bonds. The terms of each issue set the currency and repayment schedule.',
    definitionSource: {
      href: 'https://www.treasury.go.ke/directorate-public-debt-management',
      label: 'National Treasury · Directorate of Public Debt Management',
    },
  },
  {
    id: 'debt-service',
    term: 'Debt service',
    shortDef: 'Payments due on existing borrowing, including interest and principal repayments.',
    longDef: 'Debt service is measured over a period. Different tables may show interest alone, or separate principal and interest. Check the source before comparing the amounts.',
    definitionSource: {
      href: 'https://www.treasury.go.ke/wp-content/uploads/2024/11/Annual-Public-Debt-Management-Report-.pdf#page=50',
      label: 'National Treasury · Annual Public Debt Management Report',
    },
  },
];

/** Terms used by the data pages' glossary controls. The same translated
 * catalogue supplies their definitions and the visible glossary entries. */
export const glossaryTranslations: Record<string, { title: TranslationKey; body: TranslationKey }> = {
  'debt-to-gdp': { title: 'glossary.debt_to_gdp.title', body: 'glossary.debt_to_gdp.body' },
  'external-debt': { title: 'glossary.external_debt.title', body: 'glossary.external_debt.body' },
  'domestic-debt': { title: 'glossary.domestic_debt.title', body: 'glossary.domestic_debt.body' },
  'pending-bills': { title: 'glossary.pending_bills.title', body: 'glossary.pending_bills.body' },
  'budget-execution': { title: 'glossary.budget_execution.title', body: 'glossary.budget_execution.body' },
  'audit-clean': { title: 'glossary.audit_clean.title', body: 'glossary.audit_clean.body' },
  'outstanding': { title: 'glossary.outstanding.title', body: 'glossary.outstanding.body' },
  'multilateral': { title: 'glossary.multilateral.title', body: 'glossary.multilateral.body' },
  'bilateral': { title: 'glossary.bilateral.title', body: 'glossary.bilateral.body' },
  'commercial': { title: 'glossary.commercial.title', body: 'glossary.commercial.body' },
  'development-spending': { title: 'glossary.development_spending.title', body: 'glossary.development_spending.body' },
  'recurrent-spending': { title: 'glossary.recurrent_spending.title', body: 'glossary.recurrent_spending.body' },

  'financial-health': {
    title: 'county.healthmodal.title',
    body: 'glossary.financial_health.body',
  },
};

const glossaryIds = new Set(glossaryTerms.map(term => term.id));
for (const [id, keys] of Object.entries(glossaryTranslations)) {
  if (glossaryIds.has(id)) continue;
  const definition = MESSAGES[keys.body].en;
  glossaryTerms.push({ id, term: MESSAGES[keys.title].en, shortDef: definition, longDef: definition });
}
export const glossaryById = new Map(glossaryTerms.map(term => [term.id, term]));
