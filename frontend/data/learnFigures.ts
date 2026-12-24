/**
 * The figures in the three Learn guides, copied from the reports named here.
 * They are written down, not loaded, because each guide's sentences are about
 * one year's figures. When a new year's report is out, change the figures and
 * the sentences together: __tests__/learnFigures.test.ts checks the sums.
 */

/** Treasury, Budget Summary for 2026/27, "2026/27 Approved Budget" column, PDF page 63. KES billion. */
export const BUDGET = {
  year: '2026/27',
  source: {
    url: 'https://www.treasury.go.ke/sites/default/files/Budget%20summary/Budget%20Summary%20for%20the%20FY%202026_27%20Budget.pdf',
    page: 63,
  },
  spending: 4785.2,
  interest: 1254.2,
  /** Recurrent spending, 3,538.7, without the interest */
  running: 2284.5,
  /** The total leaves out the table's separate Equalization Fund line, 9.6. */
  development: 749.0,
  /** Too small to draw: under 0.1 of every 100 */
  contingency: 2.0,
  counties: 495.5,
  tax: 2858.7,
  /** Money ministries raise and keep: "A-I-A" */
  ministryFees: 644.0,
  /** Non-tax revenue 127.1 and grants 43.6 */
  other: 170.7,
  borrowing: 1111.8,
  /** The counties' equitable share, inside `counties` */
  equitableShare: 420.0,
} as const;

/** Of every 100 shillings in the budget, rounded so that each set adds to 100. */
export const OF_100 = {
  out: { interest: 26, running: 48, development: 16, counties: 10 },
  in: { tax: 60, ministryFees: 13, other: 4, missing: 23 },
} as const;

/** Treasury, Monthly Debt Bulletin, September 2026, PDF page 1. KES billion. */
export const DEBT = {
  total: 13532.78,
  source: { url: 'https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/September%202026%20Monthly%20Bulletin.pdf', page: 1 },
} as const;

/** Controller of Budget, county report for 2025/26. */
export const COUNTY_REPORT = {
  year: '2025/26',
  url: 'https://cob.go.ke/download/county-governments-budget-implementation-review-report-for-the-financial-year-2025-26/?wpdmdl=16482',
} as const;

/** Nairobi in the county report, PDF pages 600, 601 and 604. KES. */
export const NAIROBI = {
  equitableShare: 21_417_000_000,
  extra: 223_815_962,
  /** 12,340.6m of rates and fees, 2,874.8m from hospitals, 321.6m ministries kept and 2.5m other */
  raised: 15_539_424_790,
  leftOver: 737_746_179,
  total: 37_917_986_931,
  spent: 33_100_000_000,
} as const;

/** What each county got from the equitable share in 2025/26. The first page of each county's own part of the report. KES. */
export const COUNTY_SHARES: readonly { name: string; page: number; value: number }[] = [
  { name: 'Nairobi', page: 600, value: 21_417_000_000 },
  { name: 'Nakuru', page: 624, value: 14_455_147_658 },
  { name: 'Turkana', page: 832, value: 13_892_577_371 },
  { name: 'Kakamega', page: 236, value: 13_674_848_566 },
  { name: 'Kiambu', page: 275, value: 13_071_817_986 },
  { name: 'Kilifi', page: 312, value: 12_813_396_769 },
  { name: 'Mandera', page: 482, value: 12_265_064_990 },
  { name: 'Bungoma', page: 94, value: 11_838_054_667 },
  { name: 'Kitui', page: 367, value: 11_503_907_836 },
  { name: 'Meru', page: 520, value: 10_553_946_059 },
  { name: 'Wajir', page: 882, value: 10_506_449_289 },
  { name: 'Machakos', page: 438, value: 10_179_132_679 },
  { name: 'Kisii', page: 330, value: 9_819_721_768 },
  { name: 'Narok', page: 661, value: 9_770_317_146 },
  { name: 'Kwale', page: 385, value: 9_078_699_643 },
  { name: 'Uasin Gishu', page: 847, value: 8_977_014_770 },
  { name: 'Makueni', page: 462, value: 8_976_335_654 },
  { name: 'Kisumu', page: 349, value: 8_902_026_938 },
  { name: 'Kajiado', page: 218, value: 8_894_254_886 },
  { name: 'Migori', page: 546, value: 8_883_939_720 },
  { name: 'Garissa', page: 163, value: 8_877_784_676 },
  { name: 'Homa Bay', page: 182, value: 8_646_376_063 },
  { name: 'Mombasa', page: 564, value: 8_383_385_281 },
  { name: 'Marsabit', page: 500, value: 8_105_669_078 },
  { name: 'Trans Nzoia', page: 815, value: 7_991_120_837 },
  { name: 'Murang’a', page: 582, value: 7_969_464_876 },
  { name: 'Busia', page: 112, value: 7_956_564_058 },
  { name: 'Nandi', page: 644, value: 7_771_778_066 },
  { name: 'Siaya', page: 748, value: 7_754_478_885 },
  { name: 'Bomet', page: 77, value: 7_447_200_499 },
  { name: 'Tana River', page: 782, value: 7_222_474_730 },
  { name: 'Kericho', page: 256, value: 7_178_668_356 },
  { name: 'Baringo', page: 59, value: 7_083_683_384 },
  { name: 'West Pokot', page: 898, value: 7_002_426_008 },
  { name: 'Nyeri', page: 712, value: 6_985_132_673 },
  { name: 'Nyandarua', page: 693, value: 6_662_675_631 },
  { name: 'Samburu', page: 729, value: 6_336_970_364 },
  { name: 'Kirinyaga', page: 296, value: 6_151_661_892 },
  { name: 'Laikipia', page: 404, value: 6_104_082_008 },
  { name: 'Embu', page: 145, value: 6_077_441_672 },
  { name: 'Nyamira', page: 676, value: 6_073_434_355 },
  { name: 'Vihiga', page: 864, value: 6_008_751_224 },
  { name: 'Taita Taveta', page: 765, value: 5_760_449_685 },
  { name: 'Isiolo', page: 199, value: 5_631_357_298 },
  { name: 'Elgeyo Marakwet', page: 128, value: 5_515_146_712 },
  { name: 'Tharaka Nithi', page: 798, value: 5_058_286_293 },
  { name: 'Lamu', page: 420, value: 3_857_621_202 },
];

/** Auditor-General, county executives, 2024/25, PDF pages 685 to 687. */
export const VERDICT_COUNTS = {
  year: '2024/25',
  clean: 1,
  parts: 44,
  wrong: 2,
  unjudged: 0,
  source: { url: 'https://oagkenya.go.ke/audit-reports/auditor-generals-report-on-county-governments-county-executives-2024-2025-1/view', page: 685 },
} as const;
