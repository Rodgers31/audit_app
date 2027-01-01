/** Made-up figures for the browser tests: the five styles, long names, and amounts from thousands to trillions. */
const figure = (key, sentence, picture, label, page = null, over = {}) => ({
  key, group: 'counties', sentence, words: sentence, hashtags: ['CountyBudgets'], page_url: '/counties', picture: { parts: [], ...picture },
  source: { label, page, url: 'https://example.com/report.pdf' },
  proof: { shown: picture.big, printed: picture.big || '1', unit: null, table: null, row: null, quote: null }, early: false, ...over,
});
const two = (a, b, words = ['Debt', 'Everything else']) => [{ label: words[0], value: String(a), amount: a }, { label: words[1], value: String(b), amount: b }];
const owes = (name, amount, sentence = `${name} owes ${amount} in unpaid bills.`) => figure(`fixture:big:${name}`, sentence,
  { style: 'big', top: `${name} owes`, big: amount, bottom: 'in unpaid bills', art: 'bills' }, 'Controller of Budget, 2025/26', 52);
const FIGURES = [
  owes('Nairobi County', 'KES 86.9 billion'),
  figure('fixture:note', '72 of every 100 shillings the government raised went to debt.',
    { style: 'note', top: '72 of every 100 shillings the government raised went to debt', big: '72', bottom: '28 were left for everything else', parts: two(72, 28) }, 'Treasury, 2025/26', null, { group: 'debt', early: true }),
  figure('fixture:receipt', 'Books that don’t match are the auditor’s biggest county problem, at KES 36 billion.',
    { style: 'receipt', top: 'What the auditor questioned', big: '', bottom: '', parts: [['Books don’t match', '36B'], ['Stalled projects', '14.58B'], ['Buying rules broken', '14.45B'], ['Staff deductions', '12.22B']].map(([label, value]) => ({ label, value })) },
    'Auditor-General, counties, 2024/25', null, { group: 'audits' }),
  figure('fixture:stamp', 'Only Makueni got a clean report, out of 47 counties.',
    { style: 'stamp', top: '1 of 47 counties got a clean report', big: 'Makueni', bottom: '', parts: two(1, 46, ['Clean', 'Not clean']) }, 'Auditor-General, 2024/25', null, { group: 'audits' }),
  figure('fixture:bar', 'Narok owes suppliers 25 of every 100 shillings in a year’s budget.',
    { style: 'bar', top: '', big: '25 of every 100 shillings', bottom: 'is what Narok owes its suppliers, set against a year’s budget', parts: two(25, 75, ['Owed', 'The rest']) }, 'Controller of Budget, 2025/26'),
  owes('Elgeyo Marakwet County Executive', 'KES 950 thousand'),
  owes('Tharaka Nithi County', 'KES 5.486 trillion'),
  figure('fixture:big:debt', 'The national government owes KES 12.84 trillion, more than it has ever owed before.',
    { style: 'big', top: 'The national government of Kenya owes lenders at home and abroad', big: 'KES 12.84 trillion', bottom: 'more than it has ever owed before', tone: 'bad' }, 'National Treasury, Public Debt Bulletin, September 2026', 14, { group: 'debt' }),
  figure('fixture:note:thin', 'The national government of Kenya kept 3 of every 100 shillings it raised for new roads, schools and hospitals in the counties.',
    { style: 'note', top: '3 of every 100 shillings it raised went to new roads, schools and hospitals', big: '3', bottom: '97 went to salaries, debt and everyday running', parts: two(3, 97), tone: 'good' }, 'Controller of Budget, national government, 2025/26', 118, { group: 'budget' }),
  figure('fixture:note:words', 'Elgeyo Marakwet spent KES 1.25 trillion of KES 5.486 trillion.',
    { style: 'note', top: 'Elgeyo Marakwet spent KES 1.25 trillion of KES 5.486 trillion', big: '', bottom: 'The rest was not spent', parts: [{ label: 'Spent', value: 'KES 1.25T', amount: 1.25 }, { label: 'Not spent', value: 'KES 4.236T', amount: 4.236 }] }, 'Controller of Budget, 2025/26', 7),
  figure('fixture:receipt:long', 'Elgeyo Marakwet’s biggest audit problems.',
    { style: 'receipt', top: 'What the auditor questioned at Elgeyo Marakwet County Executive', big: '', bottom: 'The largest four of 31 findings', parts: [['Payments without papers', '5.486 trillion'], ['Statutory deductions not sent', '950 thousand'], ['Land with no title deed', '1.2 million'], ['Roads paid for and not found', '14.45 billion']].map(([label, value]) => ({ label, value })) },
    'Auditor-General, county executives, 2024/25', 1204, { group: 'audits' }),
  figure('fixture:stamp:long', 'Elgeyo Marakwet got a qualified report.',
    { style: 'stamp', top: '46 of 47 county executives did not get a clean report from the auditor', big: 'Elgeyo Marakwet', bottom: 'Qualified, for the fourth year running', parts: two(46, 1, ['Not clean', 'Clean']), tone: 'bad' }, 'Auditor-General, 2024/25', 9, { group: 'audits' }),
  figure('fixture:bar:long', 'Elgeyo Marakwet County spent KES 950 thousand of KES 5.486 trillion.',
    { style: 'bar', top: 'Elgeyo Marakwet County Executive has spent', big: 'KES 950 thousand of every KES 5.486 trillion', bottom: 'it planned to spend on new roads, schools and hospitals this year', parts: two(1, 99, ['Spent', 'Not spent']) }, 'Controller of Budget, 2025/26', 301),
];
module.exports = { FIGURES };
