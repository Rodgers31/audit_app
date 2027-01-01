/** Hard figures for the pictures: the longest real names, amounts from thousands to trillions, and shares near nothing and near everything. */
const { FIGURES } = require('./figures.cjs');
const NAMES = ['Elgeyo Marakwet County Executive', 'Tharaka Nithi County Assembly', 'State Department for Information Communications Technology and Digital Economy',
  'State Department for Micro, Small and Medium Enterprises (MSMED) Development', 'Independent Electoral and Boundaries Commission Staff Mortgage and Car Loan Scheme', 'Lamu County'];
const AMOUNTS = ['KES 950 thousand', 'KES 999.99 million', 'KES 888.88 billion', 'KES 5.486 trillion', 'KES 12.84 trillion'];
const SHARES = [0.4, 1, 25, 72, 99, 99.6];
const TITLES = ['283 payments cancelled, with no proof shown that the budget office was told', 'KES 92.81B for schools based on pupil numbers, with no proof of checks shown', 'in unpaid bills'];
const LABELS = ['Controller of Budget, 2025/26', 'National Treasury, Public Debt Bulletin, September 2026', 'Auditor-General, county executives, 2024/25'];
const shown = Object.fromEntries(FIGURES.slice(0, 5).map(figure => [figure.picture.style, figure]));
/** One figure in each style, for each round. */
const ROUNDS = NAMES.flatMap((name, n) => AMOUNTS.map((amount, a) => {
  const i = n * AMOUNTS.length + a, share = SHARES[i % SHARES.length], left = Math.round((100 - share) * 10) / 10, page = [7, 52, 1204][i % 3];
  const parts = [{ label: 'Spent', value: String(share), amount: share }, { label: 'Not spent', value: String(left), amount: left }];
  const make = (style, picture, sentence) => ({ ...shown[style], key: `long:${style}:${i}`, sentence, picture: { parts: [], top: '', big: '', bottom: '', ...picture, style },
    source: { ...shown[style].source, label: LABELS[i % 3], page }, early: i % 2 === 0, proof: { ...shown[style].proof, shown: picture.big || amount } });
  return [
    make('big', { top: `${name} owes`, big: amount, bottom: TITLES[i % 3], ...(i % 3 === 2 ? { art: 'bills' } : {}) }, `${name} owes ${amount}.`),
    make('note', { top: `${share} of every 100 shillings ${name} raised went to debt`, big: String(share), bottom: `${left} were left for everything else`, parts }, `${share} of every 100 shillings went to debt.`),
    make('receipt', { top: `What the auditor questioned at ${name}`, bottom: 'The largest four of 31 findings',
      parts: [['Payments without papers', amount], ['Statutory deductions not sent', AMOUNTS[(a + 1) % 5]], ['Land with no title deed', AMOUNTS[(a + 2) % 5]], ['Roads paid for and not found', AMOUNTS[(a + 3) % 5]]].map(([label, value]) => ({ label, value: value.replace('KES ', '') })) },
    `What the auditor questioned at ${name}.`),
    make('stamp', { top: '46 of 47 county executives did not get a clean report', big: ['Elgeyo Marakwet', 'Disclaimer', 'Tharaka Nithi', '14 clean', 'Lamu'][a], bottom: a % 2 ? `${name}, for the fourth year running` : '', tone: a % 2 ? 'bad' : 'good',
      parts: [{ label: 'Clean', value: '1', amount: 1 }, { label: 'Not clean', value: '46', amount: 46 }] }, `46 of 47 did not get a clean report, and ${name} was one.`),
    make('bar', { top: a % 2 ? `${name} has spent` : '', big: a % 2 ? `${amount} of KES 5.486 trillion` : `${share} of every 100 shillings`, bottom: `is what ${name} spent of its 2025/26 budget`, parts }, `${name} spent ${share} of every 100 shillings.`),
  ];
}));
module.exports = { NAMES, ROUNDS, TITLES };
