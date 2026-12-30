"""Official pages reviewed for county borrowing coverage, without stock admission."""

from dataclasses import dataclass
from datetime import date


@dataclass(frozen=True)
class ScopeSource:
    publisher: str
    title: str
    scope: str
    url: str
    pdf_pages: tuple[int, ...]
    artifact_sha256: str
    reporting_period_end: str | None


@dataclass(frozen=True)
class CountyBorrowingScopeReview:
    scope_reviewed_on: date
    limitation: dict[str, str]
    sources: tuple[ScopeSource, ...]


REVIEW_DAY = date(2026, 12, 5)
JUNE_2026 = '2026-06-30'
COB_ANNUAL_URL = (
    'https://cob.go.ke/download/'
    'county-governments-budget-implementation-review-report-for-the-financial-year-2025-26/?wpdmdl=16482'
)
COB_ANNUAL_TITLE = 'County Governments Budget Implementation Review Report FY2025/26'
COB_ANNUAL_DIGEST = '919930622bc9fbc0c0b5cdcb566219e4f1432e7c9a3329dfd5bb23616cd33c20'


def _annual_scope(scope, *pages):
    return ScopeSource(
        'Controller of Budget', COB_ANNUAL_TITLE, scope, f'{COB_ANNUAL_URL}#page={pages[0]}',
        pages, COB_ANNUAL_DIGEST, JUNE_2026,
    )


COUNTY_SCOPE_REVIEWS = {
    'mombasa-county': CountyBorrowingScopeReview(
        REVIEW_DAY,
        {
            'en': 'The County Treasury reports a KCB payroll overdraft and a matching amount under salary arrears and statutory deductions. The reviewed pages lack an executed facility reference, an exact issue date, and a reconciliation of outstanding principal with those payables.',
            'sw': 'Hazina ya Kaunti inaripoti mkopo wa muda mfupi wa mishahara kutoka KCB na kiasi sawa katika malimbikizo ya mishahara na makato ya kisheria. Kurasa zilizokaguliwa hazina rejeleo la mkataba uliosainiwa, tarehe kamili ya kutolewa kwa mkopo, wala upatanisho wa salio la mtaji wa mkopo na malipo hayo yanayodaiwa.',
            'plain': 'The county reports a KCB loan for salaries and lists the same amount under unpaid salaries and deductions. The pages do not give the signed loan reference, its exact start date, or enough detail to tell whether the amounts are owed separately.',
        },
        (
            ScopeSource(
                'Mombasa County Treasury', 'County Budget Implementation Review Report Q4 FY2025/26',
                'executive_payroll_overdraft_and_payables',
                'https://web.mombasa.go.ke/download/mombasa-county-budget-implementation-report-q4-2025-2026/?wpdmdl=8703#page=18',
                (18, 19), '0b63ef234586186b57f232ce82432e2c096d5b90cee6b348cd2f89bada45d271', JUNE_2026,
            ),
            _annual_scope('mombasa_overdraft_and_payables', 568, 580),
        ),
    ),
    'homa-bay-county': CountyBorrowingScopeReview(
        REVIEW_DAY,
        {
            'en': 'The Controller of Budget reports a payroll overdraft and separately records missed repayments under a tenant purchase agreement. The checked pages lack the executed overdraft reference and issue date, and do not state the remaining principal on the purchase agreement.',
            'sw': 'Mdhibiti wa Bajeti anaripoti mkopo wa muda mfupi wa mishahara na, kando, malimbikizo ya malipo chini ya mkataba wa upangaji wenye ununuzi. Kurasa zilizokaguliwa hazina rejeleo la mkataba uliosainiwa wa mkopo huo au tarehe ya kutolewa kwake, wala hazitaji kiasi halisi kilichobaki kulipwa chini ya mkataba wa ununuzi.',
            'plain': 'The report describes a short-term loan for salaries and overdue payments on a separate agreement to buy property. It gives neither the signed loan reference and start date nor the amount still owed on the property before interest and fees.',
        },
        (
            _annual_scope('homa_bay_payroll_overdraft_and_tenant_purchase', 185),
            ScopeSource(
                'Controller of Budget', 'County Governments Budget Implementation Review Report FY2024/25',
                'homa_bay_prior_year_borrowing_section',
                'https://vihiga.go.ke/docs/budget-finance-documents/2026/IUCRW6OD_f0L.pdf#page=142',
                (142,), '825edf1e1a347016a61477002471761e5f826e540ac153d74764087bb920b213', '2025-06-30',
            ),
        ),
    ),
    'meru-county': CountyBorrowingScopeReview(
        REVIEW_DAY,
        {
            'en': 'The Controller of Budget reports a rolling KCB salary overdraft account. The reviewed pages do not identify the executed facility or date the individual drawdowns, so the reported account cannot be matched to a dated borrowing instrument.',
            'sw': 'Mdhibiti wa Bajeti anaripoti akaunti ya mkopo wa muda mfupi unaorudiwa kutoka KCB kwa ajili ya mishahara. Kurasa zilizokaguliwa hazitambui mkataba uliosainiwa wala tarehe za kila utoaji wa fedha, hivyo akaunti iliyoripotiwa haiwezi kuhusishwa na mkataba mahususi wa mkopo wenye tarehe.',
            'plain': 'The report describes a recurring KCB loan for salaries. The checked pages do not give a signed loan reference or the dates each amount was borrowed, so the account does not identify a specific loan balance.',
        },
        (
            _annual_scope('meru_rolling_payroll_overdraft', 524),
            ScopeSource(
                'Meru County Treasury', 'Meru County Fiscal Strategy Paper 2026',
                'borrowing_rules_and_financing_plans',
                'https://www.assembly.meru.go.ke/assets/file/5d925aed-meru-county-fiscal-strategy-paper-cf.pdf#page=57',
                (57,), 'bc7449c0369fb01aa852506bcb15b87bc475026d7059d5a618ac3c5bdeb1dccf', None,
            ),
        ),
    ),
    'kiambu-county': CountyBorrowingScopeReview(
        REVIEW_DAY,
        {
            'en': 'The borrowings note covers only the County Executive. The Controller of Budget says the Executive and Assembly did not report credit facilities in this edition. These checked scopes do not establish a countywide borrowing balance.',
            'sw': 'Maelezo kuhusu mikopo yanahusu Serikali Tendaji ya Kaunti pekee. Mdhibiti wa Bajeti anasema Serikali Tendaji na Bunge la Kaunti hazikuripoti mikopo katika toleo hili. Sehemu hizi zilizokaguliwa hazithibitishi salio la mikopo la kaunti nzima.',
            'plain': 'The financial statement covers only the county executive. The budget controller’s report says the executive and assembly did not report credit facilities. These sources do not tell us what the whole county owes.',
        },
        (
            ScopeSource(
                'Kiambu County Executive', 'Quarterly Report and Financial Statements for the Period Ended 30 June 2026',
                'executive_borrowings_note_38',
                'https://kiambu.go.ke/wp-content/uploads/2026/09/KCE-Q4-FY-2025-2026-June-2026-Quarterly-Report-and-Financial-Statements_compressed.pdf#page=86',
                (86, 87), '19930bef4e7c1560297b5443a61a8fb3e64ffb205527134254493598f2d41398', JUNE_2026,
            ),
            _annual_scope('kiambu_credit_facilities_reporting', 280),
        ),
    ),
    'nairobi-county': CountyBorrowingScopeReview(
        date(2026, 12, 6),
        {
            'en': (
                'The County Treasury lists KCB loan balances for 30 June 2024 and 30 June 2025. '
                'The reviewed pages lack a signed loan agreement reference, an exact issue date, '
                'and a breakdown of outstanding principal, interest and charges. The Assembly '
                'committee records that schedules for inherited government-guaranteed loans were '
                'unavailable to the audit.'
            ),
            'sw': (
                'Hazina ya Kaunti inaorodhesha salio la mkopo wa KCB tarehe 30 Juni 2024 na 30 Juni 2025. '
                'Kurasa zilizokaguliwa hazitoi rejeleo la mkataba uliosainiwa, tarehe kamili ya kutolewa '
                'kwa mkopo, wala mchanganuo wa salio la mtaji, riba na ada. Kamati ya Bunge la Kaunti '
                'inaripoti kuwa majedwali ya mikopo iliyorithiwa na kudhaminiwa na serikali '
                'hayakupatikana kwa ukaguzi.'
            ),
            'plain': (
                'The county lists what it owed on a KCB loan on 30 June 2024 and 30 June 2025. '
                'The pages do not give the signed loan reference, the exact start date, or what was '
                'owed before interest and fees. The Assembly committee says the audit did not have '
                'the schedules for inherited loans backed by the government.'
            ),
        },
        (
            ScopeSource(
                'Nairobi City County Treasury',
                'Medium Term Debt Management Strategy Paper for FY 2026/27 to FY 2028/29',
                'nairobi_kcb_commercial_stock_and_refinancing',
                'https://nairobiassembly.go.ke/ncca/wp-content/uploads/paperlaid/2026/'
                'THE-MEDIUM-TERM-DEBT-MANAGEMENT-STRATEGY-PAPER-FOR-FY-20262027-TO-FY-20282029.pdf#page=15',
                (15, 25), '0ebee5b6db7e8a85ea8cb684d108cd4da318e0dc2a04a0bc67df2268b8fc8a44', None,
            ),
            ScopeSource(
                'Nairobi City County Assembly',
                'Public Accounts Committee report on the Nairobi City County Executive financial statements, FY 2024/25',
                'nairobi_inherited_loan_schedules_audit_review',
                'https://nairobiassembly.go.ke/ncca/wp-content/uploads/paperlaid/2026/'
                'THE-REPORT-OF-THE-SELECT-COMMITTEE-ON-PUBLIC-ACCOUNTS-ON-THE-CONSIDERATION-OF-THE-REPORT-'
                'OF-THE-AUDITOR-GENERAL-ON-THE-FINANCIAL-STATEMENTS-OF-THE-NAIROBI-CITY-COUNTY-EXECUTIVE-'
                'FOR-THE-YEAR-ENDED-30TH-JUNE-2025.pdf#page=61',
                (61, 62), 'a08ac016bc7c6f88e0d86b86571acca0e28d7ce356fcbdf32b480b6f274390ed', '2025-06-30',
            ),
        ),
    ),
}
