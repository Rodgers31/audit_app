import { enactedEquitableShare, type CivicFigure } from '@/lib/api/civic';

const citation = {
  url: 'https://kenyalaw.org/akn/ke/act/2026/17/eng@2026-06-19/publication',
  page: 5,
  printed_page: 341,
  title: 'Division of Revenue Act, 2026 (No. 17)',
  publisher: 'Government Printer',
  edition: 'Kenya Gazette Supplement No. 149, 2026-06-19',
  locator: 'Section 4 Schedule, line D',
};

const figure: CivicFigure = {
  available: true,
  value: 428_000_000_000,
  unit: 'kes',
  period: 'FY 2026/27',
  basis: 'enacted_national_allocation',
  source: citation.title,
  as_of: '2026-06-19',
  data_quality: 'official',
  citation,
};

test('links the approved statutory observation to its physical PDF page', () => {
  expect(enactedEquitableShare(figure)).toEqual({
    amountKes: figure.value,
    period: figure.period,
    sourceHref: `${citation.url}#page=5`,
    sourceLabel: citation.title,
    sourcePage: 5,
  });
});

test.each([
  ['missing', { available: false, value: null }],
  ['unknown amount', { value: null }],
  ['different fiscal year', { period: 'FY 2027/28' }],
  ['county receipt basis', { basis: 'reported_receipts' }],
  ['bill', { citation: { ...citation, url: 'https://www.parliament.go.ke/mediated-division-bill.pdf' } }],
  ['different edition', { citation: { ...citation, url: citation.url.replace('06-19', '07-03') } }],
  ['different schedule', { citation: { ...citation, page: 4 } }],
  ['corroborating county Act as primary', { citation: { ...citation, url: citation.url.replace('/17/', '/22/') } }],
])('withholds the statutory observation for %s', (_name, overrides) => {
  expect(enactedEquitableShare({ ...figure, ...overrides })).toBeNull();
});
