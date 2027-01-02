import type { MinistryGroupSlug } from './ministries';
import type { Receipt } from './failedAccounts';

/**
 * Facts on the Audits page that were picked by hand. Each has the page of the
 * PDF and the auditor's exact words, read in the report. A test checks them
 * against the plain-words files in backend/data/reference. Every other figure on the page comes
 * from the server.
 */
export const YEAR = '2024/25';

/** The PDF pages of that year's national report that list every account's verdict. */
export const NATIONAL_VERDICT_PAGES = { from: 909, to: 914 } as const;

/** The PDF page of that year's county executives' report that says how verdicts are given. */
export const HOW_GIVEN = { year: YEAR, page: 13 } as const;

/** The Auditor-General's popular version of the 2024/25 county reports, for general readers. */
export const POPULAR_REPORT = 'https://oagkenya.go.ke/audit-reports/auditor-generals-simplified-report-on-county-government-2024-2025/view';

/**
 * Counties with a finding titled about unpaid bills in every year from 2020/21
 * to 2024/25. Counted on 23 December 2026 from the titles of all 8,105 county
 * findings we hold: pending bills, accounts payable or trade payables.
 */
export const UNPAID_BILLS_EVERY_YEAR = 33;

/** One thing questioned in each ministry group. */
export const ONE_FROM_EACH: Record<MinistryGroupSlug, { says: string; kes: number } & Receipt> = {
  'education': { says: 'Pupil numbers not checked', kes: 92806469242, page: 245,
    quote: 'totalling to Kshs.92,806,469,242 could not be confirmed' },
  'energy-roads-ict': { says: 'Rent never collected', kes: 1474293587, page: 539,
    quote: 'equivalent to Kshs.1,474,293,587' },
  'public-administration': { says: 'Pensions that never arrived', kes: 12985397296, page: 56,
    quote: 'relates to returned pensions (re-credited cheques)' },
  'justice-law-order': { says: 'Police hospital not handed over', kes: 1233628135, page: 142,
    quote: 'at a cost of Kshs.1,233,628,135' },
  'national-security': { says: 'Hospital that stopped at 20% built', kes: 2902054096, page: 188,
    quote: 'Cumulative certified works and payments as at 30 June, 2025 amounted to Kshs.2,902,054,096' },
  'health': { says: 'Drugs bill unpaid since 1995', kes: 15250000000, page: 266,
    quote: 'The amount had escalated to Kshs.15,250,000,000' },
  'agriculture': { says: 'Money probably lost', kes: 275000000, page: 628,
    quote: 'This indicates probable loss of public funds totalling Kshs.275,000,000' },
  'environment-water': { says: 'Mining levy not paid', kes: 78248567, page: 710,
    quote: 'did not declare or remit applicable Mineral Development Levy totalling Kshs.78,248,567' },
  'social-protection': { says: 'Aid paid to people on a pension', kes: 26937000, page: 704,
    quote: 'An amount of Kshs.26,937,000 was paid to these pensioners' },
  'trade-economy': { says: 'Rent for offices left empty', kes: 66140848, page: 678,
    quote: 'The premises were unoccupied for twenty-four (24) months yet the State Department continued to incur expenditure' },
};

/** A finding shown as an example. `quote` is the auditor's words, and `title` is ours. */
export interface PickedFinding {
  key: string; level: 'serious' | 'warning' | 'note'; office: string; title: string; quote: string; kes: number | null; label: string | null;
  /** When the words are not on the finding's first page */
  page?: number;
}

/** One of the auditor's own totals for all counties, from the popular report on county governments. */
export interface CountyProblem {
  name: string; kes: number;
  /** Null when the report gives no number of counties */
  counties: number | null; where?: string;
  says: string;
  worst: { name: string; kes: number; line: string } | null;
  /** Under the amount, when no county is named */
  line?: string;
  pages: string; receipts: readonly Receipt[]; example: PickedFinding;
}

export const COUNTY_PROBLEMS: readonly CountyProblem[] = [
  {
    name: 'Books that don’t match', kes: 36000000000, counties: 29,
    says: 'What these counties reported was not what their own records showed.',
    worst: { name: 'Kilifi', kes: 16750000000, line: 'The highest of any county.' },
    pages: '26', receipts: [
      { page: 26, quote: 'did not match with the books of accounts and other financial records in 29 County Executives at Kshs.36 Billion with the highest County being Kilifi with Kshs.16.75 Billion' },
    ],
    example: { key: 'oag:033e2aa26aa7:p35:42', level: 'warning', office: 'County Executive of Kilifi', title: 'KES 11.9B in unpaid bills, with the key details left out',
    quote: 'schedule omitted critical details such as Local Purchase Order/Local Service Order numbers, suppliers’ invoices, delivery notes numbers and dates',
    kes: 11928765229, label: 'Not confirmed' },
  },
  {
    name: 'Projects stalled or abandoned', kes: 14580000000, counties: 32,
    says: '161 projects were started, then stopped or left.',
    worst: null, line: 'Another 124 worth KES 24.7B are late.',
    pages: '29', receipts: [
      { page: 29, quote: '32 County Executives had 161 stalled or abandoned projects valued at Kshs.14.58 Billion' },
      { page: 29, quote: 'reported 124 delayed projects worth over Kshs.24.7 Billion' },
    ],
    example: { key: 'oag:033e2aa26aa7:p431:863', level: 'warning', office: 'County Executive of Narok', title: 'A hospital still not in use after three years',
    quote: 'the Hospital was not in use three (3) years after the expected completion date despite the payments amounting to Kshs.911,136,909 having already been made to the contractor',
    kes: 911136909, label: 'Paid so far' },
  },
  {
    name: 'Buying rules broken', kes: 14450000000, counties: 25,
    says: 'Contracts were given out without following the law on buying.',
    worst: { name: 'Kericho', kes: 5760000000, line: 'Nairobi came second, with KES 2.77B.' },
    pages: '27 and 28', receipts: [
      { page: 27, quote: '25 County Executives had various procurement irregularities amounting to Kshs.14.45Billion' },
      { page: 28, quote: 'Kericho County Executive had the highest procurement irregularities on contracts valued at Kshs.5.76 Billion followed by the Nairobi City County Executive at Kshs.2.77 Billion' },
    ],
    example: { key: 'oag:033e2aa26aa7:p455:927', level: 'warning', office: 'County Executive of Kericho', title: 'Roads built outside the buying plan',
    quote: 'the roads constructed were not included in the approved procurement plan',
    kes: 230573346, label: 'Not in the plan' },
  },
  {
    name: 'Staff deductions not passed on', kes: 12220000000, counties: null, where: 'County governments',
    says: 'Tax, health and pension money was taken from staff pay but not sent on.',
    worst: null,
    pages: '32', receipts: [
      { page: 32, quote: 'County Executives did not remit statutory deductions totalling Kshs.12.22 Billion' },
    ],
    example: { key: 'oag:033e2aa26aa7:p638:1311', level: 'warning', office: 'County Executive of Nairobi City', title: 'Staff deductions paid late, or not at all',
    quote: 'were not remitted to the respective statutory agencies within the required timelines, and in several cases not remitted at all',
    kes: 1052835469, label: 'Paid late' },
  },
  {
    name: 'Avoidable or wasteful spending', kes: 10990000000, counties: 22,
    says: 'Penalties, interest, legal costs with no papers, and work that isn’t the county’s job.',
    worst: null,
    pages: '28', receipts: [
      { page: 28, quote: 'Twenty two (22) County Executives showed that Management incurred avoidable and wasteful expenditures amounting to Kshs.10.99 Billion' },
    ],
    example: { key: 'oag:033e2aa26aa7:p458:935', level: 'warning', office: 'County Executive of Kericho', title: 'Paid others to drill boreholes while owning a drill',
    quote: 'No explanation was provided for outsourcing borehole drilling services',
    kes: 15018224, label: 'Paid' },
  },
  {
    name: 'Spending not accounted for', kes: 8370000000, counties: null, where: 'Nairobi alone',
    says: 'The money left the account, and the county couldn’t show the auditor what it paid for.',
    worst: null, line: 'Kiambu came second, with KES 855M.',
    pages: '28', receipts: [
      { page: 28, quote: 'The County Executive with the highest unaccounted for expenditure being Nairobi City County Executive with Kshs.8.37 Billion followed by Kiambu County Executive with Kshs.855 Million' },
    ],
    example: { key: 'oag:033e2aa26aa7:p632:1294', level: 'warning', office: 'County Executive of Nairobi City', title: '1,376 payments cancelled with no reason',
    quote: 'Management did not provide the reasons for voiding the transactions which had been approved by the Controller of Budget for payment',
    kes: 6206840196, label: 'Cancelled payments' },
  },
  {
    name: 'Finished projects nobody uses', kes: 1790000000, counties: 27,
    says: 'They were built and paid for, then left with no equipment, water or staff.',
    worst: null,
    pages: '29', receipts: [
      { page: 29, quote: '27 County Executives had completed projects totalling Kshs.1.79 Billion that remained idle due to poor planning, lack of equipment, incomplete works, and governance failures' },
    ],
    example: { key: 'oag:033e2aa26aa7:p165:354', level: 'warning', office: 'County Executive of Embu', title: 'Clinic buildings paid for, then vandalized',
    quote: 'although final payments had been made, the buildings had not been put to use',
    kes: 11474068, label: 'Paid' },
  },
];

/** Three findings about the national government. */
export const NATIONAL_THREE: readonly PickedFinding[] = [
  { key: 'oag:d8c72b4fbda2:p835:2633', level: 'warning', office: 'Independent Electoral and Boundaries Commission', title: '4 law firms got more than half of its legal work',
    quote: 'four (4) law firms were awarded cases amounting to Kshs.886,186,412',
    kes: 886186412, label: 'No fair contest shown' },
  { key: 'oag:d8c72b4fbda2:p310:918', level: 'warning', office: 'State Department for Public Health and Professional Standards', title: '267 payments cancelled with no good reason given',
    quote: 'two hundred and sixty-seven (267) transactions of Kshs.459,448,302 were voided',
    kes: 459448302, label: 'Cancelled payments' },
  { key: 'oag:d8c72b4fbda2:p15:7', level: 'warning', office: 'The National Treasury', title: 'Sent to pay bills that a department did not have',
    quote: 'the subject State Department had no pending bills declared in the previous year’s audited financial statements',
    kes: 1884170000, label: 'Amount in question', page: 16 },
];

/** One finding for each county that had serious ones. The number of serious findings and the verdict come from the server. */
export const COUNTY_EXAMPLES: Record<string, PickedFinding> = {
  'tana-river': { key: 'oag:033e2aa26aa7:p47:68', level: 'serious', office: 'County Executive of Tana River', title: 'Paid 17 times for things that were not in the budget',
    quote: 'seventeen (17) transactions amounting to Kshs.75,920,449 were paid but the specific line items had not been budgeted for',
    kes: 75920449, label: 'Not in the budget' },
  'kericho': { key: 'oag:033e2aa26aa7:p448:903', level: 'serious', office: 'County Executive of Kericho', title: 'Printing and adverts with no payment papers',
    quote: 'However, payment documents in support of payments totalling Kshs.19,376,766 were not provided for audit review.',
    kes: 19376766, label: 'Not confirmed' },
  'nairobi': { key: 'oag:033e2aa26aa7:p624:1286', level: 'warning', office: 'County Executive of Nairobi City', title: 'Bills left unpaid with no reason',
    quote: 'The basis for non-payment of the remaining balance of Kshs.40,303,576,480 could not be confirmed.',
    kes: 40303576480, label: 'Not explained' },
  'west-pokot': { key: 'oag:033e2aa26aa7:p292:589', level: 'warning', office: 'County Executive of West Pokot', title: 'A tourist hotel stuck at the first floor',
    quote: 'The total amount paid as at the time of audit was an amount of Kshs.84,740,392 which included an amount of Kshs.17,722,599 paid for the second contract. Physical inspection conducted revealed that the project had stalled at first floor sub-structure and the contractor was not on site.',
    kes: 84740392, label: 'Paid so far' },
  'baringo': { key: 'oag:033e2aa26aa7:p389:783', level: 'warning', office: 'County Executive of Baringo', title: '57 transfers to people and firms not meant to get them',
    quote: 'However, review of the IFMIS payment details revealed that fifty-seven (57) transfers totalling Kshs.6,113,300 were irregularly made to suppliers and individuals who ordinarily were not expected to be paid under this account.',
    kes: 6113300, label: 'Not confirmed' },
  'narok': { key: 'oag:033e2aa26aa7:p431:863', level: 'warning', office: 'County Executive of Narok', title: 'A hospital still not in use after three years',
    quote: 'Further, the Hospital was not in use three (3) years after the expected completion date despite the payments amounting to Kshs.911,136,909 having already been made to the contractor.',
    kes: 911136909, label: 'Paid so far' },
  'vihiga': { key: 'oag:033e2aa26aa7:p501:1026', level: 'warning', office: 'County Executive of Vihiga', title: 'A hospital block still not finished a year after its deadline',
    quote: 'The project status report indicated that the total works certified to date amounted to Kshs.223,271,130, representing 56% of total cost as per interim payment certificate no.10. However, the contract agreement had already expired in May, 2024 and there was no evidence of request for renewal from the contractor or availability of a current contract.',
    kes: 223271130, label: 'Paid so far' },
  'nakuru': { key: 'oag:033e2aa26aa7:p411:823', level: 'warning', office: 'County Executive of Nakuru', title: 'KES 1.96B sent to a fund the county did not name',
    quote: 'The County Executive Receiver of Revenue - Revenue Statements under the statement of revenue and disbursements reflects an unexplained disbursement to another County Fund amount of Kshs.1,960,729,790. However, accountability for the funds was not provided by way of financial statements of the recipient or the beneficiary Fund. Further, Management did not provide a detailed schedule indicating the particulars of the Fund to which the funds were disbursed.',
    kes: 1960729790, label: 'Not accounted for' },
  'kisumu': { key: 'oag:033e2aa26aa7:p556:1155', level: 'warning', office: 'County Executive of Kisumu', title: 'KES 1.87B of bills with no papers shown',
    quote: 'However, the ageing analysis and supporting records for payables amounting to Kshs.1,870,363,993 were not provided for audit.',
    kes: 1870363993, label: 'Not confirmed' },
  'nyandarua': { key: 'oag:033e2aa26aa7:p190:421', level: 'warning', office: 'County Executive of Nyandarua', title: '1,998 payments cancelled with no papers shown',
    quote: 'However, supporting documents such as voided payment vouchers, requests to void payments, The National Treasury approval and Exchequer requisitions from the Controller of Budget were not provided for audit review. Further, the voided payments were not disclosed as pending accounts payables and the utilization of funds meant for voided transactions was not confirmed.',
    kes: 1191206248, label: 'Cancelled payments' },
  'nyamira': { key: 'oag:033e2aa26aa7:p604:1252', level: 'warning', office: 'County Executive of Nyamira', title: 'Builders paid again for the same work',
    quote: 'However, review of payment records revealed that the County Executive irregularly processed and authorized duplicate payments amounting to Kshs.8,719,154 to the same contractors for identical scope of works that had already been settled.',
    kes: 8719154, label: 'Paid again' },
  'kiambu': { key: 'oag:033e2aa26aa7:p225:509', level: 'warning', office: 'County Executive of Kiambu', title: 'Fuel drawn for vehicles that don’t run',
    quote: '(iii) Analysis of the fuel statement and the County Executive’s asset register revealed that fifty-eight (58) vehicles with a status ‘not operational’ drew fuel amounting to Kshs.67,530,512.',
    kes: 67530512, label: 'Fuel for broken vehicles' },
  'wajir': { key: 'oag:033e2aa26aa7:p90:182', level: 'warning', office: 'County Executive of Wajir', title: 'KES 694.9M of finished projects that nobody uses',
    quote: 'Physical inspection of projects conducted in the month of October, 2025 revealed that the County Executive spent an amount of Kshs.694,916,095 in execution of development projects. However, the projects were complete but not equipped/furnished and remained unutilized',
    kes: 694916095, label: 'Not in use' },
  'migori': { key: 'oag:033e2aa26aa7:p578:1202', level: 'warning', office: 'County Executive of Migori', title: 'KES 72.2M sent to schools with no record of its use shown',
    quote: 'Further, the School’s Board of Management did not submit expenditure returns. Additionally, there was no evidence of advertisements or quotations to ensure competitive procurement and minutes of the opening and evaluation committee meetings were not provided for audit.',
    kes: 72151125, label: 'Not accounted for' },
  'marsabit': { key: 'oag:033e2aa26aa7:p108:228', level: 'warning', office: 'County Executive of Marsabit', title: 'KES 1.81B of bills with no papers shown',
    quote: 'However, the County Executive did not undertake the mandatory supplier circularization and reconciliation exercise as guided by the National Treasury. In addition, the supplier confirmations, reconciliations, and supporting documentation including invoices and orders were not provided for audit.',
    kes: 1805275078, label: 'Not confirmed' },
  'lamu': { key: 'oag:033e2aa26aa7:p62:113', level: 'warning', office: 'County Executive of Lamu', title: 'Fuel bought by asking for price quotes instead of a tender',
    quote: 'The expenditure includes an amount of Kshs.67,560,295 in respect to fuel, oil and lubricants. Review of the procurement documents revealed that the County Executive procured fuel, oil and lubricants through request for quotations.',
    kes: 67560295, label: 'Spent on fuel' },
  'siaya': { key: 'oag:033e2aa26aa7:p548:1135', level: 'warning', office: 'County Executive of Siaya', title: 'KES 20.5M of theatre equipment never installed',
    quote: 'However, physical inspection carried out in October, 2025 revealed that the medical equipment was yet to be installed and commissioned eight (8) months after delivery with some of them stored in the open and unsecured spaces exposing them to dust, moisture and physical deterioration.',
    kes: 20477338, label: 'Paid' },
  'muranga': { key: 'oag:033e2aa26aa7:p218:495', level: 'warning', office: 'County Executive of Murang’a', title: 'Bills from as far back as 2015 still not paid',
    quote: 'Although the County Executive made efforts to settle pending bills during the year, historical pending bills dating back to the year 2015 amounting to Kshs.448,144,407 remained unpaid and were not treated as a first charge on the budget.',
    kes: 448144407, label: 'Still owed' },
  'homa-bay': { key: 'oag:033e2aa26aa7:p570:1186', level: 'warning', office: 'County Executive of Homa Bay', title: 'Hospitals did not get back all the money they collected',
    quote: 'However, the Special Purpose Account reimbursed a total of Kshs.687,007,505 to the health facilities resulting in a deficit of Kshs.228,934,221.',
    kes: 228934221, label: 'Not given back' },
  'mandera': { key: 'oag:033e2aa26aa7:p102:212', level: 'warning', office: 'County Executive of Mandera', title: 'Hospital power and water bills paid for a second time',
    quote: 'However, Management had already transferred funds amounting to Kshs.37,500,000 to Mandera County Referral Hospital and other Sub-County Hospitals specifically to manage their operations and expenditures, including utility bills. Despite these transfers, the County Executive continued to settle utility bills on behalf of the hospitals.',
    kes: 16150437, label: 'Bills it also paid' },
  'busia': { key: 'oag:033e2aa26aa7:p535:1104', level: 'warning', office: 'County Executive of Busia', title: 'A hospital computer system put in only one hospital',
    quote: 'However, verification of the implementation of the contract agreement revealed that the Hospital Information Management System was only installed at Busia County Referral Hospital and not at the other Sub-County Hospitals within the County.',
    kes: 59885232, label: 'Contract' },
};

/** What people call the work of each group, for the search at the top. */
export const GROUP_WORDS: Record<MinistryGroupSlug, readonly { en: string; sw: string }[]> = {
  education: [{ en: 'Schools', sw: 'Shule' }, { en: 'Teachers', sw: 'Walimu' }, { en: 'Universities', sw: 'Vyuo vikuu' }, { en: 'Colleges', sw: 'Vyuo vya ufundi' }],
  'energy-roads-ict': [{ en: 'Roads', sw: 'Barabara' }, { en: 'Housing', sw: 'Makazi' }, { en: 'Transport', sw: 'Uchukuzi' }, { en: 'Energy', sw: 'Nishati' }, { en: 'Electricity', sw: 'Umeme' }, { en: 'ICT', sw: 'TEHAMA' }],
  'public-administration': [{ en: 'Treasury', sw: 'Hazina' }, { en: 'Pensions', sw: 'Pensheni' }, { en: 'Parliament', sw: 'Bunge' }, { en: 'Foreign affairs', sw: 'Mambo ya nje' }, { en: 'Economic planning', sw: 'Mipango ya uchumi' }],
  'justice-law-order': [{ en: 'Police', sw: 'Polisi' }, { en: 'Prisons', sw: 'Magereza' }, { en: 'Courts', sw: 'Mahakama' }, { en: 'Elections (IEBC)', sw: 'Uchaguzi (IEBC)' }, { en: 'Internal security', sw: 'Usalama wa ndani' }],
  'national-security': [{ en: 'Defence', sw: 'Ulinzi' }, { en: 'Army', sw: 'Jeshi' }, { en: 'Intelligence (NIS)', sw: 'Ujasusi (NIS)' }],
  health: [{ en: 'Hospitals', sw: 'Hospitali' }, { en: 'Public health', sw: 'Afya ya umma' }, { en: 'Health cover (SHA)', sw: 'Bima ya afya (SHA)' }, { en: 'Vaccines', sw: 'Chanjo' }],
  agriculture: [{ en: 'Farming', sw: 'Kilimo' }, { en: 'Fertilizer', sw: 'Mbolea' }, { en: 'Land', sw: 'Ardhi' }, { en: 'Livestock', sw: 'Mifugo' }, { en: 'Fisheries', sw: 'Uvuvi' }],
  'environment-water': [{ en: 'Water', sw: 'Maji' }, { en: 'Forests', sw: 'Misitu' }, { en: 'Wildlife', sw: 'Wanyamapori' }, { en: 'Irrigation', sw: 'Umwagiliaji' }, { en: 'Mining', sw: 'Madini' }],
  'social-protection': [{ en: 'Cash for older people', sw: 'Pesa za wazee' }, { en: 'Children', sw: 'Watoto' }, { en: 'Sports', sw: 'Michezo' }, { en: 'Youth', sw: 'Vijana' }, { en: 'Labour', sw: 'Kazi' }],
  'trade-economy': [{ en: 'Tourism', sw: 'Utalii' }, { en: 'Small business', sw: 'Biashara ndogo' }, { en: 'Industry', sw: 'Viwanda' }, { en: 'Cooperatives', sw: 'Vyama vya ushirika' }],
};
