/**
 * Translation dictionary.
 *
 * - `en`: Neutral, slightly formal English (default, used everywhere today)
 * - `sw`: Kiswahili — official Kenyan language, broadest reach
 * - `plain`: Simplified English for readers who don't work in finance —
 *   shorter words, no jargon. A wheelchair accessibility pattern applied
 *   to language: lower the bar and more people get in.
 *
 * Keys are dotted strings grouped by feature/page. Missing strings fall
 * back to English automatically (see LangProvider.t).
 *
 * Coverage target: the high-traffic pages are translated fully —
 * Dashboard, Counties list, County detail, Sectors, Compare. Other
 * pages keep English until a reader requests translation.
 */

import { COUNTY_EXPLORER_MESSAGES } from './messages/countyExplorer';
import { budgetMessages } from './messages/budget';
import { DEBT_MESSAGES } from './messages/debt';
import { FOUNDATION_MESSAGES } from './messages/foundation';
import { SHELL_MESSAGES } from './messages/shell';

export type Lang = 'en' | 'sw' | 'plain';

export interface Translation {
  en: string;
  sw: string;
  plain: string;
}

export const MESSAGES = {
  ...budgetMessages,
  ...COUNTY_EXPLORER_MESSAGES,
  ...DEBT_MESSAGES,
  ...FOUNDATION_MESSAGES,
  ...SHELL_MESSAGES,
  // Source-scoped pending-bill aging. Publisher identities and source values stay verbatim.
  "pending_aging.title": { en: "How long bills have gone unpaid", sw: "Muda ambao bili hazijalipwa", plain: "How long bills have been unpaid" },
  "pending_aging.population": { en: "Whose bills", sw: "Kundi la bili", plain: "Whose unpaid bills" },
  "pending_aging.county_executive": { en: "County executives", sw: "Serikali za kaunti", plain: "County government offices" },
  "pending_aging.county_assembly": { en: "County assemblies", sw: "Mabunge ya kaunti", plain: "County assemblies" },
  "pending_aging.national": { en: "National government", sw: "Serikali ya kitaifa", plain: "National government" },
  "pending_aging.combined": { en: "Combined governments", sw: "Serikali zote pamoja", plain: "All governments together" },
  "pending_aging.loading": { en: "Loading unpaid bill ages…", sw: "Inapakia muda ambao bili hazijalipwa…", plain: "Loading records of how long bills have been unpaid…" },
  "pending_aging.load_error": { en: "Unpaid bill ages could not be loaded. Please try refreshing the page.", sw: "Muda ambao bili hazijalipwa haukuweza kupakiwa. Tafadhali pakia ukurasa upya.", plain: "We could not load these records. Please refresh the page." },
  "pending_aging.absent": { en: "Age of these bills not published", sw: "Muda ambao bili hizi hazijalipwa haujachapishwa", plain: "The source does not say how old these bills are" },
  "pending_aging.as_at": { en: "{population} · As at {date}", sw: "{population} · Kufikia {date}", plain: "{population} · On {date}" },
  "pending_aging.scope": { en: "These age bands cover county executive bills.", sw: "Makundi haya ya muda yanahusu bili za serikali za kaunti.", plain: "These age groups cover bills from county government offices." },
  "pending_aging.coverage": { en: "{reported} of {expected} counties reported an executive aging total.", sw: "Kaunti {reported} kati ya {expected} ziliripoti jumla ya bili za serikali za kaunti kulingana na muda.", plain: "{reported} of {expected} counties reported a total for these bill ages." },
  "pending_aging.missing": { en: "Missing: {counties}.", sw: "Zinakosekana: {counties}.", plain: "Missing: {counties}." },
  "pending_aging.withheld": { en: "A complete total is unavailable.", sw: "Jumla kamili haipatikani.", plain: "The full total is unavailable." },
  "pending_aging.caption": { en: "Reported executive bill ages (KES)", sw: "Muda ulioripotiwa wa bili za serikali za kaunti (KES)", plain: "Reported ages of county government bills (KES)" },
  "pending_aging.band_heading": { en: "Age of bills", sw: "Muda wa bili", plain: "Age of bills" },
  "pending_aging.amount_heading": { en: "Reported amount", sw: "Kiasi kilichoripotiwa", plain: "Reported amount" },
  "pending_aging.not_reported": { en: "Not reported", sw: "Haijaripotiwa", plain: "Not reported" },
  "pending_aging.chart": { en: "County executive bills by age", sw: "Bili za serikali za kaunti kwa muda", plain: "County government office bills by age" },
  "pending_aging.reported_total": { en: "Reported source total: {amount}.", sw: "Jumla iliyoripotiwa kwenye chanzo: {amount}.", plain: "The source reports a total of {amount}." },
  "pending_aging.comparison": { en: "{comparison_table} reports an executive amount of {comparison_amount}; {table} reports {amount}. These source figures remain unreconciled.", sw: "{comparison_table} inaripoti kiasi cha {comparison_amount} kwa serikali za kaunti; {table} inaripoti {amount}. Takwimu hizi za chanzo bado hazijalinganishwa.", plain: "{comparison_table} reports {comparison_amount}, while {table} reports {amount}. The source figures do not agree." },
  "pending_aging.qualifications": { en: "Source qualifications: {notes}.", sw: "Masharti ya chanzo: {notes}.", plain: "Source warnings: {notes}." },
  "pending_aging.qualified_counties": { en: "Counties with source qualifications or missing bands: {counties}.", sw: "Kaunti zenye masharti ya chanzo au makundi ya muda yanayokosekana: {counties}.", plain: "Counties with source warnings or missing age groups: {counties}." },
  "pending_aging.sums": { en: "The table keeps missing cells and printed totals as reported.", sw: "Jedwali linahifadhi visanduku vinavyokosekana na jumla kama zilivyoripotiwa.", plain: "The table shows missing figures and keeps the totals as printed by the source." },
  "pending_aging.source": { en: "{publisher}, {table}, PDF p.{page}", sw: "{publisher}, {table}, ukurasa wa PDF {page}", plain: "{publisher}, {table}, PDF page {page}" },
  "pending_aging.band_under": { en: "Under 1 year", sw: "Chini ya mwaka mmoja", plain: "Less than one year" },
  "pending_aging.band_one_two": { en: "1–2 years", sw: "Miaka 1–2", plain: "1–2 years" },
  "pending_aging.band_two_three": { en: "2–3 years", sw: "Miaka 2–3", plain: "2–3 years" },
  "pending_aging.band_over": { en: "Over 3 years", sw: "Zaidi ya miaka 3", plain: "More than 3 years" },
  "pending_aging.note_not_provided": { en: "publisher says aging not provided", sw: "mchapishaji anasema muda wa bili haukutolewa", plain: "the publisher says bill ages were not supplied" },
  "pending_aging.note_inconsistent": { en: "CoB marked inconsistent", sw: "CoB imetaja kutolingana", plain: "CoB marked the figures as inconsistent" },
  "pending_aging.note_missing": { en: "missing source cells", sw: "visanduku vya chanzo vinakosekana", plain: "some source cells are missing" },
  "pending_aging.note_bands_differ": { en: "bands differ from printed total", sw: "makundi ya muda yanatofautiana na jumla iliyochapishwa", plain: "the age groups do not add up to the printed total" },
  "pending_aging.note_stock_differs": { en: "payables executive total differs", sw: "jumla ya bili za serikali za kaunti inatofautiana", plain: "the unpaid-bill total differs" },
  "pending_aging.note_known_sum": { en: "known payables executive sum differs", sw: "jumla inayojulikana ya bili za serikali za kaunti inatofautiana", plain: "the known unpaid-bill amounts do not agree with this total" },
  "pending_aging.note_scope": { en: "reported executive population only", sw: "serikali za kaunti zilizoripotiwa pekee", plain: "only county government offices are included" },
  "pending_aging.scope_assembly": { en: "These age bands cover county assembly bills.", sw: "Makundi haya ya muda yanahusu bili za mabunge ya kaunti.", plain: "These age groups cover bills from county assemblies." },
  "pending_aging.coverage_assembly": { en: "{reported} of {expected} counties reported an assembly aging total.", sw: "Kaunti {reported} kati ya {expected} ziliripoti jumla ya bili za mabunge kulingana na muda.", plain: "{reported} of {expected} county assemblies reported a total for these bill ages." },
  "pending_aging.caption_assembly": { en: "Reported assembly bill ages (KES)", sw: "Muda ulioripotiwa wa bili za mabunge ya kaunti (KES)", plain: "Reported ages of county assembly bills (KES)" },
  "pending_aging.chart_assembly": { en: "County assembly bills by age", sw: "Bili za mabunge ya kaunti kwa muda", plain: "County assembly bills by age" },
  "pending_aging.comparison_assembly": { en: "{comparison_table} reports an assembly amount of {comparison_amount}; {table} reports {amount}. These source figures remain unreconciled.", sw: "{comparison_table} inaripoti kiasi cha {comparison_amount} kwa mabunge ya kaunti; {table} inaripoti {amount}. Takwimu hizi za chanzo bado hazijalinganishwa.", plain: "{comparison_table} reports {comparison_amount}, while {table} reports {amount}. The source figures do not agree." },
  "pending_aging.note_assembly_scope": { en: "reported assembly population only", sw: "mabunge ya kaunti yaliyoripotiwa pekee", plain: "only county assemblies are included" },
  "pending_aging.note_assembly_stock_differs": { en: "payables assembly total differs", sw: "jumla ya bili za mabunge ya kaunti inatofautiana", plain: "the assembly unpaid-bill total differs" },
  "pending_aging.note_assembly_known_sum": { en: "known payables assembly sum differs", sw: "jumla inayojulikana ya bili za mabunge ya kaunti inatofautiana", plain: "the known assembly unpaid-bill amounts do not agree with this total" },
  "pending_aging.band_coverage": { en: "{reported} of {expected} counties have all four source age bands.", sw: "Kaunti {reported} kati ya {expected} zina makundi yote manne ya muda kwenye chanzo.", plain: "{reported} of {expected} counties report all four age groups." },
  "pending_aging.missing_bands": { en: "Missing bands: {counties}.", sw: "Makundi ya muda yanakosekana: {counties}.", plain: "Some age groups are missing for: {counties}." },
  "pending_aging.note_other": { en: "additional source qualification", sw: "sharti la ziada la chanzo", plain: "another source warning" },
  "pending_aging.oldest_largest": { en: "KES {amount} has gone unpaid for over 3 years, the largest reported group.", sw: "KES {amount} hazijalipwa kwa zaidi ya miaka 3, kundi kubwa zaidi lililoripotiwa.", plain: "KES {amount} has been unpaid for over 3 years. This is the largest group reported." },
  "pending_aging.oldest": { en: "The source reports KES {amount} in bills unpaid for over 3 years.", sw: "Chanzo kinaripoti bili za KES {amount} ambazo hazijalipwa kwa zaidi ya miaka 3.", plain: "The source reports KES {amount} in bills unpaid for more than 3 years." },
  "pending_aging.source_notes": { en: "Coverage and source notes", sw: "Taarifa za ukamilifu na chanzo", plain: "Coverage and source notes" },
  "pending_aging.printed_total": { en: "Total printed in the source", sw: "Jumla iliyochapishwa kwenye chanzo", plain: "Total printed in the source" },
  "pending_aging.chart_discrepancy": { en: "The published age bands and printed total differ. The table shows the figures as reported.", sw: "Makundi yaliyochapishwa ya muda wa bili na jumla iliyochapishwa vinatofautiana. Jedwali linaonyesha takwimu kama zilivyoripotiwa.", plain: "The amounts by age do not add up to the printed total. The table shows the source figures." },
  "pending_aging.chart_unavailable": { en: "The table shows the age figures that were published.", sw: "Jedwali linaonyesha takwimu za muda wa bili zilizochapishwa.", plain: "The table shows the bill ages that were published." },
  // Explicit evidence display labels; selector labels and raw names stay unchanged.
  "evidence.label.debt_register": { en: "debt register operands", sw: "vipengele vya rejesta ya deni", plain: "debt register inputs" },
  "evidence.label.gdp_observations": { en: "GDP observations", sw: "takwimu za GDP", plain: "GDP observations" },
  "evidence.label.debt_to_gdp": { en: "debt-to-GDP observation", sw: "takwimu ya deni ikilinganishwa na GDP", plain: "debt compared with GDP" },
  "evidence.label.published_debt_ratio": { en: "published debt-to-GDP ratio", sw: "uwiano uliochapishwa wa deni ikilinganishwa na GDP", plain: "published debt compared with GDP" },
  "evidence.label.county_budget": { en: "county budget observations", sw: "takwimu za bajeti ya kaunti", plain: "county budget observations" },
  "evidence.label.latest_debt_timeline": { en: "latest debt timeline", sw: "mfululizo wa deni wa hivi karibuni", plain: "latest debt timeline" },
  "evidence.label.gross_county_product": { en: "gross county product", sw: "pato la kaunti", plain: "county economic output" },
  "evidence.label.poverty_observations": { en: "poverty observations", sw: "takwimu za umaskini", plain: "poverty observations" },
  "evidence.label.revenue_by_period": { en: "revenue observations by period", sw: "takwimu za mapato kwa kipindi", plain: "revenue observations by period" },
  "evidence.label.county_named": { en: "{name} budget observations", sw: "takwimu za bajeti ya {name}", plain: "{name} budget observations" },
  "evidence.label.county_budget_named": { en: "{name} budget", sw: "bajeti ya {name}", plain: "{name} budget" },
  "evidence.label.sector_allocation": { en: "{sector} allocation and expenditure", sw: "mgao na matumizi ya {sector}", plain: "{sector} allocation and spending" },
  "evidence.label.gdp": { en: "GDP", sw: "GDP", plain: "GDP" },
  "evidence.label.budget_gdp": { en: "Budget / GDP", sw: "bajeti / GDP", plain: "budget / GDP" },
  "evidence.label.inflation": { en: "Inflation", sw: "mfumuko wa bei", plain: "price increases" },
  "evidence.label.this_observation": { en: "this observation", sw: "takwimu hii", plain: "this observation" },
  "evidence.label.timeline_observations": { en: "debt timeline observations", sw: "takwimu za mfululizo wa deni", plain: "debt timeline observations" },
  "evidence.county.gcp_title": { en: "Gross county product", sw: "Pato la kaunti", plain: "County economic output" },
  "evidence.county.poverty_title": { en: "Poverty observations", sw: "Takwimu za umaskini", plain: "Poverty observations" },
  "evidence.county.headcount": { en: "Poverty headcount", sw: "Kiwango cha umaskini", plain: "People below the poverty line" },
  "evidence.county.extreme": { en: "Extreme poverty", sw: "Umaskini uliokithiri", plain: "Extreme poverty" },
  "evidence.county.gini": { en: "Gini coefficient", sw: "Mgawo wa Gini", plain: "Gini coefficient" },
  // Observation evidence UI. Source facts and diagnostic identifiers remain verbatim.
  "evidence.for": { en: "Evidence for {label}", sw: "Ushahidi wa {label}", plain: "Evidence for {label}" },
  "evidence.status.verified": { en: "Verified observation", sw: "Takwimu iliyothibitishwa", plain: "Checked observation" },
  "evidence.status.incomplete": { en: "Evidence incomplete", sw: "Ushahidi haujakamilika", plain: "Evidence is incomplete" },
  "evidence.status.qualified": { en: "Qualified citation", sw: "Rejeo lenye mipaka ya uthibitisho", plain: "Citation with verification limits" },
  "evidence.status.conflicting": { en: "Conflicting evidence", sw: "Ushahidi unaokinzana", plain: "Evidence conflicts" },
  "evidence.status.modelled": { en: "Modelled", sw: "Imekadiriwa kwa modeli", plain: "Based on a model" },
  "evidence.status.projected": { en: "Projected", sw: "Makadirio ya mbele", plain: "Projection" },
  "evidence.status.unavailable": { en: "Evidence unavailable", sw: "Ushahidi haupatikani", plain: "Evidence is not available" },
  "evidence.unavailable": { en: "Unavailable", sw: "Haipatikani", plain: "Not available" },
  "evidence.no_qualification": { en: "No measure qualification supplied.", sw: "Hakuna maelezo ya uthibitisho wa kipimo yaliyotolewa.", plain: "No evidence status was supplied for this measure." },
  "evidence.listing_limit": { en: "A source listing alone does not verify a figure.", sw: "Kuorodhesha chanzo pekee hakuthibitishi takwimu.", plain: "Listing a source alone does not check a figure." },
  "evidence.identity_unavailable": { en: "Observation identity unavailable", sw: "Utambulisho wa takwimu haupatikani", plain: "The observation identity is not available" },
  "evidence.reason_unavailable": { en: "Qualification reason unavailable", sw: "Sababu ya hali ya uthibitisho haipatikani", plain: "The reason for this evidence status is not available" },
  "evidence.publisher_unavailable": { en: "Publisher unavailable", sw: "Mchapishaji hapatikani", plain: "The publisher is not available" },
  "evidence.unknown_kind": { en: "unknown", sw: "haijulikani", plain: "unknown" },
  "evidence.source_kind": { en: "{kind} source", sw: "Chanzo cha aina {kind}", plain: "{kind} source" },
  "evidence.open_source": { en: "Open source document", sw: "Fungua hati chanzo", plain: "Open the source document" },
  "evidence.bytes": { en: "Source bytes", sw: "Baiti za chanzo", plain: "Source bytes" },
  "evidence.value": { en: "Value", sw: "Thamani", plain: "Value" },
  "evidence.checked": { en: "checked", sw: "zimekaguliwa", plain: "checked" },
  "evidence.not_checked": { en: "not checked", sw: "haijakaguliwa", plain: "not checked" },
  "evidence.matched": { en: "matched", sw: "imelingana", plain: "matched" },
  "evidence.locator": { en: "Locator", sw: "Mahali katika chanzo", plain: "Location in the source" },
  "evidence.digest": { en: "Retained version SHA256", sw: "SHA256 ya toleo lililohifadhiwa", plain: "Saved version SHA256" },
  "evidence.details": { en: "Observation evidence details", sw: "Maelezo ya ushahidi wa takwimu", plain: "Details for this observation" },
  "report.title": { en: "Report details", sw: "Maelezo ya ripoti", plain: "Report details" },
  "report.subtitle": { en: "The report, reporting period and original sources behind this post.", sw: "Ripoti, kipindi chake na vyanzo asili vya chapisho hili.", plain: "The report, reporting period and original sources behind this post." },
  "report.unavailable": { en: "This exact report view is unavailable", sw: "Maelezo haya mahususi ya ripoti hayapatikani", plain: "This exact report view is unavailable" },
  "report.no_substitution": { en: "The source or figures may have changed. We have not substituted another report, county or reporting period.", sw: "Chanzo au takwimu huenda zimebadilika. Hatujaweka ripoti, kaunti au kipindi kingine badala yake.", plain: "The source or figures may have changed. We have not substituted another report, county or reporting period." },
  "report.loading": { en: "Loading this report…", sw: "Inapakia ripoti hii…", plain: "Loading this report…" },
  "report.scope": { en: "Report scope", sw: "Wigo wa ripoti", plain: "Report scope" },
  "report.catalogued": { en: "Publisher catalogue entry", sw: "Ingizo kwenye orodha ya mchapishaji", plain: "Publisher catalogue entry" },
  "report.reporting_period": { en: "Reporting period", sw: "Kipindi cha ripoti", plain: "Reporting period" },
  "report.published": { en: "Published", sw: "Ilichapishwa", plain: "Published" },
  "report.catalogue_date": { en: "Catalogue entry dated", sw: "Ingizo la orodha la tarehe", plain: "Catalogue entry dated" },
  "report.publication_unknown": { en: "The publication date is not stated.", sw: "Tarehe ya kuchapishwa haijatajwa.", plain: "The publication date is not stated." },
  "report.full_record": { en: "Open the original source below for the complete report. A report listing does not establish findings or a financial total.", sw: "Fungua chanzo asili hapa chini kwa ripoti kamili. Kuorodheshwa kwa ripoti hakuthibitishi matokeo au jumla ya fedha.", plain: "Open the original source below for the complete report. A report listing does not establish findings or a financial total." },
  "report.figures": { en: "Figures in this post", sw: "Takwimu katika chapisho hili", plain: "Figures in this post" },
  "report.reported": { en: "Reported figure", sw: "Takwimu iliyoripotiwa", plain: "Reported figure" },
  "report.modelled": { en: "Modelled estimate", sw: "Makadirio ya kimfumo", plain: "Modelled estimate" },
  "report.projected": { en: "Projection", sw: "Utabiri", plain: "Projection" },
  "report.figure_details": { en: "Exact figure & reporting basis", sw: "Takwimu kamili na msingi wa taarifa", plain: "Exact figure & reporting basis" },
  "report.exact_value": { en: "Exact reported value", sw: "Thamani kamili iliyoripotiwa", plain: "Exact reported value" },
  "report.basis": { en: "Reporting basis", sw: "Msingi wa taarifa", plain: "Reporting basis" },
  "report.pending_limit": { en: "This is the reported Grand Total. Completeness is not established by this figure.", sw: "Hii ndiyo Jumla Kuu iliyoripotiwa. Takwimu hii haithibitishi ukamilifu wa taarifa.", plain: "This is the reported Grand Total. Completeness is not established by this figure." },
  "report.sources": { en: "Original sources", sw: "Vyanzo asili", plain: "Original sources" },
  "report.source_help": { en: "Compare the figures and reporting scope with the original publisher record. Links below open the publisher website.", sw: "Linganisha takwimu na wigo wa taarifa na kumbukumbu asili ya mchapishaji. Viungo vifuatavyo vinafungua tovuti ya mchapishaji.", plain: "Compare the figures and reporting scope with the original publisher record. Links below open the publisher website." },
  "report.open_entry": { en: "Open original report entry", sw: "Fungua ingizo asili la ripoti", plain: "Open original report entry" },
  "report.open_source": { en: "Read original source", sw: "Soma chanzo asili", plain: "Read original source" },
  "evidence.page.title": { en: "Observation evidence", sw: "Ushahidi wa takwimu", plain: "Evidence for this observation" },
  "evidence.page.subtitle": { en: "Qualification for this exact stored observation and its individual measures.", sw: "Hali ya uthibitisho wa takwimu hii iliyohifadhiwa na vipimo vyake binafsi.", plain: "Evidence status for this exact saved observation and each of its measures." },
  "evidence.page.all_sources": { en: "All data sources", sw: "Vyanzo vyote vya takwimu", plain: "All data sources" },
  "evidence.page.invalid": { en: "This observation reference is invalid.", sw: "Rejeo hili la takwimu si halali.", plain: "This observation reference is invalid." },
  "evidence.page.error": { en: "Could not load observation evidence. No verification result is available.", sw: "Imeshindikana kupakia ushahidi wa takwimu. Hakuna matokeo ya uthibitisho yanayopatikana.", plain: "We could not load the evidence. No check result is available." },
  "evidence.page.retry": { en: "Try again", sw: "Jaribu tena", plain: "Try again" },
  "evidence.page.loading": { en: "Loading observation evidence…", sw: "Inapakia ushahidi wa takwimu…", plain: "Loading evidence for this observation…" },
  "evidence.page.stored_value": { en: "Stored value", sw: "Thamani iliyohifadhiwa", plain: "Saved value" },
  "evidence.page.not_published": { en: "Not published", sw: "Haijachapishwa", plain: "Not published" },
  "evidence.page.this_observation": { en: "this observation", sw: "takwimu hii", plain: "this observation" },
  "evidence.page.refresh": { en: "Refresh evidence", sw: "Onyesha ushahidi upya", plain: "Check evidence again" },
  // Follow the Money reporting-period control and national summary
  'transparency.period.label': { en: 'Fiscal year & reporting period', sw: 'Mwaka wa fedha na kipindi cha ripoti', plain: 'Year and reporting period' },
  'transparency.period.current': { en: 'In progress', sw: 'Unaendelea', plain: 'Still running' },
  'transparency.period.help': { en: 'Choose the reporting period for all figures below.', sw: 'Chagua kipindi cha ripoti kwa takwimu zote hapa chini.', plain: 'Choose which period the figures below should show.' },
  'transparency.overview.title': { en: 'At a glance', sw: 'Kwa muhtasari', plain: 'At a glance' },
  'transparency.overview.allocated': { en: 'Total allocated', sw: 'Jumla iliyotengwa', plain: 'Money set aside' },
  'transparency.overview.counties': { en: '47 counties', sw: 'Kaunti 47', plain: '47 counties' },
  'transparency.overview.spent': { en: 'Spent so far', sw: 'Iliyotumika hadi sasa', plain: 'Money spent so far' },
  'transparency.overview.gap': { en: 'Gap to spend', sw: 'Kiasi kilichobaki kutumia', plain: 'Money left to spend' },
  'transparency.overview.pending': { en: 'Pending', sw: 'Inasubiriwa', plain: 'Not available yet' },
  'transparency.overview.execution_pending': { en: 'Execution figures publish as the CoB releases quarterly CBIRRs', sw: 'Takwimu za matumizi huchapishwa Mdhibiti wa Bajeti anapotoa ripoti za kila robo mwaka', plain: 'Spending figures appear when the Controller of Budget publishes its reports' },
  'transparency.overview.unspent': { en: '{percent}% of allocation unspent at report time', sw: '{percent}% ya fedha zilizotengwa hazikuwa zimetumika wakati wa ripoti', plain: '{percent}% of the money had not been spent when the report was written' },
  'transparency.overview.execution_unavailable': { en: 'Execution data unavailable for this period', sw: 'Takwimu za matumizi hazipatikani kwa kipindi hiki', plain: 'Spending figures are not available for this period' },
  'transparency.overview.efficiency': { en: 'National efficiency', sw: 'Utekelezaji wa bajeti kitaifa', plain: 'Share of the national budget spent' },
  'transparency.overview.efficiency_pending': { en: 'Calculated once allocation and spending figures are available', sw: 'Huhesabiwa takwimu za mgao na matumizi zinapopatikana', plain: 'We need the budget and spending figures to work this out' },
  'transparency.overview.good': { en: 'Good — higher budget execution', sw: 'Vizuri — utekelezaji wa bajeti ni wa juu', plain: 'Good — more of the budget was spent' },
  'transparency.overview.fair': { en: 'Fair — needs improvement', sw: 'Wastani — inahitaji kuboreshwa', plain: 'Fair — could improve' },
  'transparency.overview.low': { en: 'Low — limited budget execution', sw: 'Chini — utekelezaji mdogo wa bajeti', plain: 'Low — less of the budget was spent' },
  'transparency.overview.questioned': { en: 'Recorded audit finding amounts', sw: 'Kiasi kilichorekodiwa katika matokeo ya ukaguzi', plain: 'Amounts recorded in audit findings' },
  'transparency.overview.national_questioned': {
    en: 'National audit finding amounts',
    sw: 'Kiasi cha matokeo ya ukaguzi kitaifa',
    plain: 'Amounts recorded in county audits',
  },
  'transparency.overview.not_audited': { en: 'Not yet audited', sw: 'Bado haijakaguliwa', plain: 'Audit figures not available yet' },
  'transparency.overview.not_published': { en: 'Amount unavailable', sw: 'Kiasi hakipatikani', plain: 'Audit amounts unavailable' },
  'transparency.overview.audit_pending': { en: 'Audit findings appear when sourced reports become available', sw: 'Matokeo ya ukaguzi huonekana ripoti zenye vyanzo zinapopatikana', plain: 'Audit findings appear when we have a report to support them' },
  'transparency.overview.audit_unavailable': { en: 'No finite cited finding amounts are available for this period. This does not establish whether a report has been published.', sw: 'Hakuna kiasi halali katika matokeo yenye marejeo kinachopatikana kwa kipindi hiki. Hii haithibitishi kama ripoti imechapishwa.', plain: 'No valid audit amounts are available for this period. This does not tell us whether the report was published.' },
  'transparency.overview.audit_positive': { en: 'Amounts recorded in cited findings may include balances discussed — not proven loss or theft.', sw: 'Kiasi kilichorekodiwa kinaweza kujumuisha salio lililojadiliwa — si hasara au wizi uliothibitishwa.', plain: 'These amounts may be balances the auditor discussed. They do not prove money was lost or stolen.' },
  'transparency.overview.audit_zero': { en: 'The finite recorded finding amounts sum to zero for this period', sw: 'Jumla ya kiasi halali kilichorekodiwa katika matokeo ni sifuri kwa kipindi hiki', plain: 'The recorded finding amounts add up to zero for this period' },
  // ══════════════════════════════════════════════════
  // Language switcher + global
  // ══════════════════════════════════════════════════
  'lang.english': { en: 'English', sw: 'Kiingereza', plain: 'English' },
  'lang.swahili': { en: 'Kiswahili', sw: 'Kiswahili', plain: 'Swahili' },
  'lang.plain': { en: 'Plain English', sw: 'Kiingereza Rahisi', plain: 'Simple Words' },
  'lang.label': { en: 'Language', sw: 'Lugha', plain: 'Language' },

  // Nav items
  'nav.dashboard': { en: 'Dashboard', sw: 'Dashibodi', plain: 'Home' },
  'nav.debt': { en: 'National Debt', sw: 'Deni la Taifa', plain: 'Money Kenya Owes' },
  'nav.budget': { en: 'Budget & Spending', sw: 'Bajeti na Matumizi', plain: 'The Budget' },
  'nav.counties': { en: 'County Explorer', sw: 'Kaunti', plain: 'Counties' },
  'nav.transparency': { en: 'Follow the Money', sw: 'Fuatilia Pesa', plain: 'Where Money Goes' },
  'nav.learn': { en: 'Learn', sw: 'Jifunze', plain: 'Learn' },
  'nav.sign_in': { en: 'Sign In', sw: 'Ingia', plain: 'Sign In' },
  'nav.sign_out': { en: 'Sign Out', sw: 'Toka', plain: 'Sign Out' },
  'nav.my_account': { en: 'My Account', sw: 'Akaunti Yangu', plain: 'My Profile' },
  'nav.account_settings': { en: 'Account & Settings', sw: 'Akaunti na Mipangilio', plain: 'Account Settings' },
  'nav.watchlist': { en: 'My Watchlist', sw: 'Orodha Yangu', plain: 'My Watchlist' },
  'nav.alerts': { en: 'Alerts', sw: 'Arifa', plain: 'Alerts' },
  'nav.user_menu': { en: 'User menu', sw: 'Menyu ya mtumiaji', plain: 'User menu' },
  'nav.mobile_menu': { en: 'Mobile navigation', sw: 'Urambazaji wa simu', plain: 'Mobile menu' },
  'nav.open_menu': { en: 'Open navigation menu', sw: 'Fungua menyu', plain: 'Open menu' },
  'nav.close_menu': { en: 'Close navigation menu', sw: 'Funga menyu', plain: 'Close menu' },
  'nav.kenya_public_money': { en: 'Kenya Public Money', sw: 'Pesa za Umma Kenya', plain: 'Kenya’s Money' },
  'nav.republic_kenya': { en: 'Republic of Kenya', sw: 'Jamhuri ya Kenya', plain: 'Republic of Kenya' },
  'nav.citizen': { en: 'Citizen', sw: 'Raia', plain: 'Citizen' },
  'nav.register': { en: 'Sign In / Register', sw: 'Ingia / Jisajili', plain: 'Sign In / Create Account' },

  // Common small labels (reused across pages)
  'common.loading': { en: 'Loading…', sw: 'Inapakia…', plain: 'Loading…' },
  'common.error': { en: 'Something went wrong', sw: 'Hitilafu imetokea', plain: 'Something went wrong' },
  'common.refresh': { en: 'Please refresh', sw: 'Tafadhali onyesha upya', plain: 'Please reload' },
  'common.learn_more': { en: 'Learn more', sw: 'Jifunze zaidi', plain: 'Tell me more' },
  'common.home': { en: 'Home', sw: 'Nyumbani', plain: 'Home' },
  'common.back': { en: 'Back', sw: 'Rudi', plain: 'Back' },
  'common.all_counties': { en: 'All counties', sw: 'Kaunti zote', plain: 'All counties' },
  'common.county': { en: 'County', sw: 'Kaunti', plain: 'County' },
  'common.counties': { en: 'counties', sw: 'kaunti', plain: 'counties' },
  'common.total': { en: 'Total', sw: 'Jumla', plain: 'Total' },
  'common.allocated': { en: 'Allocated', sw: 'Iliyotengwa', plain: 'Planned' },
  'common.spent': { en: 'Spent', sw: 'Iliyotumika', plain: 'Spent' },
  'common.utilization': { en: 'Utilization', sw: 'Matumizi', plain: 'How much was spent' },
  'common.budget': { en: 'Budget', sw: 'Bajeti', plain: 'Budget' },
  'common.debt': { en: 'Debt', sw: 'Deni', plain: 'Debt' },
  'common.revenue': { en: 'Revenue', sw: 'Mapato', plain: 'Revenue' },
  'common.population': { en: 'Population', sw: 'Idadi ya Watu', plain: 'People' },
  'common.case': { en: 'case', sw: 'kesi', plain: 'case' },
  'common.cases': { en: 'cases', sw: 'kesi', plain: 'cases' },
  'common.metric': { en: 'Metric', sw: 'Kigezo', plain: 'What we measure' },
  'common.of': { en: 'of', sw: 'ya', plain: 'of' },

  // ══════════════════════════════════════════════════
  // Home / Dashboard
  // ══════════════════════════════════════════════════
  'home.hero.eyebrow': { en: 'Kenya Public Money', sw: 'Pesa za Umma Kenya', plain: 'Kenya’s Money' },
  'home.hero.title': {
    en: 'Kenya Public Money Tracker',
    sw: 'Kifuatilia Pesa za Umma Kenya',
    plain: 'See where Kenya’s money goes',
  },
  'home.hero.subtitle': {
    en: 'See where your taxes go using official records',
    sw: 'Angalia pesa zako za kodi zinakoenda kwa kutumia rekodi rasmi',
    plain: 'See where your tax money goes, based on official records',
  },

  // Hero summary strip
  'home.hero.total_debt_as_of': { en: 'Total Debt as of', sw: 'Jumla ya Deni kufikia', plain: 'Total money owed as of' },
  'home.hero.total_debt': { en: 'Total public debt', sw: 'Jumla ya deni la umma', plain: 'Total money the government owes' },
  'home.hero.risk_level': { en: 'Risk Level', sw: 'Kiwango cha Hatari', plain: 'How risky' },
  'home.hero.risk_high': { en: 'High Risk', sw: 'Hatari Kubwa', plain: 'High Risk' },
  'home.hero.risk_moderate': { en: 'Moderate Risk', sw: 'Hatari ya Wastani', plain: 'Medium Risk' },
  'home.hero.risk_low': { en: 'Low Risk', sw: 'Hatari Ndogo', plain: 'Low Risk' },
  'home.hero.risk_suffix': { en: 'Risk', sw: 'Hatari', plain: 'Risk' },
  'home.hero.risk_unassessed': { en: 'Risk not assessed', sw: 'Hatari haijatathminiwa', plain: 'Risk not rated yet' },
  'home.hero.risk_unassessed_value': { en: 'Not assessed', sw: 'Haijatathminiwa', plain: 'Not rated yet' },
  'home.hero.risk_unassessed_reason': {
    en: 'No published debt sustainability rating was received, so none is shown.',
    sw: 'Hakuna ukadiriaji rasmi wa uendelevu wa deni uliopokelewa, hivyo hakuna unaoonyeshwa.',
    plain: 'We did not get the official rating, so we don\u2019t show one.',
  },

  // KenyanGovCard
  'home.govcard.title': { en: 'Kenyan Government', sw: 'Serikali ya Kenya', plain: 'Kenya Government' },
  'home.govcard.fiscal_snapshot': { en: 'Fiscal Snapshot', sw: 'Muhtasari wa Fedha', plain: 'Money Summary' },
  'home.govcard.fiscal_health': { en: 'Fiscal Health', sw: 'Afya ya Fedha', plain: 'Money Health' },
  'home.govcard.under_strain': { en: 'Under Strain', sw: 'Chini ya Shinikizo', plain: 'Stressed' },
  'home.govcard.watch_list': { en: 'Watch List', sw: 'Orodha ya Kutazama', plain: 'Watch Closely' },
  'home.govcard.stable': { en: 'Stable', sw: 'Thabiti', plain: 'Stable' },
  'home.govcard.budget': { en: 'Budget', sw: 'Bajeti', plain: 'Budget' },
  'home.govcard.revenue': { en: 'Revenue', sw: 'Mapato', plain: 'Money In' },
  'home.govcard.revenue_sub': { en: 'Tax + non-tax', sw: 'Kodi + zisizo-kodi', plain: 'From taxes and other sources' },
  'home.govcard.borrowed': { en: 'Borrowed', sw: 'Iliyokopwa', plain: 'Borrowed' },
  'home.govcard.borrowed_sub_pct': { en: '% of budget', sw: '% ya bajeti', plain: '% of budget' },
  'home.govcard.debt_service': { en: 'Debt Service', sw: 'Huduma ya Deni', plain: 'Debt Payments' },
  'home.govcard.debt_service_sub': { en: 'Interest + principal', sw: 'Riba + mkopo mkuu', plain: 'Interest + loan payments' },
  'home.govcard.debt_ceiling': { en: 'Debt-to-GDP', sw: 'Deni kwa Pato la Taifa', plain: 'Debt vs Economy' },
  'home.govcard.ceiling_usage': { en: 'Usage', sw: 'Matumizi', plain: 'Used' },
  'home.govcard.ceiling_over': { en: 'Over the ceiling', sw: 'Juu ya kikomo', plain: 'Over the limit' },
  'home.govcard.view_full': { en: 'View full debt analysis', sw: 'Tazama uchambuzi kamili wa deni', plain: 'See full debt page' },
  'home.govcard.explore_debt': { en: 'Explore National Debt', sw: 'Chunguza Deni la Taifa', plain: 'See the debt page' },
  'home.govcard.where_money_goes': { en: 'Where the Money Goes', sw: 'Pesa Zinakoenda', plain: 'Where the Money Goes' },
  'home.govcard.seg_recurrent': { en: 'Recurrent', sw: 'Ya Kawaida', plain: 'Day-to-day' },
  'home.govcard.seg_debt_service': { en: 'Debt Service', sw: 'Huduma ya Deni', plain: 'Debt Payments' },
  'home.govcard.seg_development': { en: 'Development', sw: 'Maendeleo', plain: 'Projects' },
  'home.govcard.seg_counties': { en: 'Counties', sw: 'Kaunti', plain: 'Counties' },
  'home.govcard.seg_other': { en: 'Other', sw: 'Nyingine', plain: 'Other' },
  'home.govcard.seg_interest': { en: 'Interest on Debt', sw: 'Riba ya Deni', plain: 'Interest on loans' },
  'home.govcard.seg_contingency': { en: 'Contingency', sw: 'Dharura', plain: 'Emergency fund' },
  'home.govcard.framework_total': {
    en: 'Of KES {total} spending · Treasury fiscal framework',
    sw: 'Kati ya matumizi ya KES {total} · mfumo wa fedha wa Hazina',
    plain: 'Out of KES {total} of spending · Treasury budget summary',
  },
  'home.govcard.ceiling_breached': { en: 'Above the 55%-of-GDP anchor on a nominal basis', sw: 'Juu ya nanga ya 55% ya Pato la Taifa kwa msingi wa kawaida', plain: 'Above the 55% safe limit, measured the simple way' },
  // The anchor is set in PRESENT-VALUE terms; the ratio charted against it is
  // nominal. Present value is lower than nominal for a portfolio with
  // concessional external debt, so a nominal reading overstates the breach.
  // /debt already carried this caveat; the homepage did not (audit F3).
  'home.govcard.anchor_caption': {
    en: 'PFM Act 2023 anchor: 55% of GDP measured in PRESENT-VALUE terms. The ratio shown is nominal, so it is not a like-for-like comparison. Former KES 10T ceiling repealed.',
    sw: 'Nanga ya Sheria ya PFM 2023: 55% ya Pato la Taifa kwa THAMANI YA SASA. Uwiano ulioonyeshwa ni wa kawaida (nominal), hivyo si ulinganisho wa moja kwa moja. Kikomo cha awali cha KES trilioni 10 kilifutwa.',
    plain: 'The safe limit is 55% of the economy, but it is measured a different way from the number shown here, so the two do not compare exactly. The old KES 10 trillion limit was scrapped.',
  },
  'home.govcard.stat_budget': { en: 'Budget', sw: 'Bajeti', plain: 'Budget' },
  'home.govcard.stat_revenue': { en: 'Revenue', sw: 'Mapato', plain: 'Money In' },
  'home.govcard.stat_borrowed': { en: 'Borrowed', sw: 'Iliyokopwa', plain: 'Borrowed' },
  'home.govcard.stat_debt_service': { en: 'Debt Service', sw: 'Huduma ya Deni', plain: 'Debt Payments' },
  'home.govcard.tax_nontax': { en: 'Tax + non-tax', sw: 'Kodi + zisizo-kodi', plain: 'Taxes + other' },
  // The share is borrowing over Treasury's spending total (issue #237), not
  // over the gross budget headline beside it, so "of budget" would misname it.
  'home.govcard.pct_of_budget': { en: '{pct}% of spending', sw: '{pct}% ya matumizi', plain: '{pct}% of spending' },
  'home.govcard.cents_per_kes': { en: '{cents}¢/KES', sw: '{cents}¢/KES', plain: '{cents}¢ per KES' },
  'home.govcard.usage': { en: 'Usage', sw: 'Matumizi', plain: 'Used' },

  // Summary strip / NationalDebtCard
  'home.debt.title': { en: 'Kenya’s National Debt', sw: 'Deni la Taifa la Kenya', plain: 'What Kenya Owes' },
  'home.debt.subtitle': { en: 'Over time', sw: 'Kadri wakati unavyopita', plain: 'Over the years' },
  'home.debt.external': { en: 'External', sw: 'Nje', plain: 'Borrowed from abroad' },
  'home.debt.domestic': { en: 'Domestic', sw: 'Ndani', plain: 'Borrowed at home' },
  'home.debt.to_gdp': { en: 'Debt-to-GDP', sw: 'Deni kulingana na GDP', plain: 'Debt vs. economy' },
  'home.debt.per_citizen': { en: 'Per citizen', sw: 'Kwa kila raia', plain: 'Per person' },
  'home.debt.loading': { en: 'Loading debt timeline…', sw: 'Inapakia ratiba ya deni…', plain: 'Loading debt numbers…' },
  'home.debt.explore_full': { en: 'Explore full debt page', sw: 'Chunguza ukurasa kamili wa deni', plain: 'See the full debt page' },
  'home.debt.source_note': {
    en: '{range} · Source: Central Bank of Kenya & National Treasury',
    sw: '{range} · Chanzo: Benki Kuu ya Kenya & Hazina ya Taifa',
    plain: '{range} · From Central Bank and National Treasury',
  },
  'home.debt.total_public': { en: 'Total Public Debt', sw: 'Deni Jumla la Umma', plain: 'Total Kenya Owes' },
  'home.debt.external_label': { en: 'External Debt', sw: 'Deni la Nje', plain: 'Money owed abroad' },
  'home.debt.domestic_label': { en: 'Domestic Debt', sw: 'Deni la Ndani', plain: 'Money owed at home' },
  // The multiple is computed on the CBK debt timeline, while the headline
  // value beside it is the instrument-register sum. They are different series
  // and their ratio is not the headline's growth, so the label names the
  // series rather than implying the number above it grew by this much.
  'home.debt.growth_sub': {
    en: 'CBK debt was {x}× the {start} level in {end}.',
    sw: 'Deni lililoripotiwa na Benki Kuu mwezi wa {end} lilikuwa mara {x} ya kiwango cha {start}.',
    plain: 'Central Bank debt in {end} was {x}× the amount in {start}.',
  },
  // Shown instead of a year-on-year comparison when the displayed ratio is the
  // IMF general-government figure: the timeline's own ratio is central
  // government over World Bank GDP, so the two are not points on one series.
  'home.debt.gdp_basis_imf': {
    en: 'IMF general government basis',
    sw: 'Msingi wa serikali kwa ujumla (IMF)',
    plain: 'Measured the IMF way (all of government)',
  },
  'home.debt.from_year_sub': { en: 'From {pct}% in {year}', sw: 'Kutoka {pct}% mwaka {year}', plain: 'From {pct}% in {year}' },
  'home.debt.pct_of_total': { en: '{pct}% of total', sw: '{pct}% ya jumla', plain: '{pct}% of total' },
  'evidence.label.debt_card_figures': { en: 'debt figures and timeline', sw: 'takwimu na mfululizo wa deni', plain: 'debt figures and history' },
  'home.debt.card_evidence_scope': { en: 'These notes explain where the figures come from. Source checks below apply to individual records.', sw: 'Maelezo haya yanaonyesha asili ya takwimu. Ukaguzi wa vyanzo hapa chini unahusu rekodi moja moja.', plain: 'Here is where the figures come from. The checks below are for each record.' },
  'home.debt.card_register_basis': { en: 'Total of the loan register entries shown in AuditGava', sw: 'Jumla ya rekodi za mikopo zinazoonyeshwa kwenye AuditGava', plain: 'Total for the loans listed in AuditGava' },
  'home.debt.card_stock_basis': { en: 'Central Bank debt balance for {period}', sw: 'Salio la deni la Benki Kuu la {period}', plain: 'Central Bank debt balance for {period}' },
  'home.debt.card_stock_unknown': { en: 'Timeline figure. The exact source edition could not be confirmed.', sw: 'Takwimu ya mfululizo. Toleo halisi la chanzo halijathibitishwa.', plain: 'This figure is from the timeline. We could not confirm its source edition.' },
  'home.debt.card_ratio_basis': { en: 'Central Bank debt balance compared with World Bank GDP', sw: 'Salio la deni la Benki Kuu likilinganishwa na Pato la Taifa la Benki ya Dunia', plain: 'Central Bank debt compared with the size of the economy (World Bank)' },
  'home.debt.card_pct_of_split': { en: '{pct}% of the debt split shown here', sw: '{pct}% ya mgawanyo wa deni unaoonyeshwa hapa', plain: '{pct}% of the two amounts shown here' },
  'home.debt.card_split_summary': { en: 'The debt API’s reported split. The exact source edition and date are not attached.', sw: 'Mgawanyo kutoka kwenye API ya deni. Toleo na tarehe kamili ya chanzo hazijaambatishwa.', plain: 'Our data service reports these two amounts without an exact source edition or date.' },
  'home.debt.card_split_register': { en: 'The amounts add up the domestic and external creditor groups in the loan register.', sw: 'Kiasi kinajumlisha makundi ya wadai wa ndani na nje katika rejista ya mikopo.', plain: 'We add up the domestic and external lenders in the register.' },
  'home.debt.card_split_timeline': { en: 'Domestic and external amounts in the {year} timeline row.', sw: 'Kiasi cha deni la ndani na la nje katika rekodi ya mwaka {year}.', plain: 'Domestic and external debt amounts from the {year} timeline.' },
  'home.debt.card_cbk_stock': { en: 'Open the Central Bank debt source', sw: 'Fungua chanzo cha deni cha Benki Kuu', plain: 'Open the Central Bank debt source' },
  'home.debt.card_register_link': { en: 'Open the loan register', sw: 'Fungua rejista ya mikopo', plain: 'Open the loan register' },
  'home.debt.card_register_evidence': { en: 'Sources for individual loans', sw: 'Vyanzo vya mikopo binafsi', plain: 'Sources for individual loans' },
  'home.debt.no_timeline': { en: 'No timeline data available', sw: 'Hakuna data ya ratiba', plain: 'No history available' },
  'home.debt.legend_domestic': { en: 'Domestic Debt', sw: 'Deni la Ndani', plain: 'At home' },
  'home.debt.legend_external': { en: 'External Debt', sw: 'Deni la Nje', plain: 'Abroad' },
  'home.debt.legend_gdp': { en: 'Debt-to-GDP %', sw: 'Deni-kwa-GDP %', plain: 'Debt vs. economy %' },
  'home.debt.tooltip_total': { en: 'Total Debt', sw: 'Deni Jumla', plain: 'Total Debt' },
  'home.debt.tooltip_gdp': { en: 'Debt-to-GDP', sw: 'Deni-kwa-GDP', plain: 'Debt vs. economy' },
  'home.debt.insight_service': {
    en: 'of every shilling of revenue goes to debt service',
    sw: 'ya kila shilingi ya mapato huenda kwa huduma ya deni',
    plain: 'of every shilling we earn goes to paying debt',
  },
  'home.debt.insight_split': {
    en: 'Domestic vs External debt split',
    sw: 'Mgawanyiko wa deni la ndani na nje',
    plain: 'Split between home and abroad',
  },
  // Followed by the DSA's own source label, e.g. "IMF–World Bank DSA, Oct 2024".
  'home.debt.insight_risk_desc': {
    en: 'Overall risk of debt distress',
    sw: 'Hatari ya jumla ya tatizo la deni',
    plain: 'Overall chance of a debt crisis',
  },
  'home.debt.insight_risk_label': { en: 'Risk: {level}', sw: 'Hatari: {level}', plain: 'Risk: {level}' },
  'home.debt.insight_risk_unassessed': { en: 'Risk: not assessed', sw: 'Hatari: haijatathminiwa', plain: 'Risk: we can\u2019t say yet' },
  'home.debt.insight_risk_unassessed_desc': { en: 'No published debt sustainability rating was received, so none is shown. This is not a finding that the debt position is safe.', sw: 'Hakuna ukadiriaji rasmi wa uendelevu wa deni uliopokelewa, hivyo hakuna unaoonyeshwa. Hii si dalili kwamba hali ya deni ni salama.', plain: 'We did not get the official rating, so we don\u2019t show one. That does not mean it is fine.' },
  'home.debt.cents_of_revenue': { en: 'KES {n} cents', sw: 'Senti {n} za KES', plain: 'KES {n} cents' },
  'home.debt.chart_nominal': { en: 'Debt in shillings', sw: 'Deni kwa shilingi', plain: 'Debt in shillings' },
  'home.debt.chart_gdp': { en: 'Debt as a share of GDP', sw: 'Deni kama sehemu ya Pato la Taifa', plain: 'Debt as a share of the economy' },
  'home.debt.chart_nominal_short': { en: 'Total debt', sw: 'Jumla ya deni', plain: 'Total debt' },
  'home.debt.chart_no_nominal': { en: 'No published debt amounts are available for these years.', sw: 'Hakuna kiasi cha deni kilichochapishwa kwa miaka hii.', plain: 'No debt amounts are available for these years.' },
  'home.debt.chart_no_ratio': { en: 'The stock and annual GDP records could not be verified together for any year shown.', sw: 'Rekodi za salio la deni na Pato la Taifa la mwaka hazikuthibitishwa pamoja kwa mwaka wowote ulioonyeshwa.', plain: 'We could not verify a debt amount and GDP together for any year shown.' },
  'home.debt.chart_single': { en: '{year} · {value}', sw: '{year} · {value}', plain: '{year} · {value}' },
  'home.debt.chart_range': { en: '{first_value} in {first_year} · {last_value} in {last_year}', sw: '{first_value} mwaka {first_year} · {last_value} mwaka {last_year}', plain: '{first_value} in {first_year} · {last_value} in {last_year}' },
  'home.debt.chart_year': { en: 'Choose a year', sw: 'Chagua mwaka', plain: 'Choose a year' },
  'home.debt.chart_year_column': { en: 'Year', sw: 'Mwaka', plain: 'Year' },
  'home.debt.chart_unavailable': { en: 'Unavailable', sw: 'Haipatikani', plain: 'Unavailable' },
  'home.debt.chart_ratio_basis': { en: 'Central Bank debt stock as of {month} · World Bank GDP for {year}', sw: 'Salio la deni la Benki Kuu kufikia {month} · Pato la Taifa la Benki ya Dunia kwa {year}', plain: 'Central Bank debt at {month} · World Bank GDP for {year}' },
  'home.debt.chart_stock_basis': { en: 'Debt stock as of {month}', sw: 'Salio la deni kufikia {month}', plain: 'Amount owed as of {month}' },
  'home.debt.chart_table': { en: 'Debt figures by year', sw: 'Takwimu za deni kwa mwaka', plain: 'Debt figures by year' },
  'home.debt.chart_modelled_years': { en: 'The source identifies modelled totals for {years}. See the observations’ evidence for details.', sw: 'Chanzo kinataja makadirio ya jumla kwa {years}. Angalia ushahidi wa takwimu kwa maelezo.', plain: 'Some debt totals were estimated in {years}. See the source details.' },

  // Audit opinion terms: retain English terms for Swahili until competent review (#307).
  // Definitions: https://www.oagkenya.go.ke/faqs/what-do-the-various-audit-opinions-mean/
  // Audit Reports Section
  'home.audits.title': { en: 'Latest Audit Reports', sw: 'Ripoti za Hivi Karibuni za Ukaguzi', plain: 'Latest Audit Reports' },
  'home.audits.subtitle': {
    en: 'Official findings from the Office of the Auditor-General',
    sw: 'Matokeo rasmi kutoka Ofisi ya Mkaguzi Mkuu',
    plain: 'What the Auditor-General found',
  },
  'home.audits.see_all': { en: 'See all reports', sw: 'Tazama ripoti zote', plain: 'See all reports' },
  'home.audits.clean': { en: 'Clean', sw: 'Safi', plain: 'Clean' },
  'home.audits.qualified': { en: 'Qualified', sw: 'Qualified opinion', plain: 'Opinion with specific exceptions' },
  'home.audits.adverse': { en: 'Adverse', sw: 'Adverse opinion', plain: 'Accounts materially misstated' },
  'home.audits.disclaimer': { en: 'Disclaimer', sw: 'Kanusho', plain: 'Insufficient evidence for an opinion' },
  'home.audits.no_reports': { en: 'No audit reports yet', sw: 'Hakuna ripoti za ukaguzi bado', plain: 'No audits yet' },
  'home.audits.loading': { en: 'Loading audits…', sw: 'Inapakia ukaguzi…', plain: 'Loading audits…' },
  'home.audits.report_title': { en: 'Auditor General’s Report', sw: 'Ripoti ya Mkaguzi Mkuu', plain: 'Auditor-General’s Report' },
  'home.audits.national_govt_fy': { en: 'National Government — {fy}', sw: 'Serikali Kuu — {fy}', plain: 'National Govt — {fy}' },
  'home.audits.unavailable': { en: 'Audit data unavailable', sw: 'Data ya ukaguzi haipatikani', plain: 'Audit data unavailable' },
  'home.audits.findings_label': { en: 'findings', sw: 'matokeo', plain: 'findings' },
  'home.audits.opinion_label': { en: 'Audit Opinion:', sw: 'Maoni ya Ukaguzi:', plain: 'Audit Result:' },
  'home.audits.default_basis': {
    en: 'Material misstatements identified across multiple ministries',
    sw: 'Makosa makubwa yamebainika katika wizara mbalimbali',
    plain: 'Big money errors found across many ministries',
  },
  'home.audits.signed_by': { en: 'Signed by {name}', sw: 'Imetiwa saini na {name}', plain: 'Signed by {name}' },
  'home.audits.stat_ministries': { en: 'Ministries Audited', sw: 'Wizara Zilizokaguliwa', plain: 'Ministries Checked' },
  'home.audits.stat_amount': { en: 'Amount Questioned', sw: 'Kiasi Kilichohojiwa', plain: 'Money in Question' },
  'home.audits.amount_partial': { en: 'KES {amount} stated across {n} of {total} findings', sw: 'KES {amount} imetajwa katika matokeo {n} kati ya {total}', plain: 'KES {amount} is named in {n} of the {total} findings' },
  'home.audits.amount_partial_note': { en: 'The Auditor-General\u2019s own questioned total is not stated in the machine-readable part of this report, so this is what the findings themselves add up to \u2014 not the report\u2019s headline figure.', sw: 'Jumla ya Mdhibiti na Mkaguzi Mkuu haijatajwa katika sehemu inayosomeka kwa mashine ya ripoti hii; hii ni jumla ya matokeo yenyewe, si kiasi kikuu cha ripoti.', plain: 'The Auditor-General\u2019s own total isn\u2019t in the part of the report we can read automatically. This is just what the listed findings add up to.' },
  'home.audits.stat_critical': { en: 'Critical Findings', sw: 'Matokeo Muhimu', plain: 'Serious Problems' },
  'home.audits.stat_recurring': { en: 'Recurring Issues', sw: 'Masuala Yanayojirudia', plain: 'Repeat Problems' },
  'home.audits.findings_overview': { en: 'Audit Findings Overview', sw: 'Muhtasari wa Matokeo ya Ukaguzi', plain: 'Audit Findings' },
  'home.audits.amount_prefix': { en: 'Amount:', sw: 'Kiasi:', plain: 'Amount:' },
  'home.audits.amount_unavailable': {
    en: 'Unavailable pending verification',
    sw: 'Haipatikani hadi ithibitishwe',
    plain: 'Unavailable pending verification',
  },
  'home.audits.amount_not_recorded': {
    en: 'No amount recorded',
    sw: 'Hakuna kiasi kilichorekodiwa',
    plain: 'No amount recorded',
  },
  'home.audits.action_prefix': { en: 'Action:', sw: 'Hatua:', plain: 'Action:' },
  'home.audits.sev_critical': { en: 'Critical', sw: 'Muhimu Sana', plain: 'Serious' },
  'home.audits.sev_significant': { en: 'Significant', sw: 'Kubwa', plain: 'Significant' },
  'home.audits.sev_minor': { en: 'Minor', sw: 'Ndogo', plain: 'Small' },
  'home.audits.emphasis': { en: 'Emphasis of Matter', sw: 'Msisitizo wa Suala', plain: 'Also Note' },
  'home.audits.top_ministries': { en: 'Top Ministries Flagged', sw: 'Wizara Zilizoonywa Zaidi', plain: 'Most Problem Ministries' },
  'home.audits.view_all_findings': { en: 'View All Findings', sw: 'Tazama Matokeo Yote', plain: 'See All Findings' },
  // Empty state when the publication gate withholds every federal finding.
  // {…} placeholders are filled from the API's machine-readable
  // findings_reason / next_expected fields — never hand-written facts.
  'home.audits.empty_title': {
    en: 'No findings from the Auditor-General can be published yet',
    sw: 'Hakuna matokeo ya Mkaguzi Mkuu yanayoweza kuchapishwa bado',
    plain: 'No findings from the Auditor-General can be shown yet',
  },
  'home.audits.empty_withheld': {
    en: '{n} findings are held back because their publication checks could not be confirmed.',
    sw: 'Matokeo {n} yamezuiliwa kwa sababu ukaguzi wa uchapishaji wake haukuweza kuthibitishwa.',
    plain: '{n} findings are held back because we could not confirm the checks needed to show them.',
  },
  'home.audits.empty_window': {
    en: 'The {publisher} publishes this report {cadence}, {lag} after the fiscal year ends. The next report is expected between {start} and {end}.',
    sw: '{publisher} huchapisha ripoti hii {cadence}, {lag} baada ya mwaka wa fedha kuisha. Ripoti ijayo inatarajiwa kati ya {start} na {end}.',
    plain: 'The {publisher} publishes this report {cadence}, {lag} after the money year ends. The next one is expected between {start} and {end}.',
  },
  'home.audits.empty_ministries': {
    en: 'No ministry can be listed until its findings trace to a published report.',
    sw: 'Hakuna wizara inayoweza kuorodheshwa hadi matokeo yake yafuatilike kwenye ripoti iliyochapishwa.',
    plain: 'No ministry can be listed until its findings come from a published report.',
  },
  'home.audits.source_page': {
    en: 'Source: report {page}',
    sw: 'Chanzo: ripoti {page}',
    plain: 'Source: report {page}',
  },
  // Derived headline (issue #233): read from the report's own section
  // headings. Every count is a floor, stated beside what it was read from.
  'home.audits.modified_title': {
    en: 'Modified audit opinions found in this report',
    sw: 'Maoni ya ukaguzi yaliyorekebishwa yaliyopatikana katika ripoti hii',
    plain: 'Where the Auditor-General did not accept the accounts as they stand',
  },
  'home.audits.modified_none': {
    en: 'No “Basis for … Opinion” section was found among the {read} votes whose opinion could be read.',
    sw: 'Hakuna sehemu ya “Msingi wa Maoni” iliyopatikana katika mafungu {read} ambayo maoni yake yangeweza kusomwa.',
    plain: 'We found no section explaining a changed opinion in the {read} votes we could read.',
  },
  'home.audits.opinion_votes': {
    en: '{n} vote(s) · {f} finding(s)',
    sw: 'mafungu {n} · matokeo {f}',
    plain: '{n} vote(s) · {f} finding(s)',
  },
  'home.audits.modified_coverage': {
    en: 'Read from the report’s own “Basis for … Opinion” sections. Each line means at least one account audited under that vote received that opinion; the page shows which. The opinion could be read for {read} of the {total} votes with extracted findings, and this site has not yet extracted every section of the report, so these counts are minimums. No vote is shown as clean: one vote covers several separately audited accounts.',
    sw: 'Imesomwa kutoka sehemu za “Msingi wa Maoni” za ripoti yenyewe. Kila mstari unamaanisha angalau hesabu moja iliyokaguliwa chini ya fungu hilo ilipata maoni hayo; ukurasa unaonyesha ipi. Maoni yangeweza kusomwa kwa mafungu {read} kati ya {total} yenye matokeo yaliyotolewa, na tovuti hii bado haijatoa kila sehemu ya ripoti, kwa hiyo idadi hizi ni za chini kabisa. Hakuna fungu linaloonyeshwa kuwa safi: fungu moja linajumuisha hesabu kadhaa zinazokaguliwa kando.',
    plain: 'We read these from the report’s own section headings. Each line means at least one account under that vote got that result; the page shows which. We could read {read} of the {total} votes, and we have not read the whole report yet, so the real numbers could be higher. We never call a vote clean, because one vote covers several accounts audited separately.',
  },
  'home.audits.stat_votes': { en: 'Votes With Extracted Findings', sw: 'Mafungu Yenye Matokeo Yaliyotolewa', plain: 'Budget votes we have read' },
  'home.audits.stat_unresolved': { en: 'Unresolved Prior-Year Matters', sw: 'Masuala ya Awali Yasiyotatuliwa', plain: 'Old problems still open' },
  'home.audits.unit_votes': { en: 'votes', sw: 'mafungu', plain: 'votes' },
  'home.audits.emphasis_summary': {
    en: 'Raised on {n} votes ({f} paragraphs). Most frequent: “{title}”, {c} times.',
    sw: 'Imetajwa katika mafungu {n} (aya {f}). Linalojirudia zaidi: “{title}”, mara {c}.',
    plain: 'Flagged for {n} votes ({f} times). Most common: “{title}”, {c} times.',
  },
  'home.audits.withheld_source_document_has_no_url': {
    en: '{n} finding(s) held back for lack of a traceable source document.',
    sw: 'Matokeo {n} yamezuiliwa kwa kukosa hati ya chanzo inayofuatilika.',
    plain: '{n} finding(s) held back because we cannot point to the report they came from.',
  },
  'home.audits.withheld_source_document_has_invalid_url': {
    en: '{n} finding(s) held back because the source document link is invalid or unsafe.',
    sw: 'Matokeo {n} yamezuiliwa kwa sababu kiungo cha hati ya chanzo si sahihi au si salama.',
    plain: '{n} finding(s) held back because the report link does not work safely.',
  },
  'home.audits.withheld_finding_text_unreadable_cid': {
    en: '{n} finding(s) held back because the extracted text is unreadable.',
    sw: 'Matokeo {n} yamezuiliwa kwa sababu maandishi yaliyotolewa hayasomeki.',
    plain: '{n} finding(s) held back because the text could not be read.',
  },
  'home.audits.withheld_no_page_reference': {
    en: '{n} finding(s) held back because the page reference is missing or invalid.',
    sw: 'Matokeo {n} yamezuiliwa kwa sababu rejeleo la ukurasa halipo au si sahihi.',
    plain: '{n} finding(s) held back because they do not give a usable page reference.',
  },
  'home.audits.withheld_other_publication_check': {
    en: '{n} finding(s) held back because another publication check did not pass.',
    sw: 'Matokeo {n} yamezuiliwa kwa sababu hayakupita ukaguzi mwingine wa uchapishaji.',
    plain: '{n} finding(s) held back because another check was not met.',
  },
  'home.audits.cadence_annual': { en: 'annually', sw: 'kila mwaka', plain: 'once a year' },
  'home.audits.cadence_quarterly': { en: 'quarterly', sw: 'kila robo mwaka', plain: 'every three months' },
  'home.audits.cadence_monthly': { en: 'monthly', sw: 'kila mwezi', plain: 'every month' },
  'home.audits.lag_months': { en: '{lag} months', sw: 'miezi {lag}', plain: '{lag} months' },
  'home.audits.lag_days': { en: '{lag} days', sw: 'siku {lag}', plain: '{lag} days' },

  // Budget snapshot
  'home.budget.title': { en: 'National Budget Snapshot', sw: 'Muhtasari wa Bajeti ya Taifa', plain: 'The Budget Right Now' },
  'home.budget.subtitle': {
    en: 'What the government plans to spend this year',
    sw: 'Serikali inapanga kutumia nini mwaka huu',
    plain: 'What the government plans to spend this year',
  },
  'home.budget.total': { en: 'Total budget', sw: 'Bajeti jumla', plain: 'Total money planned' },
  'home.budget.sectors': { en: 'By sector', sw: 'Kwa sekta', plain: 'By area' },
  'home.budget.explore': { en: 'Explore the budget', sw: 'Chunguza bajeti', plain: 'See the full budget' },
  'home.budget.where_taxes_go': { en: 'Where Your Taxes Go', sw: 'Kodi Zako Zinakoenda', plain: 'Where Your Taxes Go' },
  'home.budget.allocation_by_sector': { en: 'National budget allocation by sector', sw: 'Mgao wa bajeti ya taifa kwa sekta', plain: 'Budget by area' },
  'home.budget.unavailable': { en: 'Budget data unavailable', sw: 'Data ya bajeti haipatikani', plain: 'Budget data unavailable' },
  'home.budget.total_label': { en: 'Total Budget', sw: 'Bajeti Jumla', plain: 'Total Budget' },
  'home.budget.execution_unavailable': { en: 'Unavailable', sw: 'Haipatikani', plain: 'Not available' },
  'home.budget.execution_label': { en: 'Budget Execution', sw: 'Utekelezaji wa Bajeti', plain: 'How much was spent' },
  'home.budget.controller': { en: 'Controller of Budget', sw: 'Mdhibiti wa Bajeti', plain: 'Controller of Budget' },
  'home.budget.source_title': { en: 'Sources for the budget figures', sw: 'Vyanzo vya takwimu za bajeti', plain: 'Where these budget figures come from' },
  'home.budget.source_period': { en: 'Fiscal period: {period}', sw: 'Kipindi cha bajeti: {period}', plain: 'Budget period: {period}' },
  'home.budget.source_period_unknown': { en: 'The fiscal period is unavailable for these figures.', sw: 'Kipindi cha bajeti cha takwimu hizi hakipatikani.', plain: 'The budget period for these figures is unavailable.' },
  'home.budget.execution_basis': { en: 'Share of the allocation spent, as reported in this summary.', sw: 'Sehemu ya mgao iliyotumika, kama ilivyoripotiwa katika muhtasari huu.', plain: 'How much of the money set aside was spent, as reported in this summary.' },
  'home.budget.source_edition_unknown': { en: 'This summary does not identify an exact report edition for these figures.', sw: 'Muhtasari huu hautaji toleo halisi la ripoti kwa takwimu hizi.', plain: 'This summary does not name the exact report these figures came from.' },
  'home.budget.view_sources': { en: 'View data sources', sw: 'Angalia vyanzo vya data', plain: 'View data sources' },
  'home.budget.pct_spent': { en: '{pct}% spent', sw: '{pct}% imetumika', plain: '{pct}% spent' },
  'home.budget.more_sectors': { en: '+{n} more sectors', sw: '+{n} sekta zaidi', plain: '+{n} more areas' },
  'home.budget.view_full': { en: 'View Full Budget Breakdown →', sw: 'Tazama Uchambuzi Kamili wa Bajeti →', plain: 'See the full budget →' },

  // National loans
  'home.loans.title': { en: 'Who Kenya Owes', sw: 'Ambaye Kenya Inadaiwa', plain: 'Who Kenya Owes Money To' },
  'home.loans.subtitle': {
    en: 'Top creditors — where the debt came from',
    sw: 'Wadai wakuu — deni linatoka wapi',
    plain: 'Top lenders — where the money came from',
  },
  'home.loans.see_all': { en: 'See all loans', sw: 'Tazama mikopo yote', plain: 'See all loans' },
  'home.loans.lender': { en: 'Lender', sw: 'Mkopeshaji', plain: 'Who loaned the money' },
  'home.loans.amount': { en: 'Amount', sw: 'Kiasi', plain: 'Amount' },
  'home.loans.header_title': { en: 'National Government Loans', sw: 'Mikopo ya Serikali Kuu', plain: 'Kenya’s Loans' },
  'home.loans.header_sub': { en: '{n} creditor and instrument lines — {src}', sw: 'Mistari {n} ya wadai na aina za deni — {src}', plain: '{n} debt register lines — {src}' },
  'home.loans.source_label': { en: 'Source', sw: 'Chanzo', plain: 'Source' },
  'home.loans.unavailable': { en: 'Loan data unavailable', sw: 'Data ya mikopo haipatikani', plain: 'Loan data unavailable' },
  'home.loans.outstanding': { en: 'Outstanding in the loan register', sw: 'Salio katika rejesta ya mikopo', plain: 'Still owed on the loans listed' },
  'home.loans.annual_service': { en: 'Debt Service', sw: 'Malipo ya Deni', plain: 'Debt Repayments' },
  'home.loans.see_all_n': { en: 'See all {n} register lines →', sw: 'Tazama mistari yote {n} ya deni →', plain: 'See all {n} register lines →' },
  'home.loans.open_sources': { en: 'Open Sources for the evidence.', sw: 'Fungua Vyanzo ili kuona ushahidi.', plain: 'Open Sources to see the evidence.' },
  'home.loans.type.multilateral': { en: 'Multilateral', sw: 'Ya Kimataifa', plain: 'Multi-country' },
  'home.loans.type.bilateral': { en: 'Bilateral', sw: 'Baina ya Nchi Mbili', plain: 'Country-to-country' },
  'home.loans.type.commercial': { en: 'Commercial', sw: 'Ya Kibiashara', plain: 'Commercial' },
  'home.loans.type.domestic': { en: 'Domestic', sw: 'Ya Ndani', plain: 'Local' },
  'home.loans.type.tbill': { en: 'T-Bill', sw: 'Hati ya Hazina', plain: 'T-Bill' },
  'home.loans.type.cbk': { en: 'CBK', sw: 'CBK', plain: 'Central Bank' },
  'home.loans.type.legacy': { en: 'Legacy', sw: 'Ya Zamani', plain: 'Older' },

  // County Details Panel (dashboard side panel)
  'home.county_panel.select_prompt': {
    en: 'Hover any county on the map',
    sw: 'Weka kipanya juu ya kaunti yoyote kwenye ramani',
    plain: 'Hover over a county on the map',
  },
  'home.county_panel.budget': { en: 'Budget', sw: 'Bajeti', plain: 'Budget' },
  'home.county_panel.spent': { en: 'Spent', sw: 'Iliyotumika', plain: 'Spent' },
  'home.county_panel.debt': { en: 'Debt', sw: 'Deni', plain: 'Debt' },
  'home.county_panel.pending_bills': { en: 'Pending Bills', sw: 'Ankara Zilizokwama', plain: 'Unpaid Bills' },
  'home.county_panel.health_score': { en: 'Health Score', sw: 'Alama ya Afya', plain: 'Health Score' },
  'home.county_panel.view_profile': { en: 'View full profile', sw: 'Tazama wasifu kamili', plain: 'Open full profile' },
  'home.county_panel.governor': { en: 'Governor', sw: 'Gavana', plain: 'Governor' },
  'home.county_panel.county_govt': { en: 'County Government', sw: 'Serikali ya Kaunti', plain: 'County Government' },
  'home.county_panel.financial_health': { en: 'Financial Health', sw: 'Afya ya Kifedha', plain: 'Money Health' },
  'home.county_panel.total_debt': { en: 'Total Debt', sw: 'Deni Jumla', plain: 'Total Debt' },
  'home.county_panel.population_label': { en: 'Population', sw: 'Idadi ya Watu', plain: 'People' },
  'home.county_panel.audit_rating': { en: 'Audit opinion', sw: 'Maoni ya ukaguzi', plain: 'Audit opinion' },
  'home.county_panel.fiscal_grade': { en: 'Fiscal Grade (est.)', sw: 'Daraja la Fedha (kadirio)', plain: 'Money Score (estimate)' },
  'home.county_panel.utilization': { en: 'Budget Utilisation', sw: 'Matumizi ya Bajeti', plain: 'How much was spent' },
  'home.county_panel.debt_ratio': { en: 'Debt Ratio', sw: 'Uwiano wa Deni', plain: 'Debt vs. Budget' },
  'home.county_panel.per_capita': { en: 'Budget per capita', sw: 'Bajeti kwa kila mtu', plain: 'Budget per person' },
  'home.county_panel.top_sectors': { en: 'Top Spending Sectors', sw: 'Sekta Kuu za Matumizi', plain: 'Top Spending Areas' },
  'home.county_panel.oag_findings': { en: 'OAG Audit Findings', sw: 'Matokeo ya Ukaguzi ya OAG', plain: 'Auditor findings' },
  'home.county_panel.view_all_findings': { en: 'View all {n} findings', sw: 'Tazama matokeo yote {n}', plain: 'See all {n} findings' },
  'home.county_panel.explore_name': { en: 'Explore {name}', sw: 'Chunguza {name}', plain: 'Open {name}' },
  'home.county_panel.empty_title': { en: 'Select a county', sw: 'Chagua kaunti', plain: 'Pick a county' },
  'home.county_panel.empty_body': {
    en: 'Select a county on the map to see its finances and audit findings.',
    sw: 'Chagua kaunti kwenye ramani ili kuona taarifa zake za fedha na matokeo ya ukaguzi.',
    plain: 'Pick a county on the map to see its money and audit information.',
  },
  'home.county_panel.audit_clean': { en: 'Clean', sw: 'Safi', plain: 'Clean' },
  'home.county_panel.audit_qualified': { en: 'Qualified', sw: 'Qualified opinion', plain: 'Opinion with specific exceptions' },
  'home.county_panel.audit_adverse': { en: 'Adverse', sw: 'Adverse opinion', plain: 'Accounts materially misstated' },
  'home.county_panel.audit_disclaimer': { en: 'Disclaimer', sw: 'Kanusho', plain: 'Insufficient evidence for an opinion' },
  'home.county_panel.audit_pending': { en: 'Pending', sw: 'Inasubiri', plain: 'Pending' },
  'home.county_panel.sev_critical': { en: 'Critical', sw: 'Muhimu Sana', plain: 'Serious' },
  'home.county_panel.sev_high': { en: 'High', sw: 'Kubwa', plain: 'High' },
  'home.county_panel.sev_warning': { en: 'Warning', sw: 'Onyo', plain: 'Warning' },
  'home.county_panel.sev_info': { en: 'Info', sw: 'Taarifa', plain: 'Info' },
  'home.county_panel.sector.health': { en: 'Health', sw: 'Afya', plain: 'Health' },
  'home.county_panel.sector.education': { en: 'Education', sw: 'Elimu', plain: 'Schools' },
  'home.county_panel.sector.roads': { en: 'Roads & Transport', sw: 'Barabara na Usafiri', plain: 'Roads' },
  'home.county_panel.sector.development': { en: 'Development', sw: 'Maendeleo', plain: 'Projects' },
  'home.county_panel.sector.recurrent': { en: 'Recurrent', sw: 'Ya Kawaida', plain: 'Day-to-day' },

  // Map legend + view toggles
  'home.map.title': { en: 'County Explorer', sw: 'Kivinjari cha Kaunti', plain: 'Kenya Map' },
  'home.map.load_error': { en: 'Could not load the county map.', sw: 'Ramani ya kaunti haikuweza kupakiwa.', plain: 'The county map could not open.' },
  'home.map.subtitle_prefix': { en: 'counties', sw: 'kaunti', plain: 'counties' },
  'home.map.subtitle_suffix': {
    en: 'colours show published audit opinions',
    sw: 'rangi zinaonyesha maoni ya ukaguzi yaliyochapishwa',
    plain: 'colours show published audit opinions',
  },
  'home.map.view_all': { en: 'All', sw: 'Zote', plain: 'All' },
  'home.map.view_focus': { en: 'Focus', sw: 'Lenga', plain: 'Focus' },
  'home.map.select_county': { en: 'Select a county to see its figures', sw: 'Chagua kaunti ili kuona takwimu zake', plain: 'Choose a county to see its numbers' },
  'home.map.aria_label': {
    en: "Map of Kenya’s 47 counties. Select a county to see its figures and any published audit opinion.",
    sw: 'Ramani ya kaunti 47 za Kenya. Chagua kaunti kuona takwimu zake na maoni ya ukaguzi yaliyochapishwa.',
    plain: 'Map of Kenya’s 47 counties. Choose a county to see its numbers and any published audit opinion.',
  },
  'home.map.legend.clean': { en: 'Unqualified opinion', sw: 'Maoni yasiyo na masharti', plain: 'Clean opinion' },
  'home.map.legend.qualified': { en: 'Qualified opinion', sw: 'Maoni yenye masharti', plain: 'Opinion with specific exceptions' },
  'home.map.legend.adverse': { en: 'Adverse opinion', sw: 'Maoni hasi', plain: 'Accounts materially misstated' },
  'home.map.legend.disclaimer': { en: 'Disclaimer of opinion', sw: 'Kanusho la maoni', plain: 'Insufficient evidence for an opinion' },
  'home.map.legend.pending': { en: 'Opinion unavailable', sw: 'Maoni hayapatikani', plain: 'Opinion unavailable' },

  // Feature nav cards
  'home.features.counties.title': { en: 'Browse all 47 counties', sw: 'Vinjari kaunti zote 47', plain: 'See all 47 counties' },
  'home.features.counties.desc': {
    en: 'Compare budgets, debt, and audit scores across the country.',
    sw: 'Linganisha bajeti, madeni, na alama za ukaguzi nchini kote.',
    plain: 'Compare budgets, debts, and audit scores nationwide.',
  },
  'home.features.sectors.title': { en: 'Where counties spend', sw: 'Pesa za kaunti zinakoenda', plain: 'Where counties spend' },
  'home.features.sectors.desc': {
    en: 'Roll up all 47 counties by sector — health, roads, water, education.',
    sw: 'Jumuisha kaunti zote 47 kwa sekta — afya, barabara, maji, elimu.',
    plain: 'All 47 counties grouped by area — health, roads, water, schools.',
  },
  // "Unaccounted", never "missing": the page lists only findings the
  // Auditor-General's report itself heads that way (issue #233).
  'home.features.missing.title': { en: 'Unaccounted funds', sw: 'Pesa Zisizohesabika', plain: 'Money not accounted for' },
  'home.features.missing.desc': {
    en: 'Findings the Auditor-General headed as unaccounted for or a loss of funds, each linked to its page.',
    sw: 'Matokeo ambayo Mkaguzi Mkuu aliyaita pesa zisizohesabika au hasara ya fedha, kila moja na ukurasa wake.',
    plain: 'Where the auditor’s report says money or assets were not accounted for, with the page.',
  },
  'home.features.sources.title': { en: 'Data sources', sw: 'Vyanzo vya Data', plain: 'Where numbers come from' },
  'home.features.sources.desc': {
    en: 'Every number on this site traces to a government publication.',
    sw: 'Kila nambari kwenye tovuti hii inatokana na chapisho la serikali.',
    plain: 'Every number here comes from a government document.',
  },
  'home.features.debt.title': { en: 'National Debt Overview', sw: 'Muhtasari wa Deni la Taifa', plain: 'Debt Overview' },
  'home.features.debt.sub': { en: 'Analyst Start', sw: 'Anza Uchambuzi', plain: 'Analyst view' },
  'home.features.budget.title': { en: 'Budget & Spending Insights', sw: 'Ufahamu wa Bajeti na Matumizi', plain: 'Budget Insights' },
  'home.features.budget.sub': { en: 'Budget Stars', sw: 'Nyota za Bajeti', plain: 'Budget highlights' },
  'home.features.explore.title': { en: 'Explore County Finances', sw: 'Chunguza Fedha za Kaunti', plain: 'See county money' },
  'home.features.explore.sub': { en: 'County Explorer', sw: 'Kivinjari cha Kaunti', plain: 'Counties' },
  'home.features.audits.title': { en: 'Audit Transparency Reports', sw: 'Ripoti za Uwazi wa Ukaguzi', plain: 'Audit reports' },
  'home.features.audits.sub': { en: 'Learning Hub', sw: 'Kituo cha Kujifunza', plain: 'Learn' },

  // Learning hub
  'home.learning.title': { en: 'New to public finance?', sw: 'Mpya kwa fedha za umma?', plain: 'New to this?' },
  'home.learning.subtitle': {
    en: 'We explain terms — absorption rate, debt-to-GDP, PFM — in plain language.',
    sw: 'Tunaeleza istilahi — kiwango cha matumizi, deni-kwa-GDP, PFM — kwa lugha rahisi.',
    plain: 'We explain every word — no jargon.',
  },
  'home.learning.cta': { en: 'Start with the basics', sw: 'Anza na misingi', plain: 'Start here' },
  'home.learning.heading': {
    en: 'Learn how Kenya manages your money',
    sw: 'Jifunze jinsi Kenya inavyosimamia pesa zako',
    plain: 'Learn how Kenya spends your money',
  },
  'home.learning.body_prefix': {
    en: 'Understand national debt, county budgets, and audit reports in an easy-to-follow',
    sw: 'Elewa deni la taifa, bajeti za kaunti, na ripoti za ukaguzi kwa njia rahisi',
    plain: 'Understand debt, budgets, and audits — no jargon',
  },
  'home.learning.hub_name': { en: 'Learning Hub', sw: 'Kituo cha Kujifunza', plain: 'Learning Hub' },
  'home.learning.visit': { en: 'Visit Learning Hub', sw: 'Tembelea Kituo cha Kujifunza', plain: 'Go to Learning Hub' },

  // Newsletter
  'home.newsletter.title': { en: 'Audit and budget updates by email', sw: 'Taarifa za ukaguzi na bajeti kwa barua pepe', plain: 'Get audit and budget updates by email' },
  'home.newsletter.submitting': { en: 'Subscribing…', sw: 'Inakuandikisha…', plain: 'Signing up…' },
  'home.newsletter.email_placeholder': { en: 'Your email', sw: 'Barua pepe yako', plain: 'Your email' },
  'home.newsletter.subscribe': { en: 'Subscribe', sw: 'Jiandikishe', plain: 'Sign up' },
  'home.newsletter.body': {
    en: 'No account required.',
    sw: 'Huhitaji akaunti.',
    plain: 'You do not need an account.',
  },
  'home.newsletter.placeholder': { en: 'your@email.com', sw: 'yako@barua.com', plain: 'your@email.com' },
  'home.newsletter.subscribed': { en: 'You’re subscribed.', sw: 'Umejiandikisha.', plain: 'You’re subscribed.' },
  'home.newsletter.privacy': { en: 'Privacy policy', sw: 'Sera ya faragha', plain: 'Privacy policy' },
  'home.newsletter.resubscribed': { en: 'Welcome back! Your subscription has been reactivated.', sw: 'Karibu tena! Usajili wako umewashwa tena.', plain: 'Welcome back! You’re subscribed again.' },
  'home.newsletter.already': { en: 'This email is already subscribed to our newsletter.', sw: 'Barua pepe hii tayari imejiandikisha.', plain: 'This email is already signed up.' },
  'home.newsletter.generic_error': { en: 'Something went wrong. Please try again.', sw: 'Hitilafu imetokea. Jaribu tena.', plain: 'Something went wrong. Please try again.' },

  // ══════════════════════════════════════════════════
  // Counties list page
  // ══════════════════════════════════════════════════
  'counties.title': { en: 'County Explorer', sw: 'Kivinjari cha Kaunti', plain: 'Explore Counties' },
  // ── The standing provenance note ────────────────────────────────────────
  // Split into a budget clause + a shared tail. The budget clause is chosen
  // from the provenance the API reports for the rows it actually summed
  // (`budget.source` / `budget_source`), because both kinds of period exist in
  // the database at once: CBIRR-reported ones carrying the Controller of
  // Budget's Total/Development/Recurrent aggregates, and CRA equitable-share
  // PROJECTION ones carrying a modelled sector split.
  //
  // It used to be one unconditional string opening "County budget allocations
  // are a modelled estimate — not official Controller of Budget figures". That
  // is now false for all 47 counties: the CBIRR parse reconciles to the
  // report's printed total of 633,303.87m, and Baringo's page printed KES
  // 9.54B straight off it under a banner calling it a CRA model.
  'counties.provenance.missing': {
    en: 'A dash marks an unavailable verified figure.',
    sw: 'Alama — inaonyesha kuwa takwimu iliyothibitishwa bado haipatikani.',
    plain: 'A dash means we don’t have a verified number.',
  },
  'counties.provenance.projection': {
    en: 'Budget figures are modelled CRA projections.',
    sw: 'Takwimu za bajeti ni makadirio yanayotumia fomula ya CRA.',
    plain: 'The budget figures are estimates based on the CRA sharing formula.',
  },
  'counties.provenance.mixed_projection': {
    en: 'Some budget figures are modelled CRA projections.',
    sw: 'Baadhi ya takwimu za bajeti ni makadirio yanayotumia fomula ya CRA.',
    plain: 'Some budget figures are estimates based on the CRA sharing formula.',
  },
  'counties.provenance.explanation': {
    en: 'What counts as county debt?',
    sw: 'Ni nini kinachohesabiwa kama deni la kaunti?',
    plain: 'What do we count as county debt?',
  },
  'counties.provenance.budget_cbirr': {
    en: 'County budget figures are the Controller of Budget\'s own, read from the County Budget Implementation Review Report (CBIRR) — the total, development and recurrent aggregates. The per-sector split is modelled from the Commission on Revenue Allocation (CRA) equitable-share formula, not read from the CBIRR.',
    sw: 'Takwimu za bajeti ya kaunti ni za Mdhibiti wa Bajeti mwenyewe, zilizosomwa kutoka Ripoti ya Mapitio ya Utekelezaji wa Bajeti za Kaunti (CBIRR) — jumla, maendeleo na matumizi ya kawaida. Mgawanyo wa kisekta umekadiriwa kwa fomula ya mgao sawa ya Tume ya Ugawaji wa Mapato (CRA), si kutoka CBIRR.',
    plain: 'The county budget totals are real: the Controller of Budget published them in its County Budget Implementation Review Report. The split between sectors is our own estimate, worked out with the CRA sharing formula — that part is not from the report.',
  },
  'counties.provenance.budget_cra': {
    en: 'County budget allocations are a modelled estimate — not official Controller of Budget figures — using the Commission on Revenue Allocation (CRA) equitable-share formula.',
    sw: 'Mgao wa bajeti ya kaunti ni makadirio ya kielelezo — si takwimu rasmi za Mdhibiti wa Bajeti — ukitumia fomula ya mgao sawa ya Tume ya Ugawaji wa Mapato (CRA).',
    plain: 'The county budget numbers are estimates, not official Controller of Budget figures — they use the CRA sharing formula.',
  },
  // Reachable when a page shows counties resolved to different periods: some
  // read from the CBIRR, some still modelled. Naming only one source would be
  // wrong about half the rows, in one direction or the other.
  'counties.provenance.budget_mixed': {
    en: 'Budget figures here come from two places. Where the Controller of Budget has published a county in its County Budget Implementation Review Report (CBIRR), the figure is theirs; the rest are a modelled estimate using the Commission on Revenue Allocation (CRA) equitable-share formula. Per-sector splits are modelled throughout.',
    sw: 'Takwimu za bajeti hapa zinatoka vyanzo viwili. Pale Mdhibiti wa Bajeti amechapisha kaunti katika Ripoti ya Mapitio ya Utekelezaji wa Bajeti za Kaunti (CBIRR), takwimu ni zake; nyingine ni makadirio ya kielelezo kwa fomula ya mgao sawa ya Tume ya Ugawaji wa Mapato (CRA). Mgawanyo wa kisekta ni wa kukadiriwa kote.',
    plain: 'The budget numbers here come from two places. Where the Controller of Budget has published a county, the number is theirs. For the rest it is our estimate, using the CRA sharing formula. The sector splits are estimates either way.',
  },
  // The other three figures on these pages, whose provenance does not vary.
  // Rendered on its own when no budget was published at all — an absent figure
  // has no source, and either budget clause would then describe nothing.
  'counties.provenance.rest': {
    // Not "audited" (#238): the Controller of Budget's table says "Source:
    // County Treasuries" — the counties report the figures and the CoB
    // compiles them. The Treasury's BROP, the previous source, reprints it.
    en: 'Pending bills are each county\'s trade payables at 30 June, as the county treasuries reported them to the Controller of Budget, from the table in its full-year County Governments Budget Implementation Review Report. County borrowing figures cover only eligible instruments integrated here. A dash means no qualified balance is available here; it does not mean zero debt. Pending bills are separate. Audit findings are from the Office of the Auditor-General.',
    sw: 'Bili ambazo hazijalipwa ni madeni ya kila kaunti kwa wasambazaji hadi tarehe 30 Juni, kama hazina za kaunti zilivyoyaripoti kwa Mdhibiti wa Bajeti, kutoka jedwali la Ripoti yake ya mwaka mzima ya Mapitio ya Utekelezaji wa Bajeti za Serikali za Kaunti. Takwimu za mikopo ya kaunti zinahusu tu mikataba inayokidhi masharti katika mfumo huu. Mstari unamaanisha salio linalostahili halipatikani hapa; haumaanishi deni ni sifuri. Bili ambazo hazijalipwa ni tofauti. Matokeo ya ukaguzi yanatoka Ofisi ya Mkaguzi Mkuu wa Hesabu.',
    plain: 'The unpaid-bill numbers are what each county told the Controller of Budget it still owed suppliers on 30 June. The Auditor-General has not checked them. We show county borrowing only for eligible contracts integrated here. A dash means we lack a qualified balance; it does not mean zero debt. Unpaid bills are separate. The audit findings are real, from the Auditor-General.',
  },
  'counties.subtitle': {
    en: 'Compare all 47 Kenyan counties on budget, execution, debt, and audit findings.',
    sw: 'Linganisha kaunti zote 47 za Kenya kwa bajeti, matumizi, deni, na matokeo ya ukaguzi.',
    plain: 'Compare all 47 counties — budgets, spending, debts, and audits.',
  },
  'counties.search.placeholder': {
    en: 'Search counties by name…',
    sw: 'Tafuta kaunti kwa jina…',
    plain: 'Type a county name…',
  },
  'counties.filter.all': { en: 'All counties', sw: 'Kaunti zote', plain: 'All' },
  'counties.filter.region': { en: 'Region', sw: 'Eneo', plain: 'Region' },
  'counties.filter.sort': { en: 'Sort by', sw: 'Panga kwa', plain: 'Sort by' },
  'counties.sort.ascending': { en: 'Ascending', sw: 'Kupanda', plain: 'Low to high' },
  'counties.sort.descending': { en: 'Descending', sw: 'Kushuka', plain: 'High to low' },
  'counties.sort.reverse_direction': { en: 'Reverse sort direction', sw: 'Badilisha mwelekeo wa mpangilio', plain: 'Reverse the order' },
  'counties.sort.name': { en: 'Name', sw: 'Jina', plain: 'Name' },
  'counties.sort.budget': { en: 'Budget (largest first)', sw: 'Bajeti (kubwa kwanza)', plain: 'Biggest budget first' },
  'counties.sort.utilization': { en: 'Execution rate', sw: 'Kiwango cha matumizi', plain: 'How much was spent' },
  'counties.sort.health': { en: 'Financial health', sw: 'Afya ya Kifedha', plain: 'Money health' },
  'counties.sort.debt': { en: 'Debt (largest first)', sw: 'Deni (kubwa kwanza)', plain: 'Biggest debt first' },
  'counties.sort.population': { en: 'Population', sw: 'Idadi ya Watu', plain: 'Most people first' },
  'counties.view.grid': { en: 'Grid view', sw: 'Muonekano wa Gridi', plain: 'Cards view' },
  'counties.view.list': { en: 'List view', sw: 'Muonekano wa Orodha', plain: 'Table view' },
  'counties.view.map': { en: 'Map view', sw: 'Muonekano wa Ramani', plain: 'Map view' },
  'counties.compare_cta': { en: 'Compare counties', sw: 'Linganisha kaunti', plain: 'Compare counties' },
  'counties.results_count': { en: 'counties found', sw: 'kaunti zimepatikana', plain: 'counties found' },
  'counties.none_match': { en: 'No counties match your filter', sw: 'Hakuna kaunti zinazolingana', plain: 'No counties match' },
  'counties.clear_filters': { en: 'Clear filters', sw: 'Ondoa vichujio', plain: 'Clear filters' },
  'counties.budget_label': { en: 'Budget', sw: 'Bajeti', plain: 'Budget' },
  'counties.spent_label': { en: 'Spent', sw: 'Imetumika', plain: 'Spent' },
  'counties.debt_label': { en: 'Debt', sw: 'Deni', plain: 'Debt' },
  'counties.pop_label': { en: 'Pop.', sw: 'Watu', plain: 'People' },
  'counties.health_label': { en: 'Health', sw: 'Afya', plain: 'Health' },
  'counties.audit_label': { en: 'Audit', sw: 'Ukaguzi', plain: 'Audit' },
  'counties.view_county': { en: 'View county', sw: 'Tazama kaunti', plain: 'Open county' },
  'counties.error.title': { en: 'Failed to load counties', sw: 'Imeshindwa kupakia kaunti', plain: 'Could not load counties' },
  'counties.error.body': { en: 'Please refresh the page.', sw: 'Tafadhali onyesha ukurasa upya.', plain: 'Please reload.' },
  'counties.loading': { en: 'Loading counties…', sw: 'Inapakia kaunti…', plain: 'Loading counties…' },
  'counties.summary.total_counties': { en: 'Counties', sw: 'Kaunti', plain: 'Counties' },
  'counties.summary.total_budget': { en: 'Combined budget', sw: 'Bajeti ya pamoja', plain: 'Total budget' },
  'counties.summary.avg_utilization': { en: 'Avg. execution', sw: 'Wastani wa matumizi', plain: 'Average spent' },
  'counties.summary.total_debt': { en: 'Combined debt', sw: 'Deni la pamoja', plain: 'Total debt' },

  // Counties list — KPI cards
  'counties.kpi.total_budget': { en: 'Total Budget', sw: 'Bajeti Jumla', plain: 'Total Budget' },
  'counties.kpi.across_counties': { en: 'Across {n} counties', sw: 'Kutoka kaunti {n}', plain: 'From {n} counties' },
  'counties.kpi.total_debt': { en: 'Total Debt', sw: 'Deni Jumla', plain: 'Total Debt' },
  'counties.kpi.pending_bills_loans': { en: 'County debt (excl. pending bills)', sw: 'Deni la kaunti (bila ankara zilizokwama)', plain: 'County loans (not counting unpaid bills)' },
  'counties.kpi.audit_status_derived': { en: 'Status derived from finding severity — not an official OAG audit opinion.', sw: 'Hali imetokana na uzito wa matokeo — si maoni rasmi ya ukaguzi ya OAG.', plain: 'Based on how serious the findings are — not an official OAG opinion.' },
  'counties.kpi.avg_execution_rate': { en: 'Avg. Execution Rate', sw: 'Wastani wa Matumizi', plain: 'Average spent' },
  'counties.kpi.see_rankings': { en: 'See county rankings below', sw: 'Tazama orodha ya kaunti chini', plain: 'See county rankings below' },
  'counties.kpi.target_70': { en: 'Target: 70%', sw: 'Lengo: 70%', plain: 'Goal: 70%' },
  'counties.kpi.not_reported': { en: 'Not yet reported', sw: 'Bado haijaripotiwa', plain: 'Not reported yet' },
  'counties.kpi.audit_summary': { en: 'Audit Summary', sw: 'Muhtasari wa Ukaguzi', plain: 'Audit Summary' },
  'counties.kpi.no_audits_year': { en: 'No audits reported for this year yet.', sw: 'Hakuna ukaguzi uliopatikana kwa mwaka huu bado.', plain: 'No audits reported for this year yet.' },
  'counties.kpi.high_debt_counties': { en: 'High Debt Counties', sw: 'Kaunti zenye Deni Kubwa', plain: 'Counties with Most Debt' },

  // Counties list — Filters sidebar
  'counties.filters.title': { en: 'Filters', sw: 'Vichujio', plain: 'Filters' },
  'counties.filters.search_county': { en: 'Search County', sw: 'Tafuta Kaunti', plain: 'Find County' },
  'counties.filters.type_to_search': { en: 'Type to search…', sw: 'Andika kutafuta…', plain: 'Type a name…' },
  'counties.filters.all_regions': { en: 'All Regions', sw: 'Maeneo Yote', plain: 'All Regions' },
  'counties.filters.grade': { en: 'Grade', sw: 'Daraja', plain: 'Grade' },
  'counties.filters.audit_status': { en: 'Audit Status', sw: 'Hali ya Ukaguzi', plain: 'Audit Status' },
  'counties.filters.spending_range': { en: 'Spending Range', sw: 'Kiwango cha Matumizi', plain: 'Spending Range' },
  'counties.filters.apply': { en: 'Apply Filters', sw: 'Tumia Vichujio', plain: 'Apply Filters' },
  'counties.filters.reset': { en: 'Reset', sw: 'Weka Upya', plain: 'Reset' },

  // Regions
  'counties.region.central': { en: 'Central', sw: 'Kati', plain: 'Central' },
  'counties.region.coast': { en: 'Coast', sw: 'Pwani', plain: 'Coast' },
  'counties.region.eastern': { en: 'Eastern', sw: 'Mashariki', plain: 'Eastern' },
  'counties.region.nairobi': { en: 'Nairobi', sw: 'Nairobi', plain: 'Nairobi' },
  'counties.region.north_eastern': { en: 'North Eastern', sw: 'Kaskazini Mashariki', plain: 'North Eastern' },
  'counties.region.nyanza': { en: 'Nyanza', sw: 'Nyanza', plain: 'Nyanza' },
  'counties.region.rift_valley': { en: 'Rift Valley', sw: 'Bonde la Ufa', plain: 'Rift Valley' },
  'counties.region.western': { en: 'Western', sw: 'Magharibi', plain: 'Western' },

  // Counties list — Sort options
  'counties.sort.budget_high_low': { en: 'Budget (High → Low)', sw: 'Bajeti (Juu → Chini)', plain: 'Biggest budget first' },
  'counties.sort.budget_low_high': { en: 'Budget (Low → High)', sw: 'Bajeti (Chini → Juu)', plain: 'Smallest budget first' },
  'counties.sort.debt_high_low': { en: 'Debt (High → Low)', sw: 'Deni (Juu → Chini)', plain: 'Biggest debt first' },
  'counties.sort.population_high_low': { en: 'Population (High → Low)', sw: 'Idadi ya Watu (Juu → Chini)', plain: 'Most people first' },
  'counties.sort.population_low_high': { en: 'Population (Low → High)', sw: 'Idadi ya Watu (Chini → Juu)', plain: 'Fewest people first' },
  'counties.sort.grade_best_worst': { en: 'Grade (Best → Worst)', sw: 'Daraja (Bora → Mbaya)', plain: 'Best grade first' },
  'counties.sort.execution_high_low': { en: 'Execution (High → Low)', sw: 'Utekelezaji (Juu → Chini)', plain: 'Most spent first' },

  // Counties list — Map
  'counties.map.title': { en: 'County Performance Map', sw: 'Ramani ya Utendaji wa Kaunti', plain: 'How Counties Are Doing' },
  'counties.map.tooltip_grade': { en: 'Grade', sw: 'Daraja', plain: 'Grade' },
  'counties.map.tooltip_exec': { en: 'Exec', sw: 'Matumizi', plain: 'Spent' },
  'counties.map.tooltip_budget': { en: 'Budget', sw: 'Bajeti', plain: 'Budget' },
  'counties.map.performance': { en: 'Performance', sw: 'Utendaji', plain: 'Performance' },
  'counties.map.clear': { en: 'clear', sw: 'futa', plain: 'clear' },

  // Counties list — Insights panel
  'counties.insights.no_match': { en: 'No counties match the current filters', sw: 'Hakuna kaunti zinazolingana na vichujio', plain: 'No counties match your filters' },
  'counties.insights.no_health_scores': { en: 'No financial-health grades are available for this selection.', sw: 'Hakuna madaraja ya afya ya kifedha yanayopatikana kwa chaguo hili.', plain: 'No money-health grades are available for this selection.' },
  'counties.insights.budget': { en: 'Budget', sw: 'Bajeti', plain: 'Budget' },
  'counties.insights.debt': { en: 'Debt', sw: 'Deni', plain: 'Debt' },
  'counties.insights.avg_exec': { en: 'Avg Exec', sw: 'Wastani wa Matumizi', plain: 'Avg spent' },
  'counties.insights.avg_health': { en: 'Avg Health', sw: 'Wastani wa Afya', plain: 'Avg health' },
  'counties.insights.best_performers': { en: 'Best Performers', sw: 'Waliofanya Vizuri Zaidi', plain: 'Doing Best' },
  'counties.insights.needs_attention': { en: 'Needs Attention', sw: 'Zinahitaji Umakini', plain: 'Needs Attention' },
  'counties.insights.exec_short': { en: 'Exec', sw: 'Matumizi', plain: 'Spent' },
  'counties.insights.debt_short': { en: 'Debt', sw: 'Deni', plain: 'Debt' },

  // Counties list — Rankings table
  'counties.rankings.title': { en: 'County Rankings', sw: 'Orodha ya Kaunti', plain: 'County Rankings' },
  'counties.rankings.range_of': { en: '{from}–{to} of {total}', sw: '{from}–{to} kati ya {total}', plain: '{from}–{to} of {total}' },
  'counties.rankings.col_county': { en: 'County', sw: 'Kaunti', plain: 'County' },
  'counties.rankings.col_population': { en: 'Population', sw: 'Idadi ya Watu', plain: 'People' },
  'counties.rankings.col_health': { en: 'Health', sw: 'Afya', plain: 'Health' },
  'counties.rankings.col_budget': { en: 'Budget', sw: 'Bajeti', plain: 'Budget' },
  'counties.rankings.col_execution': { en: 'Execution', sw: 'Matumizi', plain: 'Spent' },
  'counties.rankings.col_debt': { en: 'Debt', sw: 'Deni', plain: 'Debt' },
  'counties.rankings.col_audit': { en: 'Audit', sw: 'Ukaguzi', plain: 'Audit' },
  'counties.rankings.no_match': { en: 'No counties match your filters', sw: 'Hakuna kaunti zinazolingana na vichujio vyako', plain: 'No counties match your filters' },
  'counties.rankings.showing_all': { en: 'Showing all {n} Counties', sw: 'Inaonyesha kaunti zote {n}', plain: 'Showing all {n} Counties' },
  'counties.rankings.showing_range': { en: 'Showing {from}–{to} of {total} Counties', sw: 'Inaonyesha {from}–{to} kati ya kaunti {total}', plain: 'Showing {from}–{to} of {total} Counties' },
  'counties.rankings.prev': { en: '< Prev', sw: '< Nyuma', plain: '< Back' },
  'counties.rankings.next': { en: 'Next >', sw: 'Mbele >', plain: 'Next >' },
  'counties.rankings.show_paginated': { en: 'Show Paginated', sw: 'Onyesha kwa Kurasa', plain: 'Show by pages' },
  'counties.rankings.view_all': { en: 'View All Counties', sw: 'Tazama Kaunti Zote', plain: 'See All Counties' },

  // Counties list — header extras
  'counties.header.subtitle_rich': { en: 'Compare {strong} · Budgets, Spending, Debts & Audit Outcomes', sw: 'Linganisha {strong} · Bajeti, Matumizi, Madeni na Matokeo ya Ukaguzi', plain: 'Compare {strong} · Budgets, Spending, Debts and Audit Results' },
  'counties.header.subtitle_strong': { en: '47 Counties', sw: 'Kaunti 47', plain: '47 Counties' },
  'counties.header.year': { en: 'Year', sw: 'Mwaka', plain: 'Year' },
  'counties.header.export': { en: 'Export', sw: 'Pakua', plain: 'Download' },
  'counties.header.retry': { en: 'Retry', sw: 'Jaribu Tena', plain: 'Try Again' },

  // Audit status labels (shared chips on counties list)
  'counties.audit_status.clean': { en: 'Clean', sw: 'Safi', plain: 'Clean' },
  'counties.audit_status.qualified': { en: 'Qualified', sw: 'Qualified opinion', plain: 'Opinion with specific exceptions' },
  'counties.audit_status.adverse': { en: 'Adverse', sw: 'Adverse opinion', plain: 'Accounts materially misstated' },
  'counties.audit_status.disclaimer': { en: 'Disclaimer', sw: 'Kanusho', plain: 'Insufficient evidence for an opinion' },
  'counties.audit_status.pending': { en: 'Pending', sw: 'Inasubiri', plain: 'Pending' },

  // ══════════════════════════════════════════════════
  // County detail page
  // ══════════════════════════════════════════════════
  'county.loading': { en: 'Loading county data…', sw: 'Inapakia data ya kaunti…', plain: 'Loading county…' },
  'county.error.title': { en: 'Failed to load county data', sw: 'Imeshindwa kupakia data', plain: 'Could not load this county' },
  'county.error.body': { en: 'This county may not exist, or the backend is unavailable.', sw: 'Kaunti hii huenda isipo, au mfumo haupatikani.', plain: 'We can’t find this county right now.' },
  'county.back_to_list': { en: 'Back to all counties', sw: 'Rudi kwa kaunti zote', plain: 'Back to all counties' },

  // Tabs
  'county.tab.overview': { en: 'Overview', sw: 'Muhtasari', plain: 'Overview' },
  'county.tab.budget': { en: 'Budget', sw: 'Bajeti', plain: 'Budget' },
  'county.tab.audit': { en: 'Audits & Accountability', sw: 'Ukaguzi na Uwajibikaji', plain: 'Audits' },
  'county.tab.projects': { en: 'Projects', sw: 'Miradi', plain: 'Projects' },
  'county.tab.officials': { en: 'Officials', sw: 'Viongozi', plain: 'Officials' },
  'county.tab.sources': { en: 'Data sources', sw: 'Vyanzo', plain: 'Sources' },

  // County profile card
  'county.profile.title': { en: 'County Profile', sw: 'Wasifu wa Kaunti', plain: 'About this County' },
  'county.profile.population': { en: 'Population', sw: 'Idadi ya Watu', plain: 'People' },
  'county.profile.population_year': { en: 'As of', sw: 'Kufikia', plain: 'As of' },
  'county.profile.governor': { en: 'Governor', sw: 'Gavana', plain: 'Governor' },
  'county.profile.headquarters': { en: 'Headquarters', sw: 'Makao Makuu', plain: 'Main town' },
  'county.profile.area_km2': { en: 'Area (km²)', sw: 'Eneo (km²)', plain: 'Area (km²)' },
  'county.profile.economic_base': { en: 'Economic base', sw: 'Msingi wa Kiuchumi', plain: 'Main income source' },

  // Health & audit grade badges
  'county.grade.health': { en: 'HEALTH', sw: 'AFYA', plain: 'HEALTH' },
  'county.sections.label': { en: 'Explore this county', sw: 'Chunguza kaunti hii', plain: 'County sections' },
  'county.grade.audit': { en: 'AUDIT', sw: 'UKAGUZI', plain: 'AUDIT' },
  'county.grade.not_assessed': { en: 'Not assessed', sw: 'Haijatathminiwa', plain: 'Not rated yet' },
  'county.grade.trend_up': { en: 'trending up', sw: 'inapanda', plain: 'going up' },
  'county.grade.trend_down': { en: 'trending down', sw: 'inashuka', plain: 'going down' },

  // Budget card
  'county.budget.title': { en: 'Budget Overview', sw: 'Muhtasari wa Bajeti', plain: 'Budget Summary' },
  'county.budget.allocated': { en: 'Allocated', sw: 'Iliyotengwa', plain: 'Planned' },
  'county.budget.spent': { en: 'Actually spent', sw: 'Iliyotumika kweli', plain: 'Really spent' },
  'county.budget.utilization': { en: 'Execution rate', sw: 'Kiwango cha Matumizi', plain: 'How much was spent' },
  'county.budget.development': { en: 'Development', sw: 'Maendeleo', plain: 'Projects & building' },
  'county.budget.recurrent': { en: 'Recurrent', sw: 'Ya Kawaida', plain: 'Day-to-day costs' },
  'county.budget.per_capita': { en: 'Per-capita budget', sw: 'Bajeti kwa mtu', plain: 'Budget per person' },
  'county.budget.fy': { en: 'Fiscal year', sw: 'Mwaka wa Fedha', plain: 'Year' },
  'county.budget.sector_breakdown': { en: 'Spending by sector', sw: 'Matumizi kwa sekta', plain: 'Spending by area' },

  // Revenue & debt
  'county.revenue.title': { en: 'Revenue & Transfers', sw: 'Mapato na Uhamishaji', plain: 'Money Coming In' },
  'county.revenue.own_source': { en: 'Own-source revenue', sw: 'Mapato ya chenyewe', plain: 'Money the county raised' },
  'county.revenue.equitable_share': { en: 'Equitable share', sw: 'Sehemu Sawa', plain: 'From national govt' },
  'county.revenue.conditional_grants': { en: 'Conditional grants', sw: 'Ruzuku za Masharti', plain: 'Special grants' },
  'county.borrowing.not_integrated': {
    en: 'No qualified county borrowing balance is integrated here. This does not mean zero debt. Pending bills are shown separately.',
    sw: 'Hakuna salio la mikopo ya kaunti linalokidhi masharti lililounganishwa hapa. Hii haimaanishi deni ni sifuri. Bili ambazo hazijalipwa zinaonyeshwa kando.',
    plain: 'We do not have a qualified borrowing balance here. This does not mean zero debt. Unpaid bills are separate.',
  },
  'county.borrowing.not_reported': {
    en: 'No eligible county instrument is reported in the checked source scope. Other borrowing and liabilities may exist. Pending bills are separate.',
    sw: 'Hakuna mkataba wa mkopo wa kaunti unaokidhi masharti ulioripotiwa katika sehemu ya chanzo iliyochunguzwa. Mikopo na madeni mengine yanaweza kuwepo. Bili ambazo hazijalipwa ni tofauti.',
    plain: 'The checked part of this source has no eligible county loan. It does not cover everything the county may owe. Unpaid bills are separate.',
  },
  'county.borrowing.withheld': {
    en: 'A borrowing total is withheld because the selected evidence is incomplete, incompatible or conflicting. This does not mean zero debt. Pending bills are separate.',
    sw: 'Jumla ya mikopo haijaonyeshwa kwa sababu ushahidi uliochaguliwa haujakamilika, haulingani au unakinzana. Hii haimaanishi deni ni sifuri. Bili ambazo hazijalipwa ni tofauti.',
    plain: 'We cannot give a borrowing total from the selected evidence. It is incomplete or does not agree. This does not mean zero debt. Unpaid bills are separate.',
  },
  'county.borrowing.selected': {
    en: 'Outstanding stock of selected eligible borrowing instruments only; this is not complete county liability coverage. Pending bills are separate.',
    sw: 'Salio la mikataba ya mikopo iliyochaguliwa inayokidhi masharti pekee; haya si madeni yote ya kaunti. Bili ambazo hazijalipwa ni tofauti.',
    plain: 'This balance covers only the selected eligible loans. It is not everything the county owes. Unpaid bills are separate.',
  },
  'county.borrowing.zero': {
    en: 'A dated zero balance was reported for the selected eligible instruments. It does not establish zero county liabilities. Pending bills are separate.',
    sw: 'Salio la sifuri lenye tarehe liliripotiwa kwa mikataba iliyochaguliwa inayokidhi masharti. Halithibitishi kuwa madeni yote ya kaunti ni sifuri. Bili ambazo hazijalipwa ni tofauti.',
    plain: 'The selected loans have a reported zero balance on the stated date. The county may still owe other money. Unpaid bills are separate.',
  },
  'county.borrowing.checked_source': { en: 'Checked source', sw: 'Chanzo kilichochunguzwa', plain: 'Checked source' },
  'county.borrowing.report_period_ended': { en: 'Report period ended', sw: 'Kipindi cha ripoti kiliisha', plain: 'Report period ended' },
  'county.borrowing.scope_reviewed': { en: 'Source scope reviewed', sw: 'Wigo wa chanzo ulichunguzwa', plain: 'Source scope reviewed' },
  'county.debt.title': { en: 'Debt & Pending Bills', sw: 'Deni na Ankara Zilizokwama', plain: 'What the County Owes' },
  'county.debt.total': { en: 'Total debt', sw: 'Deni jumla', plain: 'Total owed' },
  'county.debt.pending_bills': { en: 'Pending bills', sw: 'Ankara zilizokwama', plain: 'Unpaid bills' },
  'county.debt.pending_bills_sub': {
    en: 'Money owed to suppliers and contractors',
    sw: 'Pesa zinazodaiwa wauzaji na wakandarasi',
    plain: 'Money owed to suppliers',
  },

  // Audit card
  'county.audit.title': { en: 'Audit Findings', sw: 'Matokeo ya Ukaguzi', plain: 'Audit Findings' },
  'county.audit.subtitle': {
    en: 'From the Office of the Auditor-General',
    sw: 'Kutoka Ofisi ya Mkaguzi Mkuu',
    plain: 'From the Auditor-General',
  },
  'county.audit.opinion': { en: 'Audit opinion', sw: 'Maoni ya Ukaguzi', plain: 'Audit result' },
  'county.audit.severity': { en: 'Severity', sw: 'Ukubwa', plain: 'How serious' },
  'county.audit.info': { en: 'Info', sw: 'Taarifa', plain: 'Note' },
  'county.audit.warning': { en: 'Warning', sw: 'Onyo', plain: 'Warning' },
  'county.audit.critical': { en: 'Critical', sw: 'Muhimu Sana', plain: 'Serious' },
  'county.audit.no_findings': { en: 'No findings yet', sw: 'Hakuna matokeo bado', plain: 'No findings yet' },
  'county.audit.view_all': { en: 'View all findings', sw: 'Tazama matokeo yote', plain: 'See all findings' },

  // Officials card
  'county.officials.title': { en: 'Elected & Executive Officials', sw: 'Viongozi Waliochaguliwa', plain: 'Who Runs the County' },
  'county.officials.subtitle': {
    en: 'Key people in the county government',
    sw: 'Watu wakuu katika serikali ya kaunti',
    plain: 'Who the top people are',
  },
  'county.officials.governor': { en: 'Governor', sw: 'Gavana', plain: 'Governor' },
  'county.officials.deputy_governor': { en: 'Deputy Governor', sw: 'Naibu Gavana', plain: 'Deputy Governor' },
  'county.officials.cec_finance': { en: 'CEC Finance', sw: 'CEC wa Fedha', plain: 'Finance Chief' },
  'county.officials.speaker': { en: 'Assembly Speaker', sw: 'Spika wa Bunge', plain: 'Assembly Speaker' },
  'county.officials.not_published': { en: 'Not yet published', sw: 'Haijachapishwa bado', plain: 'Not listed yet' },
  'county.officials.term_since': { en: 'Since', sw: 'Tangu', plain: 'Since' },
  'county.officials.visit_website': { en: 'Official website', sw: 'Tovuti rasmi', plain: 'Official website' },
  'county.officials.role.governor': {
    en: 'Chief executive of the county government. Elected directly by voters every five years.',
    sw: 'Mkuu wa serikali ya kaunti. Anachaguliwa moja kwa moja na wapiga kura kila baada ya miaka mitano.',
    plain: 'Leader of the county. Elected every 5 years.',
  },
  'county.officials.role.deputy_governor': {
    en: 'Deputy to the Governor, elected on the same ticket. Steps in when the Governor is away or vacates office.',
    sw: 'Naibu wa Gavana, anachaguliwa pamoja naye. Huchukua nafasi pale Gavana hayupo.',
    plain: 'Second-in-command. Takes over if the Governor is away.',
  },
  'county.officials.role.cec_finance': {
    en: 'County Executive Committee member for Finance — the county-level equivalent of a finance minister.',
    sw: 'Mjumbe wa Kamati Tendaji ya Kaunti wa Fedha — sawa na waziri wa fedha wa kaunti.',
    plain: 'In charge of the county’s money — like a finance minister.',
  },
  'county.officials.role.assembly_speaker': {
    en: 'Presides over the County Assembly (the legislative body). Elected by Assembly members.',
    sw: 'Mwenyekiti wa Bunge la Kaunti. Huchaguliwa na wabunge.',
    plain: 'Leads the County Assembly. Chosen by assembly members.',
  },

  // Projects card
  'county.projects.title': { en: 'Stalled Projects', sw: 'Miradi Iliyokwama', plain: 'Stuck Projects' },
  'county.projects.none': { en: 'No stalled projects flagged', sw: 'Hakuna miradi iliyoripotiwa kukwama', plain: 'No stuck projects reported' },
  'county.projects.status': { en: 'Status', sw: 'Hali', plain: 'Status' },
  'county.projects.cost': { en: 'Cost', sw: 'Gharama', plain: 'Cost' },

  // Data sources card
  'county.sources.title': { en: 'Data sources for this county', sw: 'Vyanzo vya data kwa kaunti hii', plain: 'Where these numbers come from' },

  // Missing funds
  'county.unaccounted.heading': {
    en: '{n} finding(s) the Auditor-General headed as unaccounted for or a loss of funds',
    sw: 'Matokeo {n} ambayo Mkaguzi Mkuu aliyaita pesa zisizohesabika au hasara ya fedha',
    plain: '{n} finding(s) where the Auditor-General says money or assets were not accounted for',
  },
  'county.unaccounted.no_total': {
    en: 'In the report’s own words, with the page each comes from. No total is shown: the sum involved is not extracted from these findings.',
    sw: 'Kwa maneno ya ripoti yenyewe, pamoja na ukurasa wa kila moja. Hakuna jumla inayoonyeshwa: kiasi husika hakijatolewa kutoka matokeo haya.',
    plain: 'Quoted from the report, with the page. We show no total because we could not read the amount from these findings.',
  },
  'county.unaccounted.see_all': { en: 'See all counties and votes', sw: 'Tazama kaunti na mafungu yote', plain: 'See the full list' },
  'county.missing.title': { en: 'Missing Funds', sw: 'Pesa Zilizopotea', plain: 'Missing Money' },
  'county.missing.none': { en: 'No missing-funds cases flagged.', sw: 'Hakuna kesi za pesa zilizopotea.', plain: 'No missing money reported.' },

  // Financial summary
  'county.summary.title': { en: 'Financial Summary', sw: 'Muhtasari wa Fedha', plain: 'Money Summary' },
  'county.summary.net_position': { en: 'Net position', sw: 'Nafasi halisi', plain: 'Net money' },

  // ══════════════════════════════════════════════════
  // Sectors page
  // ══════════════════════════════════════════════════
  'sectors.title': { en: 'Where counties actually spend', sw: 'Pesa za kaunti zinakoenda kweli', plain: 'Where counties really spend' },
  'sectors.subtitle': {
    en: 'Every county’s latest executed budget, rolled up by sector. Shows both allocation (what was planned) and execution (what actually got spent) — so you can see which sectors are delivering and which are stuck.',
    sw: 'Bajeti ya hivi karibuni ya kila kaunti, imepangwa kwa sekta. Inaonyesha zote mbili mipango (kilichopangwa) na utekelezaji (kilichotumika kweli) — ili uone sekta zinazofanya vizuri na zilizokwama.',
    plain: 'The latest budgets from all counties, grouped by area. Shows what was planned vs. what got spent — so you can see which areas are working and which are stuck.',
  },
  'sectors.total_allocated': { en: 'Total allocated', sw: 'Iliyotengwa jumla', plain: 'Total planned' },
  'sectors.total_allocated_sub': { en: 'Aggregated across {n} counties', sw: 'Imejumuishwa kutoka kaunti {n}', plain: 'Added from {n} counties' },
  'sectors.total_executed': { en: 'Total executed', sw: 'Iliyotumika jumla', plain: 'Total spent' },
  'sectors.total_executed_sub': { en: 'Modelled county spending — not final actuals', sw: 'Matumizi ya kaunti ya kielelezo — si takwimu za mwisho', plain: 'County spending (estimate, not final)' },
  'sectors.projected_note': {
    en: 'This fiscal year is still in progress — figures are projected/partial (National Treasury BPS), not final Controller of Budget actuals.',
    sw: 'Mwaka huu wa fedha bado unaendelea — takwimu ni makadirio/sehemu (BPS ya Hazina ya Taifa), si takwimu za mwisho za Mdhibiti wa Bajeti.',
    plain: 'This year is not finished yet — these numbers are estimates, not the final spending.',
  },
  'sectors.source_label': { en: 'Source', sw: 'Chanzo', plain: 'Source' },
  'sectors.execution_rate': { en: 'Overall execution rate', sw: 'Kiwango cha matumizi kwa jumla', plain: 'Overall spend rate' },
  'sectors.execution_rate_sub': { en: 'Of every KES planned', sw: 'Ya kila KES iliyopangwa', plain: 'Of every shilling planned' },
  'sectors.loading': { en: 'Loading sector roll-up…', sw: 'Inapakia muhtasari wa sekta…', plain: 'Loading sectors…' },
  'sectors.error': { en: 'Failed to load sector data. Please refresh.', sw: 'Imeshindwa kupakia data ya sekta. Tafadhali onyesha upya.', plain: 'Could not load sectors. Please reload.' },
  'sectors.counties_count': { en: 'counties', sw: 'kaunti', plain: 'counties' },
  'sectors.of_label': { en: 'of', sw: 'ya', plain: 'of' },
  'sectors.executed_suffix': { en: 'executed', sw: 'imetumika', plain: 'spent' },
  'sectors.top_counties': { en: 'Top counties by {sector} spending', sw: 'Kaunti kuu kwa matumizi ya {sector}', plain: 'Counties spending most on {sector}' },
  'sectors.methodology.title': { en: 'How we bucket sectors', sw: 'Jinsi tunavyopanga sekta', plain: 'How we group sectors' },
  'sectors.methodology.body': {
    en: 'Counties use slightly different labels (“Health Services”, “Health & Sanitation”, “Medical Services” all appear). We normalise them into 10 canonical sectors so cross-county comparison is apples-to-apples. For each county we use its latest fiscal period that has actual execution recorded — so the numbers reflect money already spent, not just allocated.',
    sw: 'Kaunti hutumia majina tofauti kidogo (“Huduma za Afya”, “Afya na Usafi”, “Huduma za Matibabu” zote huonekana). Tunazifanya ziwe sekta 10 zilizo sawa ili ulinganifu uwe wa haki. Kwa kila kaunti tunatumia kipindi cha hivi karibuni cha fedha kilicho na matumizi halisi — hivyo nambari zinaonyesha pesa zilizotumika kweli, si zilizotengwa tu.',
    plain: 'Counties use slightly different names for the same thing. We group them into 10 clean buckets so you can compare fairly. We use each county’s latest year that has real spending — not just planned money.',
  },

  // Sector names
  'sectors.health': { en: 'Health', sw: 'Afya', plain: 'Health' },
  'sectors.education': { en: 'Education', sw: 'Elimu', plain: 'Schools' },
  'sectors.roads': { en: 'Roads & Infrastructure', sw: 'Barabara na Miundombinu', plain: 'Roads & Buildings' },
  'sectors.water': { en: 'Water & Sanitation', sw: 'Maji na Usafi', plain: 'Water & Toilets' },
  'sectors.agriculture': { en: 'Agriculture', sw: 'Kilimo', plain: 'Farming' },
  'sectors.environment': { en: 'Environment', sw: 'Mazingira', plain: 'Environment' },
  'sectors.trade': { en: 'Trade & Industry', sw: 'Biashara na Viwanda', plain: 'Business' },
  'sectors.social': { en: 'Social Services', sw: 'Huduma za Jamii', plain: 'Social Services' },
  'sectors.admin': { en: 'Administration', sw: 'Utawala', plain: 'Running the office' },
  'sectors.other': { en: 'Other', sw: 'Nyingine', plain: 'Other' },

  // ══════════════════════════════════════════════════
  // Compare page
  // ══════════════════════════════════════════════════
  'compare.title': { en: 'Compare counties', sw: 'Linganisha Kaunti', plain: 'Compare counties' },
  'compare.subtitle': {
    en: 'Line up two or three counties side-by-side: budgets, execution, debt, sector mix. Useful when your county is in the news and you want to know — compared to whom, exactly?',
    sw: 'Panga kaunti mbili au tatu jirani: bajeti, matumizi, deni, mchanganyiko wa sekta. Inasaidia kaunti yako inapokuwa kwenye habari — ukitaka kujua, ukilinganishwa na nani hasa?',
    plain: 'Put two or three counties side-by-side: budgets, spending, debt, and areas. When your county is in the news, see how it compares.',
  },
  'compare.county_label': { en: 'County', sw: 'Kaunti', plain: 'County' },
  'compare.pick_prompt': { en: '— pick a county —', sw: '— chagua kaunti —', plain: '— pick a county —' },
  'compare.add_county': { en: 'Add county', sw: 'Ongeza kaunti', plain: 'Add county' },
  'compare.remove_county': { en: 'Remove county {n}', sw: 'Ondoa kaunti {n}', plain: 'Remove county {n}' },
  'compare.empty.title': { en: 'Pick at least two counties to compare', sw: 'Chagua angalau kaunti mbili kulinganisha', plain: 'Pick at least two counties' },
  'compare.empty.body': {
    en: 'Use the dropdowns above. Try pairing a big-budget county like Nairobi with a smaller neighbour to see per-capita differences pop out.',
    sw: 'Tumia menyu za juu. Jaribu kulinganisha kaunti ya bajeti kubwa kama Nairobi na kaunti ndogo ili uone tofauti za kwa mtu.',
    plain: 'Use the dropdowns above. Try comparing a big city like Nairobi to a smaller county to see how they differ per person.',
  },
  'compare.loading': { en: 'Loading counties…', sw: 'Inapakia kaunti…', plain: 'Loading…' },
  'compare.section.pop_budget': { en: 'Population & budget', sw: 'Idadi ya watu & bajeti', plain: 'People & budget' },
  'compare.section.execution': { en: 'Execution', sw: 'Utekelezaji', plain: 'Spending' },
  'compare.section.health': { en: 'Financial health', sw: 'Afya ya kifedha', plain: 'Money health' },
  'compare.section.sectors': { en: 'Sector spending (actual)', sw: 'Matumizi ya sekta (halisi)', plain: 'Spending by area' },
  'compare.row.population': { en: 'Population', sw: 'Idadi ya Watu', plain: 'People' },
  'compare.row.total_budget': { en: 'Total budget', sw: 'Bajeti jumla', plain: 'Total budget' },
  'compare.row.total_budget_sub': { en: 'Latest FY', sw: 'Mwaka wa hivi karibuni', plain: 'Latest year' },
  'compare.row.per_capita': { en: 'Per-capita budget', sw: 'Bajeti kwa mtu', plain: 'Budget per person' },
  'compare.row.per_capita_sub': { en: 'Budget ÷ population', sw: 'Bajeti ÷ idadi ya watu', plain: 'Budget ÷ people' },
  'compare.row.spent': { en: 'Actually spent', sw: 'Iliyotumika kweli', plain: 'Really spent' },
  'compare.row.utilization': { en: 'Utilization', sw: 'Matumizi', plain: 'How much was spent' },
  'compare.row.utilization_sub': { en: 'Spent ÷ allocated', sw: 'Iliyotumika ÷ iliyotengwa', plain: 'Spent ÷ planned' },
  'compare.row.dev_share': { en: 'Development share', sw: 'Sehemu ya maendeleo', plain: 'Projects share' },
  'compare.row.dev_share_sub': { en: 'Of total budget', sw: 'Ya jumla ya bajeti', plain: 'Of total budget' },
  'compare.row.pending_bills': { en: 'Pending bills', sw: 'Ankara zilizokwama', plain: 'Unpaid bills' },
  'compare.row.pending_bills_sub': { en: 'Money owed to suppliers', sw: 'Pesa zinazodaiwa wauzaji', plain: 'Money owed to suppliers' },
  'compare.row.debt': { en: 'Debt', sw: 'Deni', plain: 'Debt' },
  'compare.row.health_score': { en: 'Financial health score', sw: 'Alama ya afya ya kifedha', plain: 'Money health score' },
  'compare.row.health_score_sub': { en: '0–100, higher is better', sw: '0–100, kubwa ni bora', plain: '0–100, higher is better' },
  'compare.footer.title': { en: 'Reading this table', sw: 'Kusoma jedwali hili', plain: 'How to read this' },
  'compare.footer.body': {
    en: 'Green numbers mark the best value in each row; red marks the worst. “Best” usually means higher (more budget, more execution, higher health score) — except for pending bills and debt, where lower is healthier. Hover any county name to open its full profile.',
    sw: 'Nambari za kijani zinaonyesha thamani bora katika kila safu; nyekundu inaonyesha mbaya zaidi. “Bora” kawaida maana yake juu (bajeti zaidi, matumizi zaidi, alama ya juu ya afya) — isipokuwa ankara zilizokwama na deni, ambapo chini ni bora zaidi. Bonyeza jina la kaunti yoyote kufungua wasifu kamili.',
    plain: 'Green = best in each row. Red = worst. "Best" usually means higher — except for unpaid bills and debt, where lower is better. Click any county name to open its page.',
  },

  // ══════════════════════════════════════════════════
  // County detail page — extras (detail page wiring)
  // ══════════════════════════════════════════════════

  // Page shell + loading / error
  'county.page.title_fallback': { en: 'County Details', sw: 'Maelezo ya Kaunti', plain: 'County Details' },
  'county.page.subtitle': { en: 'County government transparency report', sw: 'Ripoti ya uwazi ya serikali ya kaunti', plain: 'County transparency report' },
  'county.page.name_suffix': { en: 'County', sw: 'Kaunti', plain: 'County' },
  'county.page.failed_load': { en: 'Failed to load county data', sw: 'Imeshindwa kupakia data ya kaunti', plain: 'Could not load county data' },
  'county.page.missing': { en: 'We can’t find that county', sw: 'Hatukuweza kupata kaunti hiyo', plain: 'We can’t find that county' },
  'county.page.did_you_mean': { en: 'Did you mean {county}?', sw: 'Je, ulimaanisha {county}?', plain: 'Did you mean {county}?' },
  'county.page.back_follow_money': { en: 'Back to Follow the Money', sw: 'Rudi kwa Fuatilia Pesa', plain: 'Back to Follow the Money' },
  'county.page.back_county_explorer': { en: 'Back to County Explorer', sw: 'Rudi kwa Kivinjari cha Kaunti', plain: 'Back to Counties' },
  'county.page.follow_money_short': { en: 'Follow the Money', sw: 'Fuatilia Pesa', plain: 'Follow the Money' },
  'county.page.all_counties_short': { en: 'All Counties', sw: 'Kaunti Zote', plain: 'All Counties' },
  'county.page.back_to_home_map': { en: 'Back to map', sw: 'Rudi kwa ramani', plain: 'Back to map' },

  // Hero
  'county.hero.eyebrow': { en: 'County Government · Kenya', sw: 'Serikali ya Kaunti · Kenya', plain: 'County Government · Kenya' },
  'county.hero.residents': { en: 'residents', sw: 'wakazi', plain: 'residents' },
  'county.hero.economy_suffix': { en: 'economy', sw: 'uchumi', plain: 'economy' },
  'county.hero.governor_short': { en: 'Gov.', sw: 'Gav.', plain: 'Gov.' },
  'county.hero.fy_badge': { en: 'Financial data from', sw: 'Data ya kifedha kutoka', plain: 'Money data from' },

  // Quick KPI strip (hero glassy strip)
  'county.hero.kpi.budget': { en: 'Budget', sw: 'Bajeti', plain: 'Budget' },
  'county.hero.kpi.execution': { en: 'Execution', sw: 'Utekelezaji', plain: 'Spent' },
  'county.hero.kpi.total_debt': { en: 'Total Debt', sw: 'Deni Jumla', plain: 'Total Debt' },
  'county.hero.kpi.pending_bills': { en: 'Pending Bills', sw: 'Ankara Zilizokwama', plain: 'Unpaid Bills' },
  'county.hero.kpi.audit_issues': { en: 'Audit Issues', sw: 'Matatizo ya Ukaguzi', plain: 'Audit Issues' },
  'county.hero.kpi.unavailable': { en: 'Unavailable', sw: 'Haipatikani', plain: 'Not available' },
  'county.hero.kpi.stalled': { en: 'Stalled', sw: 'Iliyokwama', plain: 'Stuck' },

  // Tabs (extra)
  'county.tab.money': { en: 'Follow the Money', sw: 'Fuatilia Pesa', plain: 'Follow the Money' },
  'county.tab.budget_debt': { en: 'Budget & Debt', sw: 'Bajeti na Deni', plain: 'Budget & Debt' },
  'county.tab.audit_findings': { en: 'Audit Findings', sw: 'Matokeo ya Ukaguzi', plain: 'Audit Findings' },
  'county.tab.accountability': { en: 'Accountability', sw: 'Uwajibikaji', plain: 'Accountability' },

  // Budget execution hero (overview)
  'county.overview.budget_execution': { en: 'Budget Execution', sw: 'Utekelezaji wa Bajeti', plain: 'Money Spent' },
  'county.overview.utilized_suffix': { en: 'utilized', sw: 'imetumika', plain: 'spent' },
  'county.overview.spent_of': { en: 'spent of', sw: 'imetumika kati ya', plain: 'spent of' },
  'county.overview.allocated_suffix': { en: 'allocated', sw: 'iliyotengwa', plain: 'planned' },
  // Fallback only. The API returns data_sources.budget describing the rows it
  // actually selected — CoB CBIRR aggregates where the parse landed, CRA model
  // where it did not — and OverviewTab renders that.
  //
  // This string used to assert the CRA model whenever the field was missing,
  // which was the same stale claim the page banner made: it named a formula
  // for a figure that is now the Controller of Budget's for all 47 counties.
  // A fallback cannot know which, so it names neither and says only that it
  // does not know. The API withholds the field only when it published no
  // budget at all, in which case there is no figure to source anyway.
  'county.overview.source_cob': {
    en: 'Source not reported for this period',
    sw: 'Chanzo hakijaripotiwa kwa kipindi hiki',
    plain: 'We could not tell you where this figure came from',
  },

  // Debt position card
  'county.overview.debt_position': { en: 'Debt Position', sw: 'Hali ya Deni', plain: 'What the County Owes' },
  'county.overview.debt_total': { en: 'Total debt', sw: 'Deni jumla', plain: 'Total owed' },
  'county.overview.debt_to_budget': { en: 'Debt-to-budget', sw: 'Deni-kwa-bajeti', plain: 'Debt vs. budget' },
  'county.overview.debt_pending': { en: 'Pending bills', sw: 'Ankara zilizokwama', plain: 'Unpaid bills' },
  // The day the pending-bills figure is a stock on, and what the report says
  // about it (#238). {table} and {amount} are filled in by
  // lib/counties/pendingBillsNotes.
  'county.overview.pending_as_at': {
    en: 'As at {date} · Controller of Budget, {table}',
    sw: 'Hadi {date} · Mdhibiti wa Bajeti, {table}',
    plain: 'Owed on {date}, as reported to the Controller of Budget ({table})',
  },
  'county.overview.pending_absent.not_reported': {
    en: 'Not reported to the Controller of Budget as at {date} ({table}).',
    sw: 'Haijaripotiwa kwa Mdhibiti wa Bajeti hadi {date} ({table}).',
    plain: 'This county did not tell the Controller of Budget what it owed on {date}.',
  },
  'county.overview.pending_absent.withheld': {
    en: 'Not shown: the Controller of Budget\'s row for this county ({table}, {date}) does not add up on its own terms.',
    sw: 'Haionyeshwi: safu ya Mdhibiti wa Bajeti kwa kaunti hii ({table}, {date}) haijumliki yenyewe.',
    plain: 'Not shown, because the Controller of Budget\'s own numbers for this county don\'t add up.',
  },
  'county.overview.pending_note.cob_marked_inconsistent': {
    en: 'The Controller of Budget marks this figure as inconsistent with the county\'s own ageing analysis of the same bills ({table}).',
    sw: 'Mdhibiti wa Bajeti anaonyesha kuwa takwimu hii haiwiani na uchambuzi wa kaunti yenyewe wa umri wa bili hizo hizo ({table}).',
    plain: 'The Controller of Budget says this county\'s numbers don\'t agree with each other.',
  },
  'county.overview.pending_note.assembly_not_printed': {
    en: 'County Executive only: the report prints no County Assembly figure for this county ({table}).',
    sw: 'Serikali ya Kaunti pekee: ripoti haionyeshi takwimu ya Bunge la Kaunti kwa kaunti hii ({table}).',
    plain: 'This covers the county government only. The county assembly\'s unpaid bills are not in the report.',
  },
  'county.overview.pending_note.chapter_table_differs': {
    en: 'The same report\'s county chapter prints {amount} ({chapter_table}); the figure shown is the one that adds up to the report\'s national total ({table}).',
    sw: 'Sura ya kaunti katika ripoti hiyo hiyo inaonyesha {amount} ({chapter_table}); takwimu inayoonyeshwa ni ile inayojumlika kuwa jumla ya kitaifa ya ripoti ({table}).',
    plain: 'The same report gives a different number, {amount}, further on. We show the one that adds up with the other counties.',
  },
  'county.overview.sustain.sustainable': { en: 'Sustainable', sw: 'Endelevu', plain: 'Healthy' },
  'county.overview.sustain.moderate': { en: 'Moderate Risk', sw: 'Hatari ya Wastani', plain: 'Medium Risk' },
  'county.overview.sustain.at_risk': { en: 'At Risk', sw: 'Katika Hatari', plain: 'At Risk' },
  'county.overview.sustain.unknown': {
    en: 'Not reported',
    sw: 'Haijaripotiwa',
    plain: 'No debt figure published',
  },

  // Audit snapshot banner
  'county.overview.audit_snapshot': { en: 'Audit Snapshot', sw: 'Muhtasari wa Ukaguzi', plain: 'Audit Snapshot' },
  'county.overview.sev_critical_lower': { en: 'critical', sw: 'muhimu sana', plain: 'serious' },
  'county.overview.sev_warning_lower': { en: 'warning', sw: 'onyo', plain: 'warning' },
  'county.overview.sev_info_lower': { en: 'info', sw: 'taarifa', plain: 'note' },
  'county.overview.total_amount_involved': { en: 'Total amount involved', sw: 'Kiasi jumla kinachohusika', plain: 'Total money involved' },

  // Missing funds banner

  // Overview profile KPIs
  'county.revenue.cash_receipts': {
    en: 'Own-source cash receipts',
    sw: 'Mapato ya ndani yaliyopokelewa',
    plain: 'Money the county received from its own sources',
  },
  'county.revenue.summary_actual_realised': {
    en: 'Summary table “Actual Realised”',
    sw: 'Jedwali la muhtasari “Actual Realised”',
    plain: 'Amount labelled “Actual Realised” in the summary table',
  },
  'county.revenue.amount': {
    en: '{label}: {amount}',
    sw: '{label}: {amount}',
    plain: '{label}: {amount}',
  },
  'county.revenue.summary_differs': {
    en: 'Summary table “Actual Realised”: {amount}; differs from cash receipts',
    sw: 'Jedwali la muhtasari “Actual Realised”: {amount}; hutofautiana na fedha zilizopokelewa',
    plain: 'The summary table reports {amount} as “Actual Realised”. This differs from the money received.',
  },
  'county.revenue.cash_and_opening_balance': {
    en: 'Cash receipts and opening balance',
    sw: 'Fedha zilizopokelewa na salio la mwanzo',
    plain: 'Money received plus the balance at the start',
  },
  'county.revenue.total_unavailable': {
    en: 'Total cash receipts unavailable.',
    sw: 'Jumla ya fedha zilizopokelewa haipatikani.',
    plain: 'The total money received is unavailable.',
  },
  'county.revenue.streams_conflict': {
    en: 'Cash receipt streams do not reconcile to the printed total.',
    sw: 'Vipengele vya fedha zilizopokelewa havilingani na jumla iliyochapishwa.',
    plain: 'The amounts received do not add up to the total in the report.',
  },
  'county.revenue.subtotals_ambiguous': {
    en: 'Cash receipt subtotals are ambiguous.',
    sw: 'Jumla ndogo za fedha zilizopokelewa haziko wazi.',
    plain: 'The report has conflicting subtotals for money received.',
  },
  'county.revenue.missing_cell': {
    en: 'A required cash receipt cell is missing.',
    sw: 'Kisanduku kinachohitajika cha fedha zilizopokelewa hakina taarifa.',
    plain: 'An amount needed to check the total is missing from the report.',
  },
  'county.revenue.no_reconciled_table': {
    en: 'No reconciled cash receipt table is available.',
    sw: 'Hakuna jedwali la fedha zilizopokelewa ambalo jumla zake zimethibitishwa.',
    plain: 'There is no table of money received with a total we can check.',
  },
  'county.revenue.refusal_source': {
    en: '{publisher}, PDF pages {pages}',
    sw: '{publisher}, kurasa za PDF {pages}',
    plain: '{publisher}, pages {pages} in the PDF',
  },
  'county.overview.kpi.total_revenue': { en: 'Total Revenue', sw: 'Mapato Jumla', plain: 'Total Money In' },
  'county.overview.kpi.local_prefix': { en: 'Local:', sw: 'Ya ndani:', plain: 'Local:' },
  'county.overview.kpi.census': { en: 'Census', sw: 'Sensa', plain: 'Census' },
  'county.overview.kpi.na': { en: 'N/A', sw: 'Haipo', plain: 'None' },
  'county.overview.key_challenges': { en: 'Key Challenges', sw: 'Changamoto Kuu', plain: 'Main Problems' },
  'county.overview.challenges_oag_note': {
    en: "The Auditor-General's own findings for this county, most serious first.",
    sw: 'Matokeo ya Mkaguzi Mkuu wa Hesabu kwa kaunti hii, mazito kwanza.',
    plain: "What the Auditor-General found in this county's own accounts.",
  },
  'county.overview.challenges_generic_note': { en: "Representative challenges common across many counties — not derived from this county's specific records.", sw: 'Changamoto za kawaida katika kaunti nyingi — si kutoka kwa rekodi mahususi za kaunti hii.', plain: 'Common problems in many counties — not specific to this one.' },

  // Stalled projects summary (overview)
  'county.overview.stalled_n': { en: 'Stalled Project', sw: 'Mradi Uliokwama', plain: 'Stuck Project' },
  'county.overview.stalled_n_plural': { en: 'Stalled Projects', sw: 'Miradi Iliyokwama', plain: 'Stuck Projects' },
  'county.overview.contracted_total': { en: 'Total contracted', sw: 'Jumla ya mikataba', plain: 'Total promised' },
  'county.overview.paid': { en: 'Paid', sw: 'Imelipwa', plain: 'Paid' },
  'county.overview.disbursed': { en: 'disbursed', sw: 'iliyotolewa', plain: 'paid out' },
  'county.overview.see_projects_tab': { en: 'See the Projects tab for full details.', sw: 'Tazama kichupo cha Miradi kwa maelezo kamili.', plain: 'Open the Projects tab for more.' },

  // Budget tab
  'county.budget.summary': { en: 'Budget Summary', sw: 'Muhtasari wa Bajeti', plain: 'Budget Summary' },
  'county.budget.total_allocated': { en: 'Total Allocated', sw: 'Jumla Iliyotengwa', plain: 'Total Planned' },
  'county.budget.total_spent': { en: 'Total Spent', sw: 'Jumla Iliyotumika', plain: 'Total Spent' },
  'county.budget.execution_suffix': { en: 'execution', sw: 'utekelezaji', plain: 'spent' },
  'county.budget.unavailable': { en: 'Unavailable', sw: 'Haipatikani', plain: 'Not available' },
  'county.budget.not_classified': { en: 'Not classified in source data', sw: 'Haijaainishwa katika data ya chanzo', plain: 'Not split in the source' },
  'county.budget.development_split': { en: 'Budget split', sw: 'Mgawanyo wa bajeti', plain: 'Budget split' },
  'county.budget.development_meter_label': { en: 'Development share of budget allocations', sw: 'Sehemu ya mgao wa bajeti kwa maendeleo', plain: 'Share of the budget allocated to development' },
  'county.budget.development_share': { en: '{value} for development', sw: '{value} kwa maendeleo', plain: '{value} for development' },
  'county.budget.development_reference': { en: '{value}% medium-term benchmark', sw: 'Kiwango cha {value}% cha muda wa kati', plain: '{value}% benchmark over several years' },
  'county.budget.development_period': { en: 'Budget allocations in {period} · report period {start} to {end}.', sw: 'Mgao wa bajeti wa {period} · kipindi cha ripoti kuanzia {start} hadi {end}.', plain: 'Budget amounts for {period} · the report covers {start} to {end}.' },
  'county.budget.development_legal_scope': { en: 'The Public Finance Management Act sets a minimum development allocation of {value}% over three to five years.', sw: 'Sheria ya Usimamizi wa Fedha za Umma inaweka mgao wa chini wa {value}% kwa maendeleo katika kipindi cha miaka mitatu hadi mitano.', plain: 'The law requires counties to set aside at least {value}% of their budgets for development over three to five years.' },
  'county.budget.development_receipt': { en: 'Development allocation source and rule', sw: 'Chanzo cha mgao wa maendeleo na sharti la kisheria', plain: 'Source and law for development allocations' },
  'county.budget.development_values': { en: 'Development {projects} and recurrent {operations} make up the total allocation of {total}.', sw: 'Maendeleo {projects} na matumizi ya kawaida {operations} yanaunda jumla ya mgao wa {total}.', plain: 'The total budget of {total} contains {projects} for development and {operations} for day-to-day costs.' },
  'county.budget.development_source_limits': { en: 'The figures are linked to the report. They await independent verification against the original.', sw: 'Takwimu zimeunganishwa na ripoti. Zinasubiri uthibitisho huru dhidi ya hati asili.', plain: 'The figures link to the report. Their exact values still need to be checked against it.' },
  'county.budget.development_act': { en: 'Public Finance Management Act, section 107(2)(b)', sw: 'Sheria ya Usimamizi wa Fedha za Umma, kifungu cha 107(2)(b)', plain: 'Public Finance Management Act, section 107(2)(b)' },
  'county.budget.development_missing': { en: 'Development share unavailable for this budget.', sw: 'Sehemu ya bajeti hii kwa maendeleo haipatikani.', plain: 'The development share of this budget is unavailable.' },

  // Sector spending section
  'county.budget.sector_spending': { en: 'Sector Spending', sw: 'Matumizi kwa Sekta', plain: 'Spending by Area' },
  'county.budget.sector_explore_hint': { en: 'Top {n} sectors by allocation and spending', sw: 'Sekta {n} kuu kwa mgao na matumizi', plain: 'Top {n} areas by planned and actual spending' },
  'county.budget.legend_allocated': { en: 'Allocated', sw: 'Iliyotengwa', plain: 'Planned' },
  'county.budget.legend_spent': { en: 'Spent', sw: 'Iliyotumika', plain: 'Spent' },
  'county.budget.top_10_sectors': { en: 'Top 10 Sectors', sw: 'Sekta 10 za Juu', plain: 'Top 10 Areas' },
  'county.budget.allocated_lower': { en: 'allocated', sw: 'iliyotengwa', plain: 'planned' },
  'county.budget.spent_lower': { en: 'spent', sw: 'iliyotumika', plain: 'spent' },
  'county.budget.of_top_10': { en: 'of top 10', sw: 'ya 10 za juu', plain: 'of top 10' },
  'county.budget.executed_suffix': { en: 'executed', sw: 'imetumika', plain: 'spent' },

  // Debt breakdown
  'county.budget.debt_breakdown': { en: 'Debt Breakdown', sw: 'Uchanganuzi wa Deni', plain: 'Debt Breakdown' },
  'county.budget.of_total_debt': { en: 'of total debt', sw: 'ya deni jumla', plain: 'of total debt' },
  'county.budget.total_debt_label': { en: 'Total Debt', sw: 'Deni Jumla', plain: 'Total Debt' },

  // Pending bills (budget tab)
  'county.budget.pending_bills_title': { en: 'Pending Bills', sw: 'Ankara Zilizokwama', plain: 'Unpaid Bills' },
  'county.budget.pending_as_at': { en: 'Reported pending bills as at {date} · {county}', sw: 'Ankara zilizokwama zilizoripotiwa kufikia {date} · {county}', plain: 'Unpaid bills reported for {date} · {county}' },
  'county.budget.pending_invalid_date': { en: 'This link contains an invalid reporting date. Open the county page again to choose a reporting period.', sw: 'Kiungo hiki kina tarehe batili ya ripoti. Fungua tena ukurasa wa kaunti uchague kipindi cha ripoti.', plain: 'This link has an invalid date. Open the county page again to choose a reporting period.' },
  'county.budget.pending_loading_period': { en: 'Loading this reporting period…', sw: 'Inapakia kipindi hiki cha ripoti…', plain: 'Loading figures for this date…' },
  'county.budget.pending_load_error': { en: 'Pending bills could not be loaded.', sw: 'Ankara zilizokwama hazikuweza kupakiwa.', plain: 'Unpaid bills could not be loaded.' },
  'county.budget.pending_retry': { en: 'Try again', sw: 'Jaribu tena', plain: 'Try again' },
  'county.budget.pending_date_unavailable': { en: 'No published pending-bills figure is available for this county on {date}. The latest figure has not been substituted.', sw: 'Hakuna kiasi kilichochapishwa cha ankara zilizokwama kwa kaunti hii tarehe {date}. Kiasi cha hivi karibuni hakijatumika badala yake.', plain: 'No published unpaid-bills figure is available for this county on {date}. A newer figure has not been used in its place.' },
  'county.budget.pending_treasury_title': {
    en: 'Historical pending bills from Nandi County Treasury',
    sw: 'Ankara zilizokwama za kipindi kilichopita kutoka Hazina ya Kaunti ya Nandi',
    plain: 'Past unpaid bills reported by Nandi County Treasury',
  },
  'county.budget.pending_treasury_date': {
    en: 'Outstanding trade payables at {date}',
    sw: 'Madeni ya biashara ambayo hayajalipwa kufikia {date}',
    plain: 'Unpaid trade bills on {date}',
  },
  'county.budget.pending_treasury_assembly': {
    en: 'The report states that the County Assembly owed {amount}.',
    sw: 'Ripoti inasema kuwa Bunge la Kaunti lilikuwa na deni la {amount}.',
    plain: 'The report says the County Assembly owed {amount}.',
  },
  'county.budget.pending_treasury_components': {
    en: 'The printed breakdown does not add up to the published total.',
    sw: 'Jumla ya vipengele vilivyochapishwa hailingani na jumla iliyotajwa.',
    plain: 'The separate amounts in the report do not add up to its total.',
  },
  'county.budget.pending_treasury_aging': {
    en: 'The age breakdown is unavailable because the table repeats the opening balance.',
    sw: 'Mgawanyo wa muda ambao ankara zimekaa bila kulipwa haupatikani kwa sababu jedwali linarudia salio la mwanzo.',
    plain: 'The report repeats an earlier balance in the table, so it cannot show how long these bills were unpaid.',
  },
  'county.budget.pending_treasury_comparable_unavailable': {
    en: 'No comparable Controller of Budget figure is available for this date.',
    sw: 'Hakuna takwimu inayoweza kulinganishwa kutoka kwa Mdhibiti wa Bajeti kwa tarehe hii.',
    plain: 'There is no figure from the Controller of Budget to compare for this date.',
  },
  'county.budget.pending_source': { en: 'Source: {publisher}.', sw: 'Chanzo: {publisher}.', plain: 'Source: {publisher}.' },
  'county.budget.pending_publisher_unknown': { en: 'Publisher unavailable', sw: 'Mchapishaji hapatikani', plain: 'Publisher unavailable' },
  'county.budget.pending_original_report': { en: 'Read the original report', sw: 'Soma ripoti asili', plain: 'Read the original report' },
  'county.budget.pending_by_type': { en: 'By Type', sw: 'Kwa Aina', plain: 'By Type' },
  'county.budget.pending_aging': { en: 'Aging', sw: 'Umri wa Deni', plain: 'How old' },
  'county.budget.pending_fallback': { en: 'This county has {amount} in pending bills. Detailed breakdown data will be available once the county reports are processed.', sw: 'Kaunti hii ina {amount} katika ankara zilizokwama. Maelezo zaidi yatapatikana mara tu ripoti zitakapochakatwa.', plain: 'This county has {amount} in unpaid bills. More details will show once the reports are processed.' },

  // Audit tab
  'county.audit.intro_title': { en: 'What are audit findings?', sw: 'Matokeo ya ukaguzi ni nini?', plain: 'What are audit findings?' },
  'county.audit.amount_coverage': {
    en: 'From {count} of {total} published findings',
    sw: 'Kutoka matokeo {count} kati ya {total} yaliyochapishwa',
    plain: 'From {count} of {total} published findings',
  },
  'county.audit.intro_body': {
    en: 'The Office of the Auditor-General checks how your county spends public money and reports problems as audit findings. The total adds up the amounts recorded for the published findings below. The findings do not tell us whether a problem has since been resolved.',
    sw: 'Ofisi ya Mkaguzi Mkuu hukagua matumizi ya pesa za umma katika kaunti na kuripoti matatizo kama matokeo ya ukaguzi. Jumla inajumuisha kiasi kilichorekodiwa katika matokeo yaliyochapishwa hapa chini. Matokeo haya hayaelezi ikiwa tatizo limetatuliwa tangu wakati huo.',
    plain: 'The Auditor-General checks how your county spends public money. The total adds up the amounts recorded for the findings below. The findings do not tell us whether a problem has been fixed.',
  },
  'county.audit.no_published_findings': { en: 'No published audit findings are available for this county.', sw: 'Hakuna matokeo ya ukaguzi yaliyochapishwa yanayopatikana kwa kaunti hii.', plain: 'No published audit findings are available for this county.' },
  'county.audit.count_unavailable': { en: 'Count unavailable', sw: 'Idadi haipatikani', plain: 'Count unavailable' },
  'county.audit.amount_unavailable': { en: 'Amount unavailable', sw: 'Kiasi hakipatikani', plain: 'Amount unavailable' },
  'county.audit.status_unavailable': { en: 'Status unavailable', sw: 'Hali haipatikani', plain: 'Status unavailable' },
  'county.audit.kpi_total_findings': { en: 'Total Findings', sw: 'Jumla ya Matokeo', plain: 'Total Findings' },
  'county.audit.kpi_money_questioned': { en: 'Amounts stated in findings', sw: 'Kiasi kilichotajwa katika matokeo', plain: 'Amounts in findings' },
  'county.audit.kpi_critical_issues': { en: 'Critical Issues', sw: 'Matatizo Muhimu Sana', plain: 'Serious Issues' },
  'county.audit.kpi_resolved': { en: 'Resolved', sw: 'Yaliyoshughulikiwa', plain: 'Fixed' },
  'county.audit.findings_by_category': { en: 'Findings by category', sw: 'Matokeo kwa kategoria', plain: 'Findings by type' },
  'county.audit.cat.financial_irregularity': { en: 'Financial irregularity', sw: 'Ukiukaji wa kifedha', plain: 'Rule-breaking with money' },
  'county.audit.cat.asset_management': { en: 'Asset management', sw: 'Usimamizi wa mali', plain: 'Property management' },
  'county.audit.cat.missing_funds': { en: 'Missing / unaccounted funds', sw: 'Pesa zilizopotea / zisizohesabika', plain: 'Missing money' },
  'county.audit.cat.procurement': { en: 'Procurement issues', sw: 'Matatizo ya manunuzi', plain: 'Buying problems' },
  'county.audit.cat.payroll': { en: 'Payroll issues', sw: 'Matatizo ya mishahara', plain: 'Payroll problems' },
  'county.audit.cat.revenue_collection': { en: 'Revenue collection', sw: 'Ukusanyaji wa mapato', plain: 'Tax collection' },
  'county.audit.cat.other': { en: 'Other', sw: 'Nyingine', plain: 'Other' },
  'county.audit.finding_singular': { en: 'finding', sw: 'matokeo', plain: 'finding' },
  'county.audit.finding_plural': { en: 'findings', sw: 'matokeo', plain: 'findings' },
  'county.audit.show_all_categories': { en: 'Show all categories', sw: 'Onyesha kategoria zote', plain: 'Show all types' },
  'county.audit.status.under_review': { en: 'Under review', sw: 'Inachunguzwa', plain: 'Being checked' },
  'county.audit.status.escalated': { en: 'Escalated', sw: 'Imepandishwa', plain: 'Raised higher' },
  'county.audit.status.resolved': { en: 'Resolved', sw: 'Imeshughulikiwa', plain: 'Fixed' },
  'county.audit.status.pending': { en: 'Pending', sw: 'Inasubiri', plain: 'Waiting' },
  'county.audit.status.open': { en: 'Open', sw: 'Imefunguliwa', plain: 'Open' },
  'county.audit.all_findings_title': { en: 'All audit findings', sw: 'Matokeo yote ya ukaguzi', plain: 'All audit findings' },
  'county.audit.open_all_findings': { en: 'Open all findings for this county', sw: 'Fungua matokeo yote ya ukaguzi wa kaunti hii', plain: 'Open all findings for this county' },
  'county.audit.category_findings_title': { en: '{category} findings', sw: 'Matokeo ya kategoria ya {category}', plain: '{category} findings' },
  'county.audit.showing_of': { en: 'Showing {shown} of {total} findings', sw: 'Inaonyesha matokeo {shown} kati ya {total}', plain: 'Showing {shown} of {total} findings' },
  'county.audit.showing_one': { en: 'Showing {shown} of {total} finding', sw: 'Inaonyesha tokeo {shown} kati ya {total}', plain: 'Showing {shown} of {total} finding' },
  'county.audit.show_more': { en: 'Show {count} more', sw: 'Onyesha mengine {count}', plain: 'Show {count} more' },
  'county.audit.finding_heading': { en: 'Audit finding', sw: 'Tokeo la ukaguzi', plain: 'Audit finding' },
  'county.audit.institution_unavailable': { en: 'Audited institution not identified', sw: 'Taasisi iliyokaguliwa haikutambuliwa', plain: 'The audited institution is unknown' },
  'county.audit.source_page': { en: 'Source report, {page}', sw: 'Ripoti chanzo, {page}', plain: 'Source report, {page}' },
  'county.audit.source_report': { en: 'Source report', sw: 'Ripoti chanzo', plain: 'Source report' },
  'county.audit.serious_label': { en: 'Serious', sw: 'Mazito', plain: 'Serious' },
  'county.audit.unaccounted_label': { en: 'Unaccounted for / loss', sw: 'Haijahesabiwa / hasara', plain: 'Unaccounted for / loss' },
  'county.audit.read_words': { en: 'Read the Auditor’s words', sw: 'Soma maneno ya Mkaguzi', plain: 'Read the Auditor’s words' },
  'county.audit.what_means': { en: 'What does this mean?', sw: 'Hii inamaanisha nini?', plain: 'What does this mean?' },
  'county.audit.recommendation': { en: 'Auditor\u2019s recommendation', sw: 'Pendekezo la Mkaguzi', plain: 'What the Auditor recommends' },
  'county.audit.fy_prefix': { en: 'FY', sw: 'MF', plain: 'FY' },
  'county.audit.ref_prefix': { en: 'Ref:', sw: 'Rejea:', plain: 'Ref:' },

  // Explain blocks (status)
  'county.audit.status_explain.resolved': { en: '✅ This issue has been addressed by the county government.', sw: '✅ Suala hili limeshughulikiwa na serikali ya kaunti.', plain: '✅ The county fixed this.' },
  'county.audit.status_explain.escalated': { en: '⚠️ This issue has been escalated for further investigation or action.', sw: '⚠️ Suala hili limepandishwa kwa uchunguzi au hatua zaidi.', plain: '⚠️ This was sent up for more investigation.' },
  'county.audit.status_explain.under_review': { en: '🔍 This issue is currently being reviewed by the relevant authorities.', sw: '🔍 Suala hili linachunguzwa na mamlaka husika.', plain: '🔍 The authorities are looking into this.' },
  'county.audit.status_explain.pending': { en: '⏳ This issue is awaiting action from the county government.', sw: '⏳ Suala hili linasubiri hatua kutoka kwa serikali ya kaunti.', plain: '⏳ Waiting for the county to act.' },
  'county.audit.status_explain.default': { en: '📋 Status of this issue is being tracked.', sw: '📋 Hali ya suala hili inafuatiliwa.', plain: '📋 This is being tracked.' },

  // What-it-means explanations by category
  'county.audit.explain.missing_funds': { en: 'The auditors found KES {amount} that the county government cannot explain where it went. This money was meant for public services.', sw: 'Wakaguzi walipata KES {amount} ambazo serikali ya kaunti haiwezi kueleza zilikoenda. Pesa hizi zilikusudiwa huduma za umma.', plain: 'The auditors found KES {amount} the county cannot explain. This money was for public services.' },
  'county.audit.explain.financial_irregularity': { en: 'The county spent KES {amount} without proper documentation or following financial rules. This makes it impossible to verify the money was used correctly.', sw: 'Kaunti ilitumia KES {amount} bila nyaraka sahihi au kufuata sheria za kifedha. Hii inafanya isiwezekane kuthibitisha pesa zilitumika vizuri.', plain: 'The county spent KES {amount} without proper paperwork or following the rules. We can\u2019t tell if it was spent properly.' },
  'county.audit.explain.asset_management': { en: 'County assets worth KES {amount} are not being properly tracked, insured, or maintained — putting public property at risk.', sw: 'Mali za kaunti zenye thamani ya KES {amount} hazitunzwi, hazijabima, au hazitunzwi vizuri — zikiiweka mali ya umma katika hatari.', plain: 'County property worth KES {amount} is not tracked, insured, or cared for — putting it at risk.' },
  'county.audit.explain.procurement': { en: 'KES {amount} were spent on purchases that didn\u2019t follow proper procurement rules — potentially meaning taxpayers didn\u2019t get value for money.', sw: 'KES {amount} zilitumika kwa manunuzi yasiyofuata sheria za manunuzi — kumaanisha walipa kodi hawakupata thamani.', plain: 'KES {amount} was spent on buying things without following the rules — taxpayers may not have gotten a fair deal.' },
  'county.audit.explain.payroll': { en: 'There are irregularities in how county staff are paid, involving KES {amount}. This could mean ghost workers or unauthorized payments.', sw: 'Kuna makosa katika jinsi wafanyakazi wa kaunti wanavyolipwa, yanayohusisha KES {amount}. Inaweza kumaanisha wafanyakazi wa uongo au malipo yasiyoidhinishwa.', plain: 'Staff pay has problems, involving KES {amount}. It could mean fake workers or unapproved payments.' },
  'county.audit.explain.default': { en: 'The auditors flagged an issue with how public money was managed{amount_clause}. This requires attention to ensure taxpayer money is protected.', sw: 'Wakaguzi waligundua tatizo na jinsi pesa za umma zilivyosimamiwa{amount_clause}. Hii inahitaji umakini ili kulinda pesa za walipa kodi.', plain: 'The auditors flagged how public money was handled{amount_clause}. This needs attention to protect taxpayer money.' },
  'county.audit.explain.amount_clause': { en: ', involving KES {amount}', sw: ', inayohusisha KES {amount}', plain: ', involving KES {amount}' },
  'county.audit.explain.undisclosed_amount': { en: 'an undisclosed amount', sw: 'kiasi kisichojulikana', plain: 'an undisclosed amount' },
  'county.audit.explain.undisclosed_value': { en: 'an undisclosed value', sw: 'thamani isiyojulikana', plain: 'an undisclosed value' },
  'county.audit.explain.amount_fallback': { en: 'an amount', sw: 'kiasi', plain: 'an amount' },
  'county.audit.explain.funds_fallback': { en: 'Funds', sw: 'Pesa', plain: 'Money' },
  'county.audit.explain.undisclosed_amounts': { en: 'undisclosed amounts', sw: 'viwango visivyojulikana', plain: 'undisclosed amounts' },

  // Projects tab
  'county.projects.none_title': { en: 'No stalled or significantly delayed projects', sw: 'Hakuna miradi iliyokwama au kuchelewa kwa kiasi kikubwa', plain: 'No stuck or very late projects' },
  'county.projects.none_body': { en: 'All audited development projects are progressing within acceptable parameters.', sw: 'Miradi yote ya maendeleo iliyokaguliwa inaendelea ndani ya viwango vinavyokubalika.', plain: 'All checked projects are moving along fine.' },
  'county.projects.kpi_stalled': { en: 'Stalled / Delayed', sw: 'Iliyokwama / Iliyochelewa', plain: 'Stuck / Late' },
  'county.projects.kpi_contracted': { en: 'Contracted Value', sw: 'Thamani ya Mkataba', plain: 'Promised Value' },
  'county.projects.kpi_paid': { en: 'Already Paid', sw: 'Tayari Imelipwa', plain: 'Already Paid' },
  'county.projects.disbursed_suffix': { en: 'disbursed', sw: 'iliyotolewa', plain: 'paid out' },
  'county.projects.status_stalled': { en: 'Stalled', sw: 'Imekwama', plain: 'Stuck' },
  'county.projects.status_delayed': { en: 'Delayed', sw: 'Imechelewa', plain: 'Late' },
  'county.projects.complete_suffix': { en: 'complete', sw: 'imekamilika', plain: 'done' },
  'county.projects.started': { en: 'Started', sw: 'Ilianza', plain: 'Started' },
  'county.projects.expected': { en: 'Expected', sw: 'Inatarajiwa', plain: 'Expected' },

  // Accountability tab
  'county.acct.failed_load': { en: 'Failed to load accountability data', sw: 'Imeshindwa kupakia data ya uwajibikaji', plain: 'Could not load accountability data' },
  'county.acct.grade_label': { en: 'Accountability Grade', sw: 'Alama ya Uwajibikaji', plain: 'Accountability Grade' },
  'county.acct.grade_excellent': { en: 'Excellent', sw: 'Bora Sana', plain: 'Excellent' },
  'county.acct.grade_good': { en: 'Good', sw: 'Nzuri', plain: 'Good' },
  'county.acct.grade_fair': { en: 'Fair', sw: 'Wastani', plain: 'OK' },
  'county.acct.grade_needs_improvement': { en: 'Needs Improvement', sw: 'Inahitaji Kuboreshwa', plain: 'Needs Work' },
  'county.acct.grade_poor': { en: 'Poor', sw: 'Mbaya', plain: 'Poor' },
  // An ungraded county is NOT a C. Added after review on PR #135: the card
  // fell back to the C style and rendered "Fair" for a county whose findings
  // were all withheld for lack of a source document.
  'county.acct.grade_ungraded': { en: 'Not yet assessed', sw: 'Haijatathminiwa bado', plain: 'Not graded yet' },
  'county.acct.grade_ungraded_description': {
    en: 'No grade can be given yet: this county has no findings that trace to a source document a reader can open. An absent grade is not a low grade.',
    sw: 'Hakuna alama bado: kaunti hii haina matokeo yanayothibitishwa na hati chanzo. Kukosa alama si alama mbaya.',
    plain: 'We cannot grade this county yet — none of its findings link to a document you can open. No grade does not mean a bad grade.',
  },
  'county.acct.grade_description': {
    en: 'Scored out of 100 using audit opinions, the number and severity of findings, recurring issues, flagged spending, and the share of the budget spent. Grade bands: A ≥ 85, B ≥ 70, C ≥ 55, D ≥ 40, else F.',
    sw: 'Alama kati ya 100 inategemea maoni ya ukaguzi, idadi na uzito wa matokeo, masuala yanayojirudia, matumizi yaliyoibuliwa kwenye ukaguzi, na sehemu ya bajeti iliyotumika. Madaraja: A ≥ 85, B ≥ 70, C ≥ 55, D ≥ 40, vinginevyo F.',
    plain: 'The score is out of 100. It uses the auditor’s opinion, how many findings there were and how serious they were, repeat problems, flagged money, and how much of the budget was spent. Grades: A ≥ 85, B ≥ 70, C ≥ 55, D ≥ 40, else F.',
  },
  'county.acct.how_calculated': { en: 'How this grade was calculated', sw: 'Jinsi alama hii ilihesabiwa', plain: 'How this grade was figured out' },
  'county.acct.how_calc_intro': { en: 'The score starts at 100. The factors below explain each deduction.', sw: 'Alama huanzia 100. Sababu zilizo hapa chini zinaeleza kila punguzo la pointi.', plain: 'The score starts at 100. Each row explains why points were taken away.' },
  'county.acct.score_label': { en: 'Score', sw: 'Alama', plain: 'Score' },
  'county.acct.no_penalties': { en: 'No deductions based on the published evidence.', sw: 'Hakuna pointi zilizopunguzwa kulingana na ushahidi uliochapishwa.', plain: 'The published records did not lower this score.' },
  'county.acct.calc_footnote': { en: 'Resolution status: not applied. The audit records used here do not say which findings have been resolved.', sw: 'Hali ya utatuzi haikujumuishwa katika alama. Rekodi za ukaguzi zilizotumika hapa hazionyeshi ni matokeo gani yaliyotatuliwa.', plain: 'The score does not count unresolved findings. These audit records do not tell us which problems were fixed.' },
  'county.acct.pt_suffix': { en: 'pt', sw: 'pt', plain: 'pt' },
  'county.acct.impact_positive': { en: 'Positive', sw: 'Chanya', plain: 'Good' },
  'county.acct.impact_minor': { en: 'Minor', sw: 'Ndogo', plain: 'Small' },
  'county.acct.impact_moderate': { en: 'Moderate', sw: 'Wastani', plain: 'Medium' },
  'county.acct.impact_major': { en: 'Major', sw: 'Kubwa', plain: 'Big' },

  // Accountability key metrics
  'county.acct.kpi.total_flagged': { en: 'Total Flagged', sw: 'Jumla Iliyogunduliwa', plain: 'Total Flagged' },
  'county.acct.kpi.period_budget_share': {
    en: '{period} findings: {share} of the {budget} allocation for that period',
    sw: 'Matokeo ya {period}: {share} ya mgao wa {budget} kwa kipindi hicho',
    plain: '{period} findings: {share} of the {budget} planned for that period',
  },
  'county.acct.kpi.findings_withheld': {
    en: 'Some findings did not meet publication requirements',
    sw: 'Baadhi ya matokeo hayakutimiza masharti ya kuchapishwa',
    plain: 'Some findings did not meet the rules for publication',
  },
  'county.acct.kpi.audit_findings': { en: 'Audit Findings', sw: 'Matokeo ya Ukaguzi', plain: 'Audit Findings' },
  'county.acct.kpi.critical_lower': { en: 'critical', sw: 'muhimu', plain: 'serious' },
  'county.acct.kpi.warning_lower': { en: 'warning', sw: 'onyo', plain: 'warning' },
  'county.acct.kpi.unresolved': { en: 'Unresolved', sw: 'Hazijashughulikiwa', plain: 'Not Fixed' },
  'county.acct.kpi.recurring': { en: 'recurring', sw: 'zinazojirudia', plain: 'repeat' },
  'county.acct.kpi.absorption_rate': { en: 'Absorption Rate', sw: 'Kiwango cha Matumizi', plain: 'Spending Rate' },
  'county.acct.kpi.absorption_sub': { en: 'Spent / allocated', sw: 'Iliyotumika / iliyotengwa', plain: 'Spent / planned' },

  // Opinion history table
  'county.acct.opinion_history': { en: 'Audit Opinion History', sw: 'Historia ya Maoni ya Ukaguzi', plain: 'Past Audit Results' },
  'county.acct.table.year': { en: 'Year', sw: 'Mwaka', plain: 'Year' },
  'county.acct.table.opinion': { en: 'Opinion', sw: 'Maoni', plain: 'Result' },
  'county.acct.opinion.unqualified': { en: 'Unqualified', sw: 'Safi', plain: 'Clean' },
  'county.acct.opinion.qualified': { en: 'Qualified', sw: 'Qualified opinion', plain: 'Opinion with specific exceptions' },
  'county.acct.opinion.adverse': { en: 'Adverse', sw: 'Adverse opinion', plain: 'Accounts materially misstated' },
  'county.acct.opinion.disclaimer': { en: 'Disclaimer', sw: 'Kanusho', plain: 'Insufficient evidence for an opinion' },

  // Peer comparison
  'county.acct.peer.title': { en: 'Peer Comparison', sw: 'Ulinganisho wa Wenzao', plain: 'Compared to Similar Counties' },
  'county.acct.peer.vs_region': { en: 'vs {region} Average', sw: 'dhidi ya Wastani wa {region}', plain: 'vs {region} Average' },
  'county.acct.peer.vs_bracket': { en: 'vs {bracket} Average', sw: 'dhidi ya Wastani wa {bracket}', plain: 'vs {bracket} Average' },
  'county.acct.peer.above': { en: 'Above peer average', sw: 'Juu ya wastani wa wenzao', plain: 'Above average' },
  'county.acct.peer.below': { en: 'Below peer average', sw: 'Chini ya wastani wa wenzao', plain: 'Below average' },
  'county.acct.peer.above_bracket': { en: 'Above bracket average', sw: 'Juu ya wastani wa kundi', plain: 'Above group average' },
  'county.acct.peer.below_bracket': { en: 'Below bracket average', sw: 'Chini ya wastani wa kundi', plain: 'Below group average' },
  'county.acct.peer.this_county': { en: 'This county', sw: 'Kaunti hii', plain: 'This county' },
  'county.acct.peer.region_avg': { en: 'Region avg', sw: 'Wastani wa eneo', plain: 'Region average' },
  'county.acct.peer.region_avg_grade': { en: 'Region avg grade', sw: 'Alama ya wastani ya eneo', plain: 'Region average grade' },
  'county.acct.peer.bracket_avg': { en: 'Bracket avg', sw: 'Wastani wa kundi', plain: 'Group average' },
  'county.acct.peer.region_fallback': { en: 'Region', sw: 'Eneo', plain: 'Region' },
  'county.acct.peer.bracket_fallback': { en: 'Population Bracket', sw: 'Kundi la Idadi ya Watu', plain: 'Population Group' },
  'county.acct.peer.footer_note': { en: 'Higher flagged amounts indicate more audit issues. Lower is better.', sw: 'Kiasi kikubwa kilichogunduliwa kinaashiria matatizo zaidi ya ukaguzi. Chini ni bora.', plain: 'Bigger flagged amounts mean more audit problems. Lower is better.' },

  // Follow the money tab
  'county.money.header_prefix': { en: 'Follow the Money', sw: 'Fuatilia Pesa', plain: 'Follow the Money' },
  'county.money.subtitle': { en: 'Trace how public funds flow from allocation to expenditure', sw: 'Fuatilia jinsi pesa za umma zinavyosafiri kutoka zilivyotengwa hadi zilivyotumika', plain: 'See how public money moves from planned to spent' },
  'county.money.loading_years': { en: 'Loading reporting periods...', sw: 'Inapakia vipindi vya ripoti...', plain: 'Loading reporting periods...' },
  'county.money.years_error': { en: 'Could not load reporting periods. Try again to choose a period.', sw: 'Imeshindikana kupakia vipindi vya ripoti. Jaribu tena ili uchague kipindi.', plain: 'We could not load reporting periods. Try again to choose a period.' },
  'county.money.years_unavailable': { en: 'No reporting periods are available for money flow.', sw: 'Hakuna vipindi vya ripoti vinavyopatikana kwa mtiririko wa pesa.', plain: 'No reporting periods are available for money flow.' },
  'county.money.loading_read': { en: 'Tracing the money...', sw: 'Inafuatilia pesa...', plain: 'Loading money flow...' },
  'county.money.read_error': { en: 'Could not load money flow for this period. Try again.', sw: 'Imeshindikana kupakia mtiririko wa pesa kwa kipindi hiki. Jaribu tena.', plain: 'We could not load money flow for this period. Try again.' },
  'county.money.empty': { en: 'No money flow data available for this period.', sw: 'Hakuna data ya mtiririko wa pesa inayopatikana kwa kipindi hiki.', plain: 'No money flow data is available for this period.' },
  'county.money.retry': { en: 'Try again', sw: 'Jaribu tena', plain: 'Try again' },
  'county.tab.load_error': { en: 'Could not load this section.', sw: 'Imeshindikana kupakia sehemu hii.', plain: 'We could not open this section.' },
  'county.tab.reload': { en: 'Reload section', sw: 'Pakia sehemu tena', plain: 'Reload section' },

  // Sources footer
  'county.sources.prefix': { en: 'Sources:', sw: 'Vyanzo:', plain: 'Sources:' },
  'county.sources.budget': { en: 'Budget', sw: 'Bajeti', plain: 'Budget' },
  'county.sources.audit': { en: 'Audit', sw: 'Ukaguzi', plain: 'Audit' },
  'county.sources.debt': { en: 'Debt', sw: 'Deni', plain: 'Debt' },
  'county.sources.population': { en: 'Population', sw: 'Idadi ya Watu', plain: 'People' },

  // Active contextual glossary terms. Swahili drafts await competent review (#307).
  'glossary.debt_to_gdp.title': {
    en: "Debt-to-GDP Ratio",
    sw: "Uwiano wa Deni kwa Pato la Taifa",
    plain: "Debt compared with the economy",
  },
  'glossary.debt_to_gdp.body': {
    en: "Debt as a percentage of annual economic output (GDP), using the debt measure and period stated beside the figure. Nominal debt and present-value debt are different measures; compare ratios or benchmarks only on the same basis. A higher ratio alone does not establish debt distress.",
    sw: "Deni kama asilimia ya pato la uchumi kwa mwaka (GDP), kwa kipimo cha deni na kipindi kilichoelezwa karibu na takwimu. Deni la thamani ya kawaida na deni la thamani ya sasa ni vipimo tofauti; linganisha uwiano au viwango vya marejeo kwa msingi mmoja. Uwiano mkubwa pekee hauthibitishi matatizo ya ulipaji wa deni.",
    plain: "Debt compared with what the economy produces in a year. Check the date and how debt was measured. The amount owed today and the present value of future payments are different, so comparisons need the same measure. This ratio alone cannot tell us whether debts can be paid.",
  },
  'glossary.external_debt.title': {
    en: "External Debt",
    sw: "Deni la Nje",
    plain: "Debt to lenders abroad",
  },
  'glossary.external_debt.body': {
    en: "Government debt classified as external in the cited source, including international organisations, other governments and private lenders abroad. It is often in foreign currencies, but currency alone does not determine the classification. Read the source date and coverage before comparing totals.",
    sw: "Deni la serikali lililoainishwa kuwa la nje katika chanzo kilichotajwa, likijumuisha mashirika ya kimataifa, serikali nyingine na wakopeshaji binafsi wa nje. Mara nyingi ni la sarafu za kigeni, lakini sarafu pekee haiamui uainishaji. Angalia tarehe na wigo wa chanzo kabla ya kulinganisha jumla.",
    plain: "Money the government owes to lenders abroad, as grouped by the source. This can include international bodies, other governments and private lenders. It is often owed in foreign currencies. Check the date and what the source covers before comparing amounts.",
  },
  'glossary.domestic_debt.title': {
    en: "Domestic Debt",
    sw: "Deni la Ndani",
    plain: "Debt to lenders in Kenya",
  },
  'glossary.domestic_debt.body': {
    en: "Government debt classified as domestic in the cited source, mainly Treasury bonds and bills held through the domestic market. It is generally reported in Kenyan shillings. Use the stated source date and coverage; a partial register is not necessarily the full national debt stock.",
    sw: "Deni la serikali lililoainishwa kuwa la ndani katika chanzo kilichotajwa, hasa hati fungani na hati za muda mfupi za Hazina katika soko la ndani. Kwa kawaida huripotiwa kwa shilingi za Kenya. Tumia tarehe na wigo wa chanzo; rejista yenye sehemu ya taarifa si lazima iwe jumla ya deni la taifa.",
    plain: "Money the government borrows in Kenya, mainly through Treasury bonds and bills. Amounts are usually shown in Kenyan shillings. Check the date and what is included: a list covering only some debt is not the whole national total.",
  },
  'glossary.pending_bills.title': {
    en: "Pending Bills",
    sw: "Bili Ambazo Hazijalipwa",
    plain: "Unpaid bills",
  },
  'glossary.pending_bills.body': {
    en: "Unpaid amounts reported as pending bills at a stated date. These are separate from borrowed debt and may include claims still subject to verification or dispute. Check the source, institution, reporting date and notes. Missing information is not zero, and snapshots from different dates must not be added together.",
    sw: "Kiasi ambacho hakijalipwa na kimeripotiwa kama bili ambazo hazijalipwa hadi tarehe iliyotajwa. Hizi ni tofauti na deni la mikopo na zinaweza kujumuisha madai yanayosubiri uhakiki au yenye mgogoro. Angalia chanzo, taasisi, tarehe ya ripoti na maelezo. Taarifa kutopatikana si sawa na sifuri; usijumlishe takwimu za tarehe tofauti.",
    plain: "Bills reported as unpaid on a given date. They are separate from money borrowed. Some claims may still need checks or be disputed. Check who reported them, the date and any notes. Missing information is not zero. Do not add figures from different dates as if they were separate bills.",
  },
  'glossary.budget_execution.title': {
    en: "Budget Execution Rate",
    sw: "Kiwango cha Matumizi ya Bajeti",
    plain: "Share of the budget spent",
  },
  'glossary.budget_execution.body': {
    en: "Reported spending divided by the approved budget for the same institution and reporting period. If KES 7 billion is spent from a KES 10 billion budget, the rate is 70%. A low rate alone does not prove corruption; delays, funding shortfalls or incomplete reporting may affect it. Missing figures are not zero.",
    sw: "Matumizi yaliyoripotiwa yakigawanywa kwa bajeti iliyoidhinishwa kwa taasisi na kipindi kimoja cha ripoti. Matumizi ya KES bilioni 7 kutoka bajeti ya KES bilioni 10 ni 70%. Kiwango cha chini pekee hakithibitishi ufisadi; ucheleweshaji, upungufu wa fedha au taarifa zisizokamilika vinaweza kukiathiri. Takwimu kukosekana si sifuri.",
    plain: "How much of the approved budget was spent by the same body in the same period. Spending KES 7 billion from a KES 10 billion budget means 70%. A low rate does not by itself prove corruption. Delays, less funding or missing reports can affect it. Missing figures are not zero.",
  },
  'glossary.audit_clean.title': {
    en: "Clean Audit Opinion",
    sw: "Maoni ya Ukaguzi Yasiyo na Masharti",
    plain: "Clean audit opinion",
  },
  'glossary.audit_clean.body': {
    en: "An unqualified or unmodified opinion concerns the financial statements of the audited institution and period: they are fairly presented in all material respects under the applicable reporting framework. It is not a guarantee that every transaction was lawful or that no fraud, theft or loss occurred. Findings and compliance conclusions must be read separately.",
    sw: "Maoni ya ukaguzi yasiyo na masharti yanahusu taarifa za fedha za taasisi na kipindi kilichokaguliwa: zimewasilishwa kwa usahihi katika mambo yote muhimu kwa mfumo husika wa utoaji taarifa. Si hakikisho kwamba kila muamala ulikuwa halali au kwamba hakukuwa na udanganyifu, wizi au upotevu. Hoja za ukaguzi na hitimisho kuhusu uzingatiaji wa sheria zisomwe kando.",
    plain: "A clean opinion means the audited accounts fairly show the finances of that body for that period, allowing for what matters to the accounts. It does not promise that every payment followed the law or that there was no fraud, theft or loss. Read the findings and checks on legal compliance too.",
  },
  'glossary.outstanding.title': {
    en: "Outstanding Balance",
    sw: "Salio la Deni",
    plain: "Amount still owed",
  },
  'glossary.outstanding.body': {
    en: "The amount still owed at the source reporting date, on the basis used by that source. A register line may combine debt for a creditor or instrument type rather than represent one loan agreement. Missing balances or incomplete coverage are not zero debt.",
    sw: "Kiasi ambacho bado kinadaiwa hadi tarehe ya ripoti, kwa msingi unaotumiwa na chanzo hicho. Mstari wa rejista unaweza kuunganisha deni la wadai au aina ya hati badala ya kuwa mkataba mmoja wa mkopo. Salio kukosekana au taarifa kutokamilika si deni la sifuri.",
    plain: "How much is still owed on the date shown by the source. One row can group debt by creditor or type of borrowing, rather than show one loan agreement. Missing amounts or a list covering only some debt do not mean nothing is owed.",
  },
  'glossary.multilateral.title': {
    en: "Multilateral Lender",
    sw: "Mkopeshaji wa Kimataifa wa Nchi Nyingi",
    plain: "Lender backed by several countries",
  },
  'glossary.multilateral.body': {
    en: "An international institution backed by several countries, such as the World Bank, IMF or African Development Bank. Rates, repayment periods and conditions depend on the agreement. A creditor line may group several agreements.",
    sw: "Taasisi ya kimataifa inayoungwa mkono na nchi nyingi, kama Benki ya Dunia, IMF au Benki ya Maendeleo ya Afrika. Riba, muda wa ulipaji na masharti hutegemea mkataba. Mstari wa mdai unaweza kuunganisha mikataba kadhaa.",
    plain: "A body backed by several countries, such as the World Bank, IMF or African Development Bank. The agreement sets the interest, repayment dates and conditions. One creditor row may cover several agreements.",
  },
  'glossary.bilateral.title': {
    en: "Bilateral Lender",
    sw: "Mkopeshaji wa Nchi Moja",
    plain: "Lender from another government",
  },
  'glossary.bilateral.body': {
    en: "Another government lending to Kenya, directly or through its lending agencies. The agreement sets rates, repayment periods and any project conditions. A creditor-country line can group several loans; it is not necessarily one agreement.",
    sw: "Serikali nyingine inayoikopesha Kenya moja kwa moja au kupitia taasisi zake za mikopo. Mkataba huweka riba, muda wa ulipaji na masharti ya mradi. Mstari wa nchi mdai unaweza kuunganisha mikopo kadhaa; si lazima uwe mkataba mmoja.",
    plain: "Another government that lends to Kenya, itself or through its lending bodies. Each agreement sets the interest, repayment dates and conditions. A row for one country can cover several loans.",
  },
  'glossary.commercial.title': {
    en: "Commercial Lender",
    sw: "Mkopeshaji wa Kibiashara",
    plain: "Private lender",
  },
  'glossary.commercial.body': {
    en: "Private banks or investors lending on commercial terms, including holders of international bonds such as Eurobonds. Rates, repayment periods and conditions depend on the agreement or instrument. A register line may group several obligations.",
    sw: "Benki binafsi au wawekezaji wanaokopesha kwa masharti ya kibiashara, wakiwemo wenye hati fungani za kimataifa kama Eurobond. Riba, muda wa ulipaji na masharti hutegemea mkataba au hati. Mstari wa rejista unaweza kuunganisha madeni kadhaa.",
    plain: "Private banks or investors that lend money, including buyers of international bonds such as Eurobonds. The agreement or bond sets the interest, repayment dates and conditions. One row may group several debts.",
  },
  'glossary.development_spending.title': {
    en: "Development Spending",
    sw: "Matumizi ya Maendeleo",
    plain: "Spending on long-term projects",
  },
  'glossary.development_spending.body': {
    en: "Spending classified as development in the source budget, such as roads, hospitals or water systems. Check whether the figure is an allocation or actual spending and which institution and period it covers. Spending alone does not establish that a project was completed or delivered value.",
    sw: "Matumizi yaliyoainishwa kuwa ya maendeleo katika bajeti ya chanzo, kama barabara, hospitali au mifumo ya maji. Angalia kama takwimu ni fedha zilizotengwa au zilizotumika na taasisi na kipindi inachohusu. Matumizi pekee hayathibitishi kwamba miradi imekamilika au imetoa thamani.",
    plain: "Money classed in the budget as spending on long-term projects, such as roads, hospitals or water systems. Check whether it is planned money or money actually spent, and who and when it covers. Spending money does not by itself show that a project is finished or useful.",
  },
  'glossary.recurrent_spending.title': {
    en: "Recurrent Spending",
    sw: "Matumizi ya Kawaida",
    plain: "Day-to-day spending",
  },
  'glossary.recurrent_spending.body': {
    en: "Spending classified as recurrent in the source budget: running costs such as salaries, rent, fuel and supplies. Check whether the figure is an allocation or actual spending for the stated institution and period. This classification alone does not establish waste or efficiency.",
    sw: "Matumizi yaliyoainishwa kuwa ya kawaida katika bajeti ya chanzo: gharama za uendeshaji kama mishahara, kodi ya majengo, mafuta na vifaa. Angalia kama ni fedha zilizotengwa au zilizotumika kwa taasisi na kipindi kilichotajwa. Uainishaji huu pekee hauthibitishi ubadhirifu au ufanisi.",
    plain: "Day-to-day running costs such as salaries, rent, fuel and supplies, as grouped by the budget source. Check whether the money is planned or actually spent, and for which body and period. This label alone does not tell us whether the money was wasted or used well.",
  },

  // Contextual glossary help for the county financial-health score
  'glossary.info_label': { en: 'What is {title}?', sw: '{title} ni nini?', plain: 'What does {title} mean?' },
  'glossary.financial_health.body': {
    en: 'A site-made composite score (0–100) using available budget absorption, own-source revenue, pending bills, and a signal from publishable audit finding severity. When all four are available, the audit signal carries the same weight as the other three inputs combined. At least two inputs are required for a grade, from A to C. This is separate from the accountability score and is not an official OAG rating.',
    sw: 'Alama ya pamoja (0–100) iliyoundwa na tovuti kutokana na matumizi ya bajeti, mapato ya ndani, bili ambazo hazijalipwa, na kiashiria cha ukali wa hoja za ukaguzi zinazoweza kuchapishwa. Vipengele vyote vinne vikipatikana, kiashiria cha ukaguzi kina uzito sawa na vipengele vingine vitatu kwa pamoja. Angalau vipengele viwili vinahitajika ili kutoa daraja la A hadi C. Alama hii ni tofauti na alama ya uwajibikaji na si alama rasmi ya Mkaguzi Mkuu.',
    plain: 'This site gives each county a money-health score from 0 to 100 using available budget spending, local revenue, unpaid bills, and a signal from published audit findings. When all four are available, the audit signal counts as much as the other three together. We need at least two to give an A to C grade. The accountability score is separate. This is not an official Auditor-General rating.',
  },

  // Health score modal
  'county.healthmodal.title': { en: 'Financial Health Score', sw: 'Alama ya Afya ya Kifedha', plain: 'Money Health Score' },
  'county.healthmodal.how_calc': { en: 'How It\u2019s Calculated', sw: 'Jinsi Inavyohesabiwa', plain: 'How it\u2019s figured out' },
  'county.healthmodal.derived_from': { en: 'This site-made financial-health index combines available budget absorption, own-source revenue, pending bills, and a signal derived from publishable audit findings. It is separate from the accountability score.', sw: 'Faharasa hii ya afya ya kifedha iliyoundwa na tovuti inachanganya matumizi ya bajeti, mapato ya ndani, bili ambazo hazijalipwa, na kiashiria kilichotokana na hoja za ukaguzi zinazoweza kuchapishwa. Ni tofauti na alama ya uwajibikaji.', plain: 'This site combines available budget spending, local revenue, unpaid bills, and a signal from published audit findings into a money-health score. The accountability score is separate.' },
  'county.healthmodal.rule_1': { en: 'Budget absorption:', sw: 'Matumizi ya bajeti:', plain: 'Budget spending:' },
  'county.healthmodal.rule_1_body': { en: 'Spending compared with allocation, scored around 100%; under- and overspending both lower this component.', sw: 'Matumizi yanalinganishwa na bajeti iliyotengwa; matumizi chini au juu ya 100% hupunguza sehemu hii.', plain: 'Spending is compared with the budget; spending too little or too much lowers this part.' },
  'county.healthmodal.rule_2': { en: 'Own-source revenue:', sw: 'Mapato ya ndani:', plain: 'Local revenue:' },
  'county.healthmodal.rule_2_body': { en: 'Amount collected against the reported target, capped at 100.', sw: 'Kiasi kilichokusanywa dhidi ya lengo lililoripotiwa, hadi alama 100.', plain: 'Money collected is compared with the reported target, up to 100.' },
  'county.healthmodal.rule_3': { en: 'Pending bills:', sw: 'Bili ambazo hazijalipwa:', plain: 'Unpaid bills:' },
  'county.healthmodal.rule_3_body': { en: 'Pending bills as a share of budget; this component reaches zero at 25% of the budget.', sw: 'Bili ambazo hazijalipwa kama sehemu ya bajeti; sehemu hii huwa sifuri zikifikia 25% ya bajeti.', plain: 'Unpaid bills are compared with the budget; this part reaches zero when they reach a quarter of it.' },
  'county.healthmodal.rule_4': { en: 'Audit signal:', sw: 'Kiashiria cha ukaguzi:', plain: 'Audit signal:' },
  'county.healthmodal.rule_4_body': { en: 'The site uses the highest finding severity in the latest audited fiscal year with County Executive evidence: info 100, warning 60, critical 20. Assembly findings are excluded. Missing or conflicting period or institution evidence is disclosed. This is not an official OAG opinion. The chosen weight is 3.', sw: 'Tovuti hutumia ukali wa juu zaidi wa hoja katika mwaka wa fedha wa hivi karibuni uliokaguliwa wenye ushahidi wa Serikali ya Utendaji ya Kaunti: taarifa 100, onyo 60, hatari kubwa 20. Hoja za Bunge la Kaunti hazijumuishwi. Ushahidi wa kipindi au taasisi unaokosekana au unaokinzana unaelezwa. Haya si maoni rasmi ya Mkaguzi Mkuu. Uzito uliochaguliwa ni 3.', plain: 'We use the most serious finding from the latest audited year with evidence for the County Executive: info 100, warning 60, critical 20. Assembly findings do not count. We disclose missing or conflicting year or institution evidence. This is the site’s signal, not an official Auditor-General opinion. Its weight is 3.' },
  'county.healthmodal.max_note': { en: 'At least two components are required. Missing components are omitted and the available weights are adjusted; no score means no grade.', sw: 'Angalau sehemu mbili zinahitajika. Sehemu zisizopatikana hazihesabiwi na uzito wa zilizopo hurekebishwa; bila alama hakuna daraja.', plain: 'At least two parts are needed. Missing parts are left out, and the remaining weights are adjusted. No score means no grade.' },
  'county.healthmodal.close': { en: 'Close financial health explanation', sw: 'Funga maelezo ya afya ya kifedha', plain: 'Close money health explanation' },
  'county.healthmodal.components_title': { en: 'This county\u2019s score components', sw: 'Vipengele vya alama ya kaunti hii', plain: 'Parts of this county\u2019s score' },
  'county.healthmodal.observed': { en: 'Observed', sw: 'Kilichoripotiwa', plain: 'Reported value' },
  'county.healthmodal.weight': { en: 'Weight used', sw: 'Uzito uliotumika', plain: 'Weight used' },
  'county.healthmodal.basis.cash_receipts': { en: 'Measured from cash receipts', sw: 'Imepimwa kwa fedha taslimu zilizopokelewa', plain: 'Based on cash received' },
  'county.healthmodal.basis.summary_actual': { en: 'Measured from the summary table\u2019s actual realised', sw: 'Imepimwa kwa kiasi halisi kilichofikiwa kwenye jedwali la muhtasari', plain: 'Based on the summary table\u2019s reported amount' },
  'county.healthmodal.mixed_pending_periods': { en: 'The stored pending-bill amount spans multiple reporting dates; this component has no single source period:', sw: 'Kiasi cha bili zilizohifadhiwa kinahusisha tarehe nyingi za kuripoti; sehemu hii haina kipindi kimoja cha chanzo:', plain: 'The unpaid-bill amount mixes reporting dates, so it has no single source period:' },
  'county.healthmodal.mixed_pending_sources': { en: 'The stored pending-bill amount spans multiple sources; no single report supports the component.', sw: 'Kiasi cha bili zilizohifadhiwa kinatoka vyanzo vingi; hakuna ripoti moja inayothibitisha sehemu hii.', plain: 'The unpaid-bill amount mixes sources; no single report supports this part.' },
  'county.healthmodal.period_unknown': { en: 'Period unavailable', sw: 'Kipindi hakipatikani', plain: 'Period not available' },
  'county.healthmodal.as_at': { en: 'as at', sw: 'hadi', plain: 'as at' },
  'county.healthmodal.source_link': { en: 'Source report', sw: 'Ripoti chanzo', plain: 'Source report' },
  'county.healthmodal.no_breakdown': { en: 'No composite score is available. At least two sourced components are required.', sw: 'Hakuna alama ya pamoja inayopatikana. Angalau vipengele viwili vyenye vyanzo vinahitajika.', plain: 'No combined score is available. At least two sourced parts are needed.' },
  'county.healthmodal.breakdown_unavailable': { en: 'The score breakdown is unavailable in this response.', sw: 'Maelezo ya vipengele vya alama hayapatikani katika jibu hili.', plain: 'The parts of this score are not available in this response.' },
  'county.healthmodal.unavailable': { en: 'Unavailable inputs, excluded from the score', sw: 'Vipengele visivyopatikana, havijahesabiwa kwenye alama', plain: 'Missing parts left out of the score' },
  'county.healthmodal.status.clean': { en: 'clean', sw: 'safi', plain: 'clean' },
  'county.healthmodal.status.qualified': { en: 'qualified', sw: 'yenye masharti', plain: 'qualified' },
  'county.healthmodal.status.adverse': { en: 'adverse', sw: 'hasi', plain: 'adverse' },
  'county.healthmodal.status.disclaimer': { en: 'disclaimer', sw: 'bila maoni', plain: 'no opinion' },
  'county.healthmodal.this_county_numbers': { en: 'Related County Figures', sw: 'Takwimu Husika za Kaunti', plain: 'Related County Numbers' },
  'county.healthmodal.row.budget_allocated': { en: 'Budget Allocated', sw: 'Bajeti Iliyotengwa', plain: 'Budget Planned' },
  'county.healthmodal.row.budget_spent': { en: 'Budget Spent', sw: 'Bajeti Iliyotumika', plain: 'Budget Spent' },
  'county.healthmodal.row.execution_rate': { en: 'Execution Rate', sw: 'Kiwango cha Utekelezaji', plain: 'Spending Rate' },
  'county.healthmodal.row.pending_bills': { en: 'Pending Bills', sw: 'Ankara Zilizokwama', plain: 'Unpaid Bills' },
  'county.healthmodal.row.total_debt': { en: 'Total Debt', sw: 'Deni Jumla', plain: 'Total Debt' },
  'county.healthmodal.row.audit_issues': { en: 'Audit Issues', sw: 'Matatizo ya Ukaguzi', plain: 'Audit Issues' },
  'county.healthmodal.row.stalled_projects': { en: 'Stalled Projects', sw: 'Miradi Iliyokwama', plain: 'Stuck Projects' },
  'county.healthmodal.grade_scale': { en: 'Grade Scale', sw: 'Kiwango cha Alama', plain: 'Grade Scale' },
  'county.healthmodal.current': { en: 'Current', sw: 'Ya Sasa', plain: 'Now' },
  'county.healthmodal.source_line': { en: 'Source periods and report links appear beside each included component when available.', sw: 'Vipindi vya vyanzo na viungo vya ripoti vinaonekana karibu na kila kipengele kilichohesabiwa vinapopatikana.', plain: 'Each included part shows its source period and report link when available.' },

  // Officials card (extras beyond county.officials.*)
  'county.officials.card_title': { en: 'Who Runs This County', sw: 'Nani Anaongoza Kaunti Hii', plain: 'Who Runs the County' },
  'county.officials.card_subtitle': { en: 'The elected executive, as listed by the Council of Governors.', sw: 'Viongozi waliochaguliwa, kama walivyoorodheshwa na Baraza la Magavana.', plain: 'Who leads the county, from the Council of Governors\u2019 own list.' },
  'county.officials.source': { en: 'Source', sw: 'Chanzo', plain: 'Where this comes from' },
  'county.officials.fetched': { en: 'checked', sw: 'imekaguliwa', plain: 'checked' },
  'county.officials.not_listed': { en: 'Not listed by the Council of Governors', sw: 'Haijaorodheshwa na Baraza la Magavana', plain: 'Not on the Council of Governors list' },
  'county.officials.title.governor': { en: 'Governor', sw: 'Gavana', plain: 'Governor' },
  'county.officials.title.deputy_governor': { en: 'Deputy Governor', sw: 'Naibu Gavana', plain: 'Deputy Governor' },

  // Grade badge tooltips
  'county.grade.health_tooltip': { en: 'Financial health — budget absorption, revenue, pending bills, audit signal. Click for methodology.', sw: 'Afya ya kifedha — matumizi ya bajeti, mapato, bili, kiashiria cha ukaguzi. Bonyeza kwa maelezo.', plain: 'Money health — budget spending, revenue, unpaid bills, audit signal. Click to see how it\u2019s scored.' },
  'county.grade.audit_tooltip': { en: 'Accountability score from published audit findings and budget records. Open for details.', sw: 'Alama ya uwajibikaji kutoka kwa matokeo ya ukaguzi na rekodi za bajeti zilizochapishwa. Fungua kuona maelezo.', plain: 'Accountability score based on published audit and budget records. Open for details.' },

  // PDF export
  'county.pdf.report_suffix': { en: 'County Report', sw: 'Ripoti ya Kaunti', plain: 'County Report' },

  // Role descriptions (full)
  'county.officials.desc.governor': { en: 'Chief executive of the county government. Elected directly by voters every five years.', sw: 'Mkuu wa serikali ya kaunti. Anachaguliwa moja kwa moja na wapiga kura kila baada ya miaka mitano.', plain: 'Leader of the county. Elected every 5 years.' },
  'county.officials.desc.deputy_governor': { en: 'Deputy to the Governor, elected on the same ticket. Steps in when the Governor is away or vacates office.', sw: 'Naibu wa Gavana, anachaguliwa pamoja naye. Huchukua nafasi pale Gavana hayupo.', plain: 'Second-in-command. Takes over if the Governor is away.' },
} as const satisfies Record<string, Translation>;

export type TranslationKey = keyof typeof MESSAGES;
