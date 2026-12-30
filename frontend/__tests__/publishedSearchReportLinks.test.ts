import type { FindingDetailItem, FindingsListData } from '@/lib/api/audits';
import { findPublishedAuditResults } from '@/lib/search/publishedSearch';

const SITE = 'https://oagkenya.go.ke/audit-reports/auditor-generals-report-on-county-governments/view';
const OURS = 'https://www.auditgava.com/api/v1/audit-reports/aa72b0a512fe/open?page=31';

function hrefs(source_document_url: string) {
  const item = { id: 1, finding_title: 'Road works', finding_text: '', page_ref: '31', source_document_url };
  return findPublishedAuditResults({ items: [item as FindingDetailItem] } as FindingsListData, 'road').map(r => r.href);
}

test.each([
  `${SITE}#page=31`,
  `${OURS}#page=31`,
  'https://cob.go.ke/report.pdf#page=31',
])('a finding opens its report at the cited page: %s', url => {
  expect(hrefs(url)).toEqual([url]);
});

test.each([
  SITE,
  `${SITE}#page=30`,
  'https://oagkenya.go.ke/audit-reports#page=31',
  'https://www.auditgava.com/api/v1/audit-reports/aa72b0a512fe/copy#page=31',
])('an address that is not the cited page is not offered: %s', url => {
  expect(hrefs(url)).toEqual([]);
});
