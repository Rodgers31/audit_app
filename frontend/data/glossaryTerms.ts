/**
 * Plain-English glossary of government-finance terms.
 *
 * Each entry pairs a short headline definition with a longer explanation
 * written for a curious citizen (not an accountant), real examples that
 * ground the concept in Kenyan life, and an optional pointer into the
 * Constitution of Kenya so readers can jump straight to the source.
 *
 * Edit this file directly to add, update, or remove terms.
 */

import type { CivicFigureKey } from '@/lib/api/civic';
import { MESSAGES, type TranslationKey } from '@/lib/i18n/messages';
import {
  AlertTriangle,
  BookOpen,
  Building,
  Calculator,
  DollarSign,
  Landmark,
  type LucideIcon,
  ScrollText,
  Scale,
  TrendingUp,
  Users,
} from 'lucide-react';

export type GlossaryCategoryId =
  | 'finance'
  | 'planning'
  | 'spending'
  | 'accountability'
  | 'economy'
  | 'devolution';

export interface RelatedArticleLink {
  chapter: number;
  article: number;
  label: string;
}

/**
 * An example whose magnitude is pulled live from the API (`/learn/civic-figures`)
 * so it never goes stale, instead of being a hardcoded literal.
 *
 * The glossary renders `template` with the live figure substituted in:
 *   `{value}`  → formatted magnitude, e.g. "KES 4.19 trillion"
 *   `{period}` → the fiscal year or data year it refers to, e.g. "FY2025/26"
 *
 * If the figure was never seeded or the API is unavailable, `fallback` is
 * shown instead. Any historical figure in a fallback must be dated.
 */
export type LiveExample = {
  figure: Exclude<CivicFigureKey, 'equitable_share' | 'enacted_equitable_share'>;
  template: string;
  fallback: string;
} | {
  figure: 'equitable_share';
};

/** A glossary example is either static prose or a live, self-updating figure. */
export type GlossaryExample = string | LiveExample;

type GlossarySource = { href: string; label: string };

export interface GlossaryTerm {
  id: string;
  term: string;
  /** Optional shorthand (e.g. "GDP", "CoB"). */
  abbreviation?: string;
  aliases?: string[];
  category: GlossaryCategoryId;
  icon: LucideIcon;
  shortDef: string;
  longDef: string;
  examples: GlossaryExample[];
  /** Point readers to the constitutional article that anchors this term. */
  relatedArticle?: RelatedArticleLink;
  articleContext?: boolean;
  relatedTerms?: string[];
  seenOn?: Array<{ href: string; label: 'glossaryDebt' | 'glossaryCounties' | 'glossaryMoneyFlow' | 'audits' | 'budget' }>;
  definitionSource?: GlossarySource | GlossarySource[];
}

export interface GlossaryCategoryMeta {
  id: GlossaryCategoryId | 'all';
  label: string;
  blurb: string;
}

export const GLOSSARY_CATEGORIES: GlossaryCategoryMeta[] = [
  {
    id: 'all',
    label: 'All terms',
    blurb: 'Every term on this site, one page.',
  },
  {
    id: 'finance',
    label: 'Finance',
    blurb: 'How government collects, borrows, and keeps track of the money.',
  },
  {
    id: 'planning',
    label: 'Planning',
    blurb: 'The documents that decide where shillings go before they are spent.',
  },
  {
    id: 'spending',
    label: 'Spending',
    blurb: 'What the money actually pays for once it leaves the Treasury.',
  },
  {
    id: 'accountability',
    label: 'Accountability',
    blurb: 'The checks that prove public money was spent as promised.',
  },
  {
    id: 'economy',
    label: 'Economy',
    blurb: 'The bigger picture numbers that budgets sit inside.',
  },
  {
    id: 'devolution',
    label: 'Devolution',
    blurb: 'Language specific to the 47 counties.',
  },
];

export const glossaryTerms: GlossaryTerm[] = [
  {
    id: 'budget',
    term: 'Budget',
    category: 'planning',
    icon: Calculator,
    shortDef: 'A plan for how government will spend money over a year.',
    longDef:
      "A budget is the country's spending plan for the year ahead. It lists how much government expects to collect (from taxes, fees, and loans) and how it plans to spend it on schools, hospitals, roads, security, and everything else.",
    examples: [
      {
        figure: 'national_budget',
        template: "Kenya's {period} national budget was set at about KES {value}.",
        fallback:
          "Kenya's FY2024/25 national budget was printed at approximately KES 3.9 trillion.",
      },
      'Your county budget funds local hospitals, markets, and Early Childhood schools.',
      'Budgets must be tabled in Parliament at least two months before the financial year begins.',
    ],
    relatedArticle: {
      chapter: 12,
      article: 221,
      label: 'Article 221 — Budget estimates and the Appropriation Bill',
    },
  },
  {
    id: 'revenue',
    term: 'Government Revenue',
    category: 'finance',
    icon: DollarSign,
    shortDef: 'Every shilling government takes in — taxes, fees, and grants.',
    longDef:
      'Revenue is the income side of the budget. Most of it comes from taxes you already pay (PAYE, VAT, excise, fuel levy), but it also includes licences, fines, court fees, dividends from state-owned enterprises, and development aid.',
    examples: [
      'Income tax deducted from your payslip each month.',
      'The 16% VAT added to your shopping receipt.',
      'Licence fees from matatu SACCOs and boda riders.',
    ],
    relatedArticle: {
      chapter: 12,
      article: 209,
      label: 'Article 209 — Power to impose taxes and charges',
    },
  },
  {
    id: 'taxation',
    term: 'Taxation',
    category: 'finance',
    icon: Users,
    shortDef: 'The legal system by which citizens and firms fund the state.',
    longDef:
      'Taxes are the main way government raises money to pay for shared services. Kenya uses a mix of taxes — on income, spending, business profits, and specific goods — and the rules sit in the Income Tax Act, VAT Act, and the Finance Act passed each year.',
    examples: [
      'PAYE: Pay-As-You-Earn deducted from your salary.',
      'VAT added to the price of most goods and services.',
      'Corporate tax charged on business profits.',
    ],
    relatedArticle: {
      chapter: 12,
      article: 210,
      label: 'Article 210 — Imposition of tax',
    },
  },
  {
    id: 'expenditure',
    term: 'Government Expenditure',
    category: 'spending',
    icon: Building,
    shortDef: 'Money the government actually pays out.',
    longDef:
      'Expenditure is the outgoing side of the budget — salaries, medicines, textbooks, road works, debt interest, and every other payment government makes. It splits into recurrent (running costs) and development (projects that create new assets).',
    examples: [
      'Teacher, nurse, and police-officer payrolls.',
      'Equipment and drugs for public hospitals and dispensaries.',
      'Road, water, and ICT infrastructure projects under the development budget.',
    ],
    relatedArticle: {
      chapter: 12,
      article: 225,
      label: 'Article 225 — Financial control',
    },
  },
  {
    id: 'deficit',
    term: 'Budget Deficit',
    category: 'finance',
    icon: AlertTriangle,
    shortDef: 'When spending overshoots revenue and the gap is covered by borrowing.',
    longDef:
      'A deficit is the shortfall between what government collects and what it spends. The difference has to come from somewhere — usually loans at home (Treasury bills and bonds) or abroad (multilateral lenders, Eurobonds), which all add to public debt.',
    examples: [
      'Collecting KES 2.0T in taxes but spending KES 2.5T leaves a KES 500B deficit.',
      'The deficit is published in the annual Budget Policy Statement as a percentage of GDP.',
      'Persistently large deficits push up the debt-service bill in future budgets.',
    ],
    relatedArticle: {
      chapter: 12,
      article: 211,
      label: 'Article 211 — Borrowing by national government',
    },
  },
  {
    id: 'debt',
    term: 'National Debt',
    category: 'finance',
    icon: TrendingUp,
    shortDef: 'Money the state has borrowed and must pay back with interest.',
    longDef:
      'Public debt covers obligations from national government loans and securities, including guarantees. The Constitution charges it to the Consolidated Fund unless Parliament provides for another public fund.',
    examples: [
      // The Treasury's own total. Adding up the loan register gives less.
      'Kenya’s public debt was KES 13.53 trillion on 30 September 2026.',
      'Loans borrowed to build the Standard Gauge Railway sit inside this total.',
      'Debt-service payments are the first legal charge on the Consolidated Fund.',
    ],
    definitionSource: {
      href: 'https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/September%202026%20Monthly%20Bulletin.pdf#page=1',
      label: 'National Treasury, Public Debt Bulletin, September 2026, p. 1',
    },
    relatedArticle: {
      chapter: 12,
      article: 214,
      label: 'Article 214 — Public debt',
    },
  },
  {
    id: 'audit',
    term: 'Government Audit',
    category: 'accountability',
    icon: ScrollText,
    shortDef: 'An independent check of whether public money was used lawfully and effectively.',
    longDef:
      'An audit examines how a public entity raised and used its money. The Auditor-General audits national and county accounts each year and sends reports to Parliament or the relevant county assembly.',
    examples: [
      'The Auditor-General can check whether funds allocated for schools paid for the work.',
      'Each county receives its own audit opinion — unqualified, qualified, adverse, or disclaimer.',
      'When a county assembly receives an audit report, it must debate the findings and take appropriate action within three months.',
    ],
    relatedArticle: {
      chapter: 12,
      article: 229,
      label: 'Article 229 — Auditor-General',
    },
  },
  {
    id: 'controller-of-budget',
    term: 'Controller of Budget',
    abbreviation: 'CoB',
    category: 'accountability',
    icon: Scale,
    shortDef: 'The officer who approves every withdrawal from public funds.',
    longDef:
      "No shilling leaves the Consolidated Fund or a County Revenue Fund without the Controller of Budget authorising it. The CoB publishes quarterly implementation reports showing how much of the approved budget has actually been spent — line by line, ministry by ministry.",
    examples: [
      'Quarterly Budget Implementation Review Reports for national and county governments.',
      'Flags withdrawals that breach authorised limits before the money moves.',
      'Publicly posts a dashboard of revenue vs. expenditure each quarter.',
    ],
    relatedArticle: {
      chapter: 12,
      article: 228,
      label: 'Article 228 — Controller of Budget',
    },
  },
  {
    id: 'consolidated-fund',
    term: 'Consolidated Fund',
    category: 'finance',
    icon: Landmark,
    shortDef: 'The main fund for national government receipts, subject to exceptions set by law.',
    longDef:
      'Money raised or received by or for the national government normally goes into this fund. An Act of Parliament can set aside certain receipts for another public fund created for a specific purpose, or let the state body that received the money keep it to cover its own expenses. Withdrawals need legal authority and approval from the Controller of Budget.',
    examples: [
      'An Appropriation Act can authorise a withdrawal to fund a ministry’s services.',
      'Public debt is charged to the Fund, though an Act of Parliament can charge it to another public fund.',
      'County equitable shares are transferred out of the Fund to County Revenue Funds.',
    ],
    relatedArticle: {
      chapter: 12,
      article: 206,
      label: 'Article 206 — Consolidated Fund and other public funds',
    },
  },
  {
    id: 'equitable-share',
    term: 'Equitable Share',
    category: 'devolution',
    icon: Scale,
    shortDef: 'The counties’ share of revenue raised nationally.',
    longDef:
      'Counties are entitled to at least 15% of revenue collected by the national government, calculated from the latest audited revenue accounts approved by the National Assembly. Each year the Division of Revenue Bill proposes the total for all counties. The County Allocation of Revenue Bill proposes how to divide that total among individual counties.',
    examples: [
      { figure: 'equitable_share' },
      'The Controller of Budget reports how much each county received.',
    ],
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
    relatedArticle: {
      chapter: 12,
      article: 202,
      label: 'Article 202 — Equitable sharing of national revenue',
    },
  },
  {
    id: 'gdp',
    term: 'Gross Domestic Product',
    abbreviation: 'GDP',
    category: 'economy',
    icon: TrendingUp,
    shortDef: 'The total value of everything produced in the country in a year.',
    longDef:
      "GDP adds up the market value of all final goods and services made in Kenya over a year — from tea at Kericho to code in Nairobi. It's the baseline most budget ratios (debt, deficit, tax) are measured against.",
    examples: [
      {
        figure: 'nominal_gdp',
        template:
          "Kenya's nominal GDP was about KES {value} in {period} (World Bank / KNBS).",
        fallback:
          "Kenya's nominal GDP was approximately KES 15.0 trillion in 2023 (World Bank / KNBS).",
      },
      'Agriculture still contributes roughly a fifth of GDP.',
      'A debt-to-GDP ratio of 70% means debt is 70% the size of annual output.',
    ],
  },
  {
    id: 'procurement',
    term: 'Public Procurement',
    category: 'accountability',
    icon: BookOpen,
    shortDef: 'The rules government must follow when buying goods or services.',
    longDef:
      'When a ministry, agency, or county buys anything — pencils, ambulances, bridges — it has to follow the Public Procurement and Asset Disposal Act: open tendering, transparent evaluation, published awards. These rules are what make audits possible later.',
    examples: [
      // Procurement Regulations 2020, Second Schedule (threshold matrix), PDF pp. 97 to 99.
      'For small purchases, officials may ask for quotations: up to KES 3 million for goods or services, and KES 5 million for works.',
      'They may invite only some suppliers for up to KES 30 million of goods or works, or KES 20 million of services. Above that, the tender must be open to all.',
      'Contract awards and signed contracts are uploaded to the PPIP portal.',
      'Breaches trigger investigations by EACC and sanctions by PPRA.',
    ],
    relatedArticle: {
      chapter: 12,
      article: 227,
      label: 'Article 227 — Procurement of public goods and services',
    },
  },
  {
    id: 'pending-bills',
    term: 'Pending bills',
    aliases: ['Unpaid bills', 'Trade payables', 'Supplier arrears'],
    category: 'spending',
    icon: ScrollText,
    shortDef: 'Money reported as unpaid to suppliers and contractors at a given date.',
    longDef: 'Pending bills are reported separately from borrowing. Some claims may still need verification or be disputed. Compare bills for the same institution and reporting date. A missing balance does not establish that all bills were paid.',
    examples: [
      'A contractor submits an invoice after repairing a county road. If the county records the invoice as unpaid at year-end, it can appear in its pending bills for that date.',
    ],
    relatedTerms: ['expenditure', 'debt'],
    seenOn: [{ href: '/debt', label: 'glossaryDebt' }],
    definitionSource: {
      href: 'https://bomet.go.ke/wp-content/uploads/2026/03/CGBIRR.pdf',
      label: 'Controller of Budget · County Budget Implementation Review Report FY 2024/25',
    },
  },
  {
    id: 'budget-execution',
    term: 'Absorption rate',
    aliases: ['Budget execution rate', 'Budget utilization', 'Budget utilisation', 'Share of the budget spent'],
    category: 'spending',
    icon: Calculator,
    shortDef: 'The share of an approved budget actually spent in the reporting period.',
    longDef: 'Divide reported spending by the approved budget for the same institution and reporting period. A low rate can reflect delays, funding shortfalls or incomplete reporting. The rate alone cannot establish why spending was low.',
    examples: ['If a county reports spending KES 7 billion against an approved budget of KES 10 billion, its absorption rate is 70%.'],
    relatedTerms: ['budget', 'expenditure'],
    seenOn: [
      { href: '/transparency#county-spending-heading', label: 'glossaryMoneyFlow' },
      { href: '/counties', label: 'glossaryCounties' },
    ],
    definitionSource: {
      href: 'https://bomet.go.ke/wp-content/uploads/2026/03/CGBIRR.pdf',
      label: 'Controller of Budget · County Budget Implementation Review Report FY 2024/25',
    },
  },
  {
    id: 'audit-qualified',
    term: 'Qualified opinion',
    aliases: ['Qualified audit opinion', 'Basis for qualified opinion'],
    category: 'accountability',
    icon: Scale,
    shortDef: 'An audit opinion that identifies significant problems with specific parts of the financial statements.',
    longDef: 'A qualified opinion concerns the financial statements for the period audited. The auditor identifies material issues, such as errors, omissions or missing evidence, that affect specific parts of the statements. The audit report explains the issues under the basis for the opinion.',
    examples: ['An auditor may qualify an opinion when an important balance cannot be verified from the available records and the possible effect is limited to specific items.'],
    relatedTerms: ['audit', 'procurement'],
    relatedArticle: { chapter: 12, article: 229, label: 'Article 229 — Auditor-General' },
    articleContext: true,
    seenOn: [{ href: '/audits', label: 'audits' }],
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
    category: 'planning',
    icon: Calculator,
    shortDef: 'Receipts budgeted to help finance spending for a particular vote.',
    longDef: 'Treasury budget estimates show gross expenditure, the portion financed through appropriations in aid, and the net amount after subtracting that portion.',
    examples: [],
    relatedTerms: ['budget', 'revenue'],
    seenOn: [{ href: '/budget', label: 'budget' }],
    definitionSource: {
      href: 'https://www.treasury.go.ke/sites/default/files/Budget%20Books/Recurrent-Vol.-1.pdf#page=8',
      label: 'National Treasury · Summary of Recurrent Expenditure',
    },
  },
  {
    id: 'consolidated-fund-services',
    term: 'Consolidated Fund Services',
    abbreviation: 'CFS',
    category: 'planning',
    icon: Landmark,
    shortDef: 'Obligations charged to the Consolidated Fund under the Constitution or law.',
    longDef: 'Treasury shows Consolidated Fund Services separately from ministry votes. Public debt is one of the items in that schedule.',
    examples: [],
    relatedTerms: ['consolidated-fund', 'debt-service'],
    relatedArticle: { chapter: 12, article: 214, label: 'Article 214 — Public debt' },
    seenOn: [{ href: '/budget', label: 'budget' }],
    definitionSource: {
      href: 'https://www.treasury.go.ke/sites/default/files/Budget%20Books/Recurrent-Vol.-1.pdf#page=8',
      label: 'National Treasury · Summary of Recurrent Expenditure',
    },
  },
  {
    id: 'eurobond',
    term: 'Eurobond',
    aliases: ['International sovereign bond'],
    category: 'finance',
    icon: TrendingUp,
    shortDef: 'A government bond sold to international investors.',
    longDef: 'Treasury raises part of the national government’s borrowing through international sovereign bonds. The terms of each issue set the currency and repayment schedule.',
    examples: [],
    relatedTerms: ['debt', 'external-debt'],
    seenOn: [{ href: '/debt', label: 'glossaryDebt' }],
    definitionSource: {
      href: 'https://www.treasury.go.ke/directorate-public-debt-management',
      label: 'National Treasury · Directorate of Public Debt Management',
    },
  },
  {
    id: 'debt-service',
    term: 'Debt service',
    category: 'finance',
    icon: Calculator,
    shortDef: 'Payments due on existing borrowing, including interest and principal repayments.',
    longDef: 'Debt service is measured over a period. Different tables may show interest alone, or separate principal and interest. Check the source before comparing the amounts.',
    examples: [],
    relatedTerms: ['debt', 'consolidated-fund-services'],
    relatedArticle: { chapter: 12, article: 214, label: 'Article 214 — Public debt' },
    seenOn: [{ href: '/debt', label: 'glossaryDebt' }],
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

const tipCategories = new Map<string, GlossaryCategoryId>([
  ['debt-to-gdp', 'economy'], ['financial-health', 'devolution'],
  ['audit-clean', 'accountability'], ['budget-execution', 'spending'],
  ['pending-bills', 'spending'], ['development-spending', 'spending'],
  ['recurrent-spending', 'spending'],
]);
const tipLocations = {
  debt: { href: '/debt', label: 'glossaryDebt' },
  counties: { href: '/counties', label: 'glossaryCounties' },
  flow: { href: '/transparency', label: 'glossaryMoneyFlow' },
  audits: { href: '/audits', label: 'audits' },
} as const;
const locationsByTerm: Record<string, GlossaryTerm['seenOn']> = {
  'financial-health': [tipLocations.counties],
  'audit-clean': [tipLocations.counties, tipLocations.audits],
  'budget-execution': [tipLocations.counties, tipLocations.flow],
  'pending-bills': [tipLocations.counties, tipLocations.debt],
  'development-spending': [tipLocations.flow],
  'recurrent-spending': [tipLocations.flow],
};
const glossaryIds = new Set(glossaryTerms.map(term => term.id));
for (const [id, keys] of Object.entries(glossaryTranslations)) {
  if (glossaryIds.has(id)) continue;
  const definition = MESSAGES[keys.body].en;
  glossaryTerms.push({
    id,
    term: MESSAGES[keys.title].en,
    category: tipCategories.get(id) ?? 'finance',
    icon: BookOpen,
    shortDef: definition,
    longDef: definition,
    examples: [],
    seenOn: locationsByTerm[id] ?? [tipLocations.debt],
  });
}
export const glossaryById = new Map(glossaryTerms.map(term => [term.id, term]));

/** Counts per category id, computed once. */
export function getCategoryCounts(): Record<GlossaryCategoryId | 'all', number> {
  const counts = { all: glossaryTerms.length } as Record<GlossaryCategoryId | 'all', number>;
  for (const cat of GLOSSARY_CATEGORIES) {
    if (cat.id === 'all') continue;
    counts[cat.id] = glossaryTerms.filter((t) => t.category === cat.id).length;
  }
  return counts;
}

/** Searchable text available without a civic-figures response. */
export function exampleText(ex: GlossaryExample): string {
  if (typeof ex === 'string') return ex;
  return ex.figure === 'equitable_share' ? '' : ex.fallback;
}

function normalizeGlossarySearch(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Search term names, aliases, abbreviations, definitions, and examples. */
export function filterTerms(
  terms: GlossaryTerm[],
  search: string,
  category: GlossaryCategoryId | 'all'
): GlossaryTerm[] {
  const query = normalizeGlossarySearch(search);
  return terms.filter((t) => {
    if (category !== 'all' && t.category !== category) return false;
    if (!query) return true;
    return [
      t.term,
      t.abbreviation ?? '',
      ...(t.aliases ?? []),
      t.shortDef,
      t.longDef,
      ...t.examples.map(exampleText),
    ].some((text) => normalizeGlossarySearch(text).includes(query));
  });
}
