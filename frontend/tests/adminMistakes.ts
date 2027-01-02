/** Made-up reports, as the server answers. */
export const READY = { tables: true, email: true, server: true, kept_days: 90 };
export const ONE = '33333333-3333-4333-8333-333333333333';
export const WORDS = 'The year on this finding says 2024/25. The report I opened is for 2023/24.';
export const row = (more: object = {}) => ({
  id: ONE, title: 'Example County, What the auditor found', state: 'new', message: WORDS, sender: 'reader', received_at: '2027-01-02T10:14:00', started: false, ...more,
});
export const EMPTY = { verdict: null, figure: null, report_says: null, public_summary: null, named_body: null, answer: null };
export const mistake = (more: object = {}) => ({
  ...row(), page: '/counties/nairobi-county?tab=auditor', left_email: true, organisation: null, link: 'https://example.com/their-report',
  revision: 1, saved_at: null, work: EMPTY, on_the_site: [{ name: 'Year', says: '2024/25', report_url: 'https://example.com/report.pdf#page=391' }],
  email: { subject: 'About the mistake you reported to AuditGava', before: 'You told AuditGava about a mistake on this page: Example County, What the auditor found.', after: 'AuditGava\nhttps://www.auditgava.com/corrections' },
  done: null, setup: READY, ...more,
});
