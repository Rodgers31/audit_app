export const PUBLIC_SEARCH_MESSAGES = {
  label: { en: 'Search AuditGava', sw: 'Tafuta kwenye AuditGava', plain: 'Search AuditGava' },
  close: { en: 'Close search', sw: 'Funga utafutaji', plain: 'Close search' },
  placeholder: {
    en: 'Search counties, findings, words',
    sw: 'Tafuta kaunti, hoja za ukaguzi au maneno',
    plain: 'Search counties, findings, words',
  },
  help: {
    en: 'Search for a county, a ministry, an audit finding, an article of the Constitution, a word or a lender.',
    sw: 'Tafuta kaunti, wizara, hoja ya ukaguzi, ibara ya Katiba, neno au mkopeshaji.',
    plain: 'Search for a county, a ministry, an audit finding, an article of the Constitution, a word or a lender.',
  },
  clear: { en: 'Clear search', sw: 'Futa utafutaji', plain: 'Clear search' },
  counties: { en: 'Counties', sw: 'Kaunti', plain: 'Counties' },
  ministries: { en: 'Ministries', sw: 'Wizara', plain: 'Ministries' },
  ministriesUnavailable: {
    en: 'We could not search for ministries.',
    sw: 'Utafutaji wa wizara haupatikani.',
    plain: 'We could not search for ministries.',
  },
  findings: { en: 'Audit findings', sw: 'Hoja za ukaguzi', plain: 'Audit findings' },
  articles: { en: 'Constitution articles', sw: 'Ibara za Katiba', plain: 'Constitution articles' },
  glossary: { en: 'Words made simple', sw: 'Maneno kwa lugha rahisi', plain: 'Words made simple' },
  lenders: { en: 'Lenders', sw: 'Wakopeshaji', plain: 'Lenders' },
  openReportPage: {
    en: 'Read the finding on its report page',
    sw: 'Soma hoja kwenye ukurasa wake wa ripoti',
    plain: 'Read the finding on its report page',
  },
  openLoanRegister: {
    en: 'See this lender in the list of loans',
    sw: 'Tazama mkopeshaji huyu kwenye orodha ya mikopo',
    plain: 'See this lender in the list of loans',
  },
  findingsCoverage: {
    en: 'Shows up to five findings, each with a link to its page in the report.',
    sw: 'Inaonyesha hadi hoja tano, kila moja na kiungo cha ukurasa wake wa ripoti.',
    plain: 'Shows up to five findings, each with a link to its page in the report.',
  },
  noCitedFindings: {
    en: 'The findings that match have no link to a page in a report.',
    sw: 'Hoja zinazolingana hazina kiungo cha ukurasa wa ripoti.',
    plain: 'The findings that match have no link to a page in a report.',
  },
  article: { en: 'Article {number}', sw: 'Ibara ya {number}', plain: 'Article {number}' },
  short: {
    en: 'Type at least three letters to search everything, or type an article number.',
    sw: 'Andika angalau herufi tatu ili kutafuta kila mahali, au andika nambari ya ibara.',
    plain: 'Type at least three letters to search everything, or type an article number.',
  },
  loading: {
    en: 'Searching…',
    sw: 'Inatafuta…',
    plain: 'Searching…',
  },
  empty: {
    en: 'Nothing matches that.',
    sw: 'Hakuna kinacholingana na hilo.',
    plain: 'Nothing matches that.',
  },
  one: { en: 'One result shown.', sw: 'Tokeo moja limeonyeshwa.', plain: 'One result shown.' },
  many: { en: '{count} results shown.', sw: 'Matokeo {count} yameonyeshwa.', plain: '{count} results shown.' },
  partial: {
    en: 'We could only search some Constitution articles.',
    sw: 'Maandishi ya baadhi ya ibara za Katiba hayapatikani.',
    plain: 'We could only search some Constitution articles.',
  },
  unavailable: {
    en: 'We could not search the Constitution text. Try an article number.',
    sw: 'Utafutaji wa ibara za Katiba haupatikani. Jaribu nambari ya ibara.',
    plain: 'We could not search the Constitution text. Try an article number.',
  },
  findingsUnavailable: {
    en: 'We could not search audit findings.',
    sw: 'Utafutaji wa hoja za ukaguzi haupatikani.',
    plain: 'We could not search audit findings.',
  },
  lendersUnavailable: {
    en: 'We could not search lenders.',
    sw: 'Utafutaji wa wakopeshaji haupatikani.',
    plain: 'We could not search lenders.',
  },
} as const;
