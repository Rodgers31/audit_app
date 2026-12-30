/**
 * Facts on Nairobi's page that no route sends. Each was read in the report named
 * beside it, at the PDF page given, and `words` is copied from that page.
 */
const POPULAR = {
  title: 'Auditor-General’s report on county governments for the public, 2024/25',
  url: 'https://oagkenya.go.ke/audit-reports/auditor-generals-simplified-report-on-county-government-2024-2025/view',
} as const;

/** Spending the Auditor-General could not account for, by county. Only the first two are named. */
export const UNACCOUNTED = {
  year: '2024/25',
  counties: [
    { id: 'nairobi', kes: 8_370_000_000 },
    { id: 'kiambu', kes: 855_000_000 },
  ],
  source: { ...POPULAR, page: 28 },
  words: 'The County Executive with the highest unaccounted for expenditure being Nairobi City County Executive with Kshs.8.37 Billion followed by Kiambu County Executive with Kshs.855 Million.',
} as const;

/** The same finding in two audits. The 2020/21 report is no longer on the auditor's website. */
export const CANCELLED = [
  {
    year: '2020/21', payments: 1192, kes: 4_066_735_905, page: 461, key: 'oag:15a1f266881c:p461:982', url: null,
    report: 'Report of the Auditor-General on county executives, 2020/21',
    words: '1,192 payment transactions with a total expenditure of Kshs.4,066,735,905 which were invalidated during the year under review. However, there was no documentary evidence provided to support authorization and reasons for invalidation of the transactions',
  },
  {
    year: '2024/25', payments: 1376, kes: 6_206_840_196, page: 632, key: 'oag:033e2aa26aa7:p632:1294',
    url: 'https://oagkenya.go.ke/audit-reports/auditor-generals-report-on-county-governments-county-executives-2024-2025-1/view',
    report: 'Auditor-General’s report on county governments, county executives, 2024/25',
    words: 'one thousand three hundred and seventy-six (1,376) transactions totalling Kshs.6,206,840,196 were voided during the year under review. Management did not provide the reasons for voiding the transactions which had been approved by the Controller of Budget for payment.',
  },
] as const;
