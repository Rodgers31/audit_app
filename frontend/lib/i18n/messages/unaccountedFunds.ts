import type { Translation } from '../messages';

const same = (en: string, sw: string): Translation => ({ en, sw, plain: en });

/** Money not accounted for. The Kiswahili is a draft until a fluent reader has checked it. */
export const UNACCOUNTED_WORDS = {
  audits: same('Audits', 'Ukaguzi'),
  title: same('Money not accounted for', 'Pesa zisizoelezwa'),
  line: same('What the money was for, who had it, and which papers were not shown.', 'Pesa zilikuwa za nini, nani alikuwa nazo, na karatasi zipi hazikuonyeshwa.'),
  download: same('Download', 'Pakua'),
  auditor: same('Auditor-General', 'Mkaguzi Mkuu'),
  popularPage: same('popular report, p. {page}', 'ripoti ya wananchi, uk. {page}'),
  namedTitle: same('Nairobi had the most in 2024/25', 'Nairobi ilikuwa na kiasi kikubwa zaidi 2024/25'),
  namedLine: same('The two counties the auditor named.', 'Kaunti mbili ambazo mkaguzi alizitaja.'),
  namedWhy: same('The auditor could not see what these two counties paid for with this money.', 'Mkaguzi hakuweza kuona kaunti hizi mbili zililipia nini kwa pesa hizi.'),
  namedWhere: same('It is the amount the Auditor-General named in the report for the public.', 'Ni kiasi ambacho Mkaguzi Mkuu alikitaja katika ripoti ya wananchi.'),
  lostTitle: same('The auditor says this Agriculture ministry money is probably lost', 'Mkaguzi anasema pesa hizi za wizara ya Kilimo huenda zimepotea'),
  lostWhy: same('Three transfers in nine days in January 2025 took nearly all the money in a bank account nobody was using. There was no proof that anyone approved them.', 'Uhamisho mara tatu katika siku tisa Januari 2025 ulichukua karibu pesa zote katika akaunti ya benki ambayo hakuna aliyekuwa akiitumia. Hakukuwa na uthibitisho kwamba kuna aliyeuidhinisha.'),
  forTitle: same('What the money was for', 'Pesa zilikuwa za nini'),
  count: same('{findings} findings, in {counties} counties and {offices} national offices, say money or property was lost or not accounted for.', 'Hoja {findings}, katika kaunti {counties} na ofisi {offices} za kitaifa, zinasema pesa au mali ilipotea au haikuelezwa.'),
  kinds: same('Kinds', 'Aina'),
  all: same('All', 'Zote'),
  kind_farming: same('Food and farming', 'Chakula na kilimo'),
  kind_medicine: same('Medicine', 'Dawa'),
  kind_fuel: same('Fuel', 'Mafuta'),
  kind_office: same('Office supplies', 'Vifaa vya ofisi'),
  kind_cash: same('Cash sent on', 'Pesa zilizotumwa'),
  kind_pay: same('Pay and loans', 'Malipo na mikopo'),
  kind_property: same('Vehicles and property', 'Magari na mali'),
  kind_contracts: same('Contracts', 'Mikataba'),
  kind_income: same('Money collected', 'Pesa zilizokusanywa'),
  assembly: same('{county} assembly', 'Bunge la {county}'),
  noAmount: same('No amount given', 'Hakuna kiasi kilichotajwa'),
  notShown: same('What was not shown', 'Ambacho hakikuonyeshwa'),
  showMore: same('Show {count} more', 'Onyesha {count} zaidi'),
  shown: same('{count} shown', '{count} zimeonyeshwa'),
  rule: same('The auditor titled these findings “unaccounted” or “loss of funds”. The papers may still turn up. Amounts are not added up.', 'Mkaguzi alizipa hoja hizi kichwa “unaccounted” au “loss of funds”. Karatasi bado zinaweza kupatikana. Kiasi hakijajumlishwa.'),
  gone: same('Where a page has no link, the Auditor-General’s website no longer has that report.', 'Pale ambapo ukurasa hauna kiungo, tovuti ya Mkaguzi Mkuu haina tena ripoti hiyo.'),
} as const satisfies Record<string, Translation>;

/** Card titles and what was not shown, in Kiswahili. The English is in `data/pages/unaccounted.ts`. */
export const UNACCOUNTED_FACTS_SW: Record<string, string> = {
  'Sent to another fund': 'Zilitumwa kwa hazina nyingine', Grants: 'Ruzuku', 'Paper and cleaning supplies': 'Karatasi na vifaa vya usafi', 'Medicine for clinics': 'Dawa za zahanati',
  'Seeds and animals for farmers': 'Mbegu na mifugo kwa wakulima', 'Seeds and fertilizer': 'Mbegu na mbolea', 'Pay for health volunteers': 'Malipo ya wahudumu wa afya wa kujitolea', Fuel: 'Mafuta',
  'Loans for small traders': 'Mikopo kwa wafanyabiashara wadogo', 'Fuel from a closed station': 'Mafuta kutoka kituo kilichofungwa', 'A contract ended early': 'Mkataba uliokatizwa mapema',
  'Emergency fund and polytechnics': 'Hazina ya dharura na vyuo vya ufundi', 'Money for town projects': 'Pesa za miradi ya mji', 'Car loans and mortgages': 'Mikopo ya magari na nyumba',
  'What the assembly owns': 'Mali ya bunge la kaunti', 'Money held back from builders': 'Pesa za wajenzi zilizozuiliwa', 'Building plan fees': 'Ada za ramani za ujenzi', Vehicles: 'Magari',
  'A government car': 'Gari la serikali', 'Cash advances to staff': 'Pesa za mapema kwa wafanyakazi', 'Covid-19 meetings': 'Mikutano ya Covid-19', Seeds: 'Mbegu', 'Fuel from one company': 'Mafuta kutoka kampuni moja',
  'A bus station': 'Kituo cha mabasi', 'Internet for county offices': 'Intaneti ya ofisi za kaunti', 'Irrigation equipment and seeds': 'Vifaa vya umwagiliaji na mbegu', 'Village polytechnics': 'Vyuo vya ufundi vya vijijini',
  'Medicine sent straight to clinics': 'Dawa zilizotumwa moja kwa moja kwa zahanati', Food: 'Chakula', 'Fuel for the assembly': 'Mafuta ya bunge la kaunti', 'Allowances for sittings': 'Posho za vikao', 'Staff travel': 'Safari za wafanyakazi',
  'Vehicle insurance': 'Bima ya magari', 'Staff for nominated members': 'Wafanyakazi wa wajumbe walioteuliwa', 'Tablets that were not returned': 'Tableti ambazo hazikurudishwa', 'Avocado seedlings': 'Miche ya parachichi', 'Four project vehicles': 'Magari manne ya mradi',

  'The name of the fund': 'Jina la hazina', 'The fund’s accounts': 'Hesabu za hazina', 'Every payment paper': 'Kila karatasi ya malipo', 'What was delivered': 'Kilicholetwa', 'Who was given it': 'Nani alipewa',
  'Delivery lists': 'Orodha za vilivyoletwa', 'Stock books': 'Vitabu vya ghala', 'The inspection report': 'Ripoti ya ukaguzi wa bidhaa', 'Delivery notes': 'Hati za kuletwa', 'Proof that farmers got them': 'Uthibitisho kwamba wakulima walipata',
  'Animal vaccination papers': 'Karatasi za chanjo za mifugo', 'The list of farmers': 'Orodha ya wakulima', 'Buying records': 'Rekodi za ununuzi', 'Lists of who was paid': 'Orodha za waliolipwa', 'Their signatures': 'Sahihi zao',
  'Trip sheets': 'Karatasi za safari', 'The list of vehicles': 'Orodha ya magari', 'The fuel register': 'Rejista ya mafuta', 'Who got the loans': 'Nani alipata mikopo', 'The emergency fund’s accounts': 'Hesabu za hazina ya dharura',
  'What the polytechnics spent it on': 'Vyuo vilitumia kwa nini', 'Who got the money': 'Nani alipata pesa', 'The title deed for its land': 'Hati ya ardhi yake', 'Payment papers': 'Karatasi za malipo', 'What the money bought': 'Pesa zilinunua nini',
  'Who attended': 'Nani alihudhuria', 'What they did': 'Walifanya nini', 'Their progress reports': 'Ripoti zao za maendeleo', 'Who got the seeds': 'Nani alipata mbegu', 'Mobile money statements': 'Taarifa za pesa za simu',
  'Up-to-date fuel registers': 'Rejista za mafuta zilizosasishwa', 'Proof that firms competed': 'Uthibitisho kwamba kampuni zilishindana', 'Written approval': 'Idhini ya maandishi', 'Which projects used it': 'Miradi ipi iliitumia',
  'What the seedlings were for': 'Miche ilikuwa ya nini', 'Inspection reports': 'Ripoti za ukaguzi wa bidhaa', 'Yearly stock counts': 'Hesabu za ghala za kila mwaka', 'The supplier’s statements': 'Taarifa za msambazaji', 'Fuel orders': 'Maagizo ya mafuta',
  'Where the staff worked': 'Wafanyakazi walifanya kazi wapi', 'Proof that the money came in': 'Uthibitisho kwamba pesa ziliingia', 'The signed list of farmers': 'Orodha ya wakulima iliyotiwa sahihi', 'How farmers were chosen': 'Wakulima walichaguliwaje', 'Signed handover papers': 'Hati za makabidhiano zilizotiwa sahihi',
};
