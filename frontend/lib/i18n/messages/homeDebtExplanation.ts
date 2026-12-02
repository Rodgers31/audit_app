export const HOME_DEBT_EXPLANATION = {
  title: {
    en: 'Why do the debt figures differ?',
    sw: 'Kwa nini takwimu za deni zinatofautiana?',
    plain: 'Why are there two debt totals?',
  },
  intro: {
    en: 'The loan register adds individual balances. The published debt series gives a total for a reporting period.',
    sw: 'Rejesta ya mikopo hujumlisha salio la kila mkopo. Takwimu zilizochapishwa zinaonyesha jumla ya deni kwa kipindi husika.',
    plain: 'One figure adds up the loans in the register. The other comes from a published debt report for a specific period.',
  },
  register: { en: 'Loan register', sw: 'Rejesta ya mikopo', plain: 'Debt in the loan records' },
  amountMissing: { en: 'Amount unavailable', sw: 'Kiasi hakipatikani', plain: 'No amount is available' },
  reportingDate: { en: 'Reporting date: {date}.', sw: 'Tarehe ya taarifa: {date}.', plain: 'Reported for {date}.' },
  dateMissing: {
    en: 'A common reporting date is unavailable.',
    sw: 'Tarehe ya taarifa inayotumika kwa mikopo yote haipatikani.',
    plain: 'The loan records have no shared reporting date.',
  },
  history: { en: 'Published debt series', sw: 'Takwimu za deni zilizochapishwa', plain: 'Published debt total' },
  publication: {
    en: 'Central Bank of Kenya · {period}.',
    sw: 'Benki Kuu ya Kenya · {period}.',
    plain: 'Central Bank of Kenya report for {period}.',
  },
  publicationMissing: {
    en: 'A verified amount and reporting period are unavailable.',
    sw: 'Kiasi na kipindi cha taarifa vilivyothibitishwa havipatikani.',
    plain: 'We could not verify the amount and the period it covers.',
  },
  difference: {
    en: 'Difference between the two figures: {amount}.',
    sw: 'Tofauti kati ya kiasi hicho: {amount}.',
    plain: 'The two amounts differ by {amount}.',
  },
  reconciliation: {
    en: 'Reconciling the amounts requires matching the reporting dates, scope and components of the two series.',
    sw: 'Ili kueleza tofauti, ni lazima kulinganisha tarehe za taarifa, wigo na vipengele vilivyojumuishwa katika kila jumla.',
    plain: 'To explain the difference, we need to match the dates, who is covered and what each total includes.',
  },
  debt: {
    en: 'View debt and stalled payments',
    sw: 'Angalia deni na ankara ambazo hazijalipwa',
    plain: 'See government debt and unpaid bills',
  },
  dismiss: { en: 'Got it', sw: 'Nimeelewa', plain: 'Done' },
} as const;
