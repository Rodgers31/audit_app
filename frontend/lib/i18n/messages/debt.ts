import type { Translation } from '../messages';

export const DEBT_MESSAGES = {
  'debt.headline.reporting_date': {
    en: 'Reporting date {date}',
    sw: 'Tarehe ya taarifa ni {date}',
    plain: 'Reported for {date}',
  },
  'debt.headline.scope': {
    en: 'Coverage: {scope}', sw: 'Wigo: {scope}', plain: 'Debt covered: {scope}',
  },
  'debt.headline.precision': {
    en: 'Source precision: KES {amount}', sw: 'Usahihi wa chanzo: KES {amount}', plain: 'The source rounds to KES {amount}',
  },
  'debt.headline.scope_ppg': {
    en: 'Gross public and publicly guaranteed debt', sw: 'Jumla ya deni la umma na deni lenye dhamana ya serikali',
    plain: 'Total public debt, including debt the government guarantees',
  },
  'debt.headline.provisional': {
    en: 'Provisional', sw: 'Ya muda', plain: 'May be revised',
  },
  'debt.headline.component_rounding': {
    en: 'The published components differ from the printed total by KES {amount} because of rounding.',
    sw: 'Kiasi cha vipengele vilivyochapishwa kinatofautiana na jumla iliyochapishwa kwa KES {amount} kwa sababu ya kuviringisha.',
    plain: 'The parts were rounded. They differ from the total by KES {amount}.',
  },
  'debt.headline.source_page': {
    en: '{title} · PDF page {page}', sw: '{title} · Ukurasa wa PDF {page}', plain: '{title} · PDF page {page}',
  },
  'debt.headline.register_mixed_dates': {
    en: 'The records have different reporting dates.', sw: 'Rekodi zina tarehe tofauti za taarifa.', plain: 'The loans were reported on different dates.',
  },
  'debt.lenders.domestic': { en: 'Domestic', sw: 'Ndani ya nchi', plain: 'Within Kenya' },
  'debt.lenders.external': { en: 'External', sw: 'Nje ya nchi', plain: 'Outside Kenya' },
  'debt.gdp.reviewed_imf_basis': {
    en: 'Nominal debt · IMF WEO reports Kenya’s central government gross debt as a share of GDP.',
    sw: 'Deni kwa bei za sasa · WEO ya IMF inaonyesha jumla ya deni la serikali kuu ya Kenya kama sehemu ya Pato la Taifa.',
    plain: 'The IMF compares the Kenyan central government’s debt with the size of the economy at current prices.',
  },
  'debt.gdp.year': { en: 'Reference year: {year}', sw: 'Mwaka unaorejelewa: {year}', plain: 'Year: {year}' },
  'debt.gdp.snapshot_date': { en: 'Data snapshot: {date}', sw: 'Tarehe ya kukusanya data: {date}', plain: 'Data captured on {date}' },
  'debt.gdp.snapshot_date_missing': { en: 'Data snapshot date unconfirmed', sw: 'Tarehe ya kukusanya data haijathibitishwa', plain: 'The date this data was captured is unknown' },
  'debt.gdp.history_period': {
    en: 'Calendar years, averaged from July–June fiscal years.',
    sw: 'Miaka ya kalenda, kwa wastani wa miaka ya fedha ya Julai hadi Juni.',
    plain: 'The IMF averages July–June financial years to report January–December figures.',
  },
  'debt.gdp.history_coverage': {
    en: 'Kenya coverage in this IMF series is central government.',
    sw: 'Kwa Kenya, mfululizo huu wa IMF unahusu serikali kuu.',
    plain: 'For Kenya, these IMF figures cover the central government.',
  },
  'debt.gdp.history_workbook': { en: '{edition} IMF workbook', sw: 'Jedwali la IMF la {edition}', plain: '{edition} IMF spreadsheet' },
  'debt.gdp.history_locator': { en: '{sheet} worksheet · row {row}', sw: 'Laha ya {sheet} · safu ya {row}', plain: '{sheet} sheet · row {row}' },
  'debt.register.sort_balance': { en: 'Highest outstanding balance', sw: 'Salio kubwa zaidi la mkopo', plain: 'Most money still owed' },
  'debt.register.other': { en: 'Other', sw: 'Nyingine', plain: 'Other' },
  'debt.register.rate': { en: 'Interest rate', sw: 'Kiwango cha riba', plain: 'Interest rate' },
  'debt.register.annual_interest': { en: 'Annual interest', sw: 'Riba ya mwaka', plain: 'Yearly interest' },
  'debt.register.maturity': { en: 'Maturity', sw: 'Tarehe ya ukomavu', plain: 'Due date' },
  'debt.register.not_published': { en: 'Not published', sw: 'Haijachapishwa', plain: 'Not published' },
  'debt.register.basis_not_stated': { en: 'Basis not stated', sw: 'Msingi wa hesabu haujatajwa', plain: 'How it was calculated is unavailable' },
  'debt.register.rate_coupon': { en: 'Weighted coupon average', sw: 'Wastani wa riba uliopimwa kwa thamani ya hati', plain: 'Average bond rate, weighted by bond size' },
  'debt.register.rate_yield': { en: '91-day Treasury bill yield', sw: 'Mavuno ya hati ya Hazina ya siku 91', plain: 'Return on 91-day Treasury bills' },
  'debt.register.rate_as_of': { en: 'Rate source date {date}.', sw: 'Tarehe ya chanzo cha kiwango ni {date}.', plain: 'Rate source date {date}.' },
  'debt.register.modelled': { en: 'Modelled', sw: 'Imekadiriwa', plain: 'Estimated' },
  'debt.register.paid': { en: 'Paid', sw: 'Imelipwa', plain: 'Paid' },
  'debt.register.paid_in': { en: 'Paid {year}', sw: 'Ililipwa {year}', plain: 'Paid in {year}' },
  'debt.stock.date': { en: 'Reporting date', sw: 'Tarehe ya taarifa', plain: 'Reporting date' },
} as const satisfies Record<string, Translation>;
