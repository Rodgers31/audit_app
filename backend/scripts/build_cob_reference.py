"""Build ``data/reference/controller_of_budget/*.json`` from the published PDFs.

    python backend/scripts/build_cob_reference.py <folder of PDFs> [report key ...]

Reads each report from disk, refuses it unless its SHA-256 is the one written
below, and has ``seeding.cob_report_reader`` read it: the same reader, and the
same checks, as a new report goes through at night. What a person wrote for a
report stands here, and is added to what was read. It never opens the network or
a database. Run it again after adding a report.

A figure that stands in a sentence and not in a table is listed under
``QUOTED``, with the words that print it; the build fails if those words are
not on that page.
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path
from typing import Dict, List, Optional

BACKEND = Path(__file__).resolve().parents[1]
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

from seeding.cob_report_reader import _AGES, _BILLS, ByHand, dates_of, read_report  # noqa: E402
from seeding.cob_report_tables import COUNTY_SLUGS, ReportTableError, county_slug  # noqa: E402

OUTPUT = BACKEND / "data" / "reference" / "controller_of_budget"
DOWNLOAD = "https://cob.go.ke/download/"
COUNTY_POST = "county-governments-budget-implementation-review-report-"
NATIONAL_POST = "national-government-budget-implementation-review-report-"

REPORTS: Dict[str, dict] = {
    "county_2025_26": {
        "file": "county_fy2526.pdf",
        "sha256": "919930622bc9fbc0c0b5cdcb566219e4f1432e7c9a3329dfd5bb23616cd33c20",
        "url": f"{DOWNLOAD}{COUNTY_POST}for-the-financial-year-2025-26/?wpdmdl=16482",
        "title": "County Governments Budget Implementation Review Report for FY 2025/26",
        "published": "2026-09-25", "level": "county", "year": "2025/26", "part": None,
        "covers_from": "2025-07-01", "covers_to": "2026-06-30",
    },
    "county_2024_25": {
        "file": "county_fy2425.pdf",
        "sha256": "825edf1e1a347016a61477002471761e5f826e540ac153d74764087bb920b213",
        "url": f"{DOWNLOAD}{COUNTY_POST}fy-2024-25/?wpdmdl=16263",
        "title": "County Governments Budget Implementation Review Report FY 2024/25",
        "published": "2025-09-17", "level": "county", "year": "2024/25", "part": None,
        "covers_from": "2024-07-01", "covers_to": "2025-06-30",
    },
    "county_2026_27_first_3_months": {
        "file": "county_q12627.pdf",
        "sha256": "cd1cdd360f929ab86ab3526894ab0a61da07f30564edcea1c4773bdc4c47e3e0",
        "url": f"{DOWNLOAD}{COUNTY_POST}first-quarter-of-fy-2026-27-october-2026/?wpdmdl=16495",
        "title": "County Governments Budget Implementation Review Report for the First Quarter of FY 2026/27",
        "published": "2026-12-21", "level": "county", "year": "2026/27", "part": "first-3-months",
        "covers_from": "2026-07-01", "covers_to": "2026-09-30",
    },
    "national_2025_26": {
        "file": "nat_fy2526.pdf",
        "sha256": "f99ec2997f13400d2fc1fb340154c9b91640591c6d1351415fc075b259a7c4b1",
        "url": f"{DOWNLOAD}{NATIONAL_POST}fy-2025-2026/?wpdmdl=16454",
        "title": "National Government Budget Implementation Review Report FY 2025/26",
        "published": "2026-09-04", "level": "national", "year": "2025/26", "part": None,
        "covers_from": "2025-07-01", "covers_to": "2026-06-30",
    },
    "national_2024_25": {
        "file": "nat_fy2425.pdf",
        "sha256": "a99fff8ec4cbd9a024c4d79267a3f9b0f4e69f8d1ef38c61979af0c6e4b29a19",
        "url": f"{DOWNLOAD}{NATIONAL_POST}fy-2024-2025/?wpdmdl=16252",
        "title": "National Government Budget Implementation Review Report FY 2024/25",
        "published": "2025-09-02", "level": "national", "year": "2024/25", "part": None,
        "covers_from": "2024-07-01", "covers_to": "2025-06-30",
    },
    "national_2026_27_first_3_months": {
        "file": "nat_q12627.pdf",
        "sha256": "9951043fe1638cb135367975927df191528a0a968ed04f7c5972a265b26cc6b7",
        "url": f"{DOWNLOAD}{NATIONAL_POST}first-three-months-fy-2026-27/?wpdmdl=16492",
        "title": "National Government Budget Implementation Review Report, First Three Months of FY 2026/27",
        "published": "2026-12-08", "level": "national", "year": "2026/27", "part": "first-3-months",
        "covers_from": "2026-07-01", "covers_to": "2026-09-30",
    },
}

# ── What the counties left out ──────────────────────────────────────────────

#: Cells the report leaves out on purpose, and the sentence that says so. The
#: report prints dashes or zeros for them, which would otherwise read as nil.
#: The counties are the ones the sentence names, read from it by ``named_in``.
_ASSEMBLIES_QUOTE = (
    "just like the County Assemblies of Elgeyo Marakwet, Kirinyaga, Kisumu, Lamu, Nyamira, "
    "Samburu, Tana River, Uasin Gishu and West Pokot"
)
NOT_REPORTED = {
    "county_2025_26": [
        {"table": "unpaid_bills", "columns": _BILLS[:7], "page": 53,
         "quote": "Nandi County Government (Executive and Assembly) did not report on any trade payables",
         "reason": "Nandi did not report its unpaid bills for 30 June 2026."},
        {"table": "bill_ages_executive", "columns": _AGES, "page": 54,
         "quote": "Nandi County Government did not provide an ageing analysis of payables as of 30 June 2026",
         "reason": "Nandi did not report how old its unpaid bills are."},
        {"table": "bill_ages_assembly", "columns": _AGES, "page": 53,
         "quote": "Nandi County Government (Executive and Assembly) did not report on any trade payables",
         "reason": "Nandi did not report how old its unpaid bills are."},
        {"table": "unpaid_bills", "columns": _BILLS[3:6], "page": 53,
         "quote": _ASSEMBLIES_QUOTE,
         "reason": "This county’s assembly did not report its unpaid bills."},
        {"table": "bill_ages_assembly", "columns": _AGES, "page": 53,
         "quote": _ASSEMBLIES_QUOTE,
         "reason": "This county’s assembly did not report its unpaid bills."},
        {"table": "owed_to_county", "columns": ("opening", "closing"), "page": 39,
         "quote": "Embu, Kilifi, Kirinyaga, Kwale, Machakos, Mandera, Narok, Nyamira, Taita Taveta, Tana River, "
                  "Turkana and Uasin Gishu, did not report revenue arrears during the period under review",
         "reason": "This county did not report what people and firms owe it."},
    ],
    "county_2026_27_first_3_months": [
        {"table": "bill_ages_assembly", "columns": _AGES, "page": 63,
         "quote": "Tana River County Assembly did not submit the trade payables report as of 30 September 2026",
         "reason": "Tana River’s assembly did not report its unpaid bills."},
        {"table": "unpaid_bills", "columns": _BILLS[3:6], "page": 63,
         "quote": "Tana River County Assembly did not submit the trade payables report as of 30 September 2026",
         "reason": "Tana River’s assembly did not report its unpaid bills."},
    ],
}

#: Groups of cells that are empty or 0 in the table, and that this release shows as the report prints them.
#: The reader by itself leaves these out, because nobody can tell it a nil from a blank.
NIL = {
    "county_2024_25": {
        "unpaid_bills": ("baringo", "elgeyo-marakwet", "kirinyaga", "kitui", "lamu", "narok", "siaya", "tana-river",
                         "trans-nzoia", "vihiga")},
    "county_2026_27_first_3_months": {
        "spending": ("siaya", "tana-river"), "budget": ("siaya", "tana-river"),
        "unpaid_bills": ("elgeyo-marakwet", "kirinyaga", "lamu", "nyamira", "trans-nzoia"),
        "bill_ages_assembly": ("elgeyo-marakwet", "kirinyaga", "lamu", "nyamira", "trans-nzoia")},
}
#: Parts of the record that the files of a release never had, for reports that were read before we could.
WITHOUT = {
    "county_2024_25": ("owed_to_county", "money_in", "income_streams"),
    "county_2026_27_first_3_months": ("owed_to_county", "money_in", "income_streams"),
}

#: Notes a reader needs beside one county's figure, each with its sentence.
COUNTY_NOTES = {
    "county_2025_26": [
        {"county": "mombasa", "field": "own_income", "page": 38,
         "quote": "reached 251.86 per cent, attributed to strong performance by FIF and reported arrears of "
                  "Kshs.14.91 billion during FY 2025/26",
         "note": "Mombasa’s figure counts KES 14.91 billion it billed but had not collected."},
        {"county": "nyeri", "field": "own_income", "page": 37,
         "quote": "Nyeri County had inconsistent reporting on FIF, so we omitted that amount from the summary table",
         "note": "The report leaves out Nyeri’s hospital fees, because the county’s figures did not agree."},
        {"county": "siaya", "field": "stalled", "page": 45,
         "quote": "reported one project valued at Kshs.1.88 million, of which Kshs.3.72 million had already been paid",
         "note": "The report says Siaya paid more than the project’s value."},
    ],
    "county_2026_27_first_3_months": [
        {"county": "machakos", "field": "budget", "page": 56,
         "quote": "Machakos County was operating on a Vote-on-Account (50 per cent of the FY 2025/26 budget)",
         "note": "Machakos had no approved budget yet. It was spending under a temporary one, half of last year’s."},
        {"county": "siaya", "field": "spent", "page": 55,
         "quote": "Siaya and Tana River, recorded no expenditure during the review period",
         "note": "The report records no spending by Siaya in these three months."},
        {"county": "tana-river", "field": "spent", "page": 55,
         "quote": "Siaya and Tana River, recorded no expenditure during the review period",
         "note": "The report records no spending by Tana River in these three months."},
        {"county": "tana-river", "field": "unpaid_bills", "page": 61,
         "quote": "Tana River County reported only partial information on trade payables during the period under review",
         "note": "Tana River reported only part of its unpaid bills."},
    ],
}

#: Printed cells that contradict their own table. Shown as what the rest of
#: the row proves, or not at all; the printed text is kept beside it.
MISPRINTS = {
    "county_2024_25": [
        {"table": "bill_ages_both", "county": "turkana", "column": "from_2_to_3_years", "page": 61,
         "printed": "3,277,460", "value": 3_277_460,
         "note": "Printed in shillings, where the rest of the table is in millions. Read that way, the row "
                 "adds up to its own total."},
    ],
}

# ── Sentences ───────────────────────────────────────────────────────────────

QUOTED = {
    "county_2025_26": {
        "money_in": {
            "page": 36,
            "quotes": [
                "The total funds available to the County Governments in FY 2025/26 amounted to Kshs.596.77 billion",
                "Kshs.415.00 billion in the equitable share of revenue raised nationally for FY 2025/26",
                "own-source revenue collection of Kshs.96.08 billion",
                "additional allocations of Kshs.50.75 billion, with cash balances brought forward from "
                "FY 2024/25 of Kshs.33.48 billion",
            ],
        },
        "nairobi": {
            "salaries": {
                "months_paid": 10, "months_in_year": 12, "paid_from": "2025-07", "paid_to": "2026-04",
                "months_unpaid": ["2026-05", "2026-06"], "owed": 3_210_000_000, "as_of": "2026-06-30",
                "page": 605,
                "quotes": ["the County processed salaries for 10 months (July 2025 to April, 2026.)",
                           "due to insufficient budget estimates for personnel emoluments",
                           "the County has salary payables amounting to Kshs.3.21 billion as of 30th June 2026"],
            },
            "overdraft": {
                "amount": 3_260_000_000, "as_of": "2026-06-30", "lender": "Sidian Bank of Kenya Limited",
                "used_for": "salaries", "page": 603,
                "quotes": ["The County Executive has a bank Overdraft Facility with Sidian Bank of Kenya Limited to "
                           "cover its personnel emolument",
                           "the OD facility had a balance of Kshs.3.26 billion"],
            },
            "other_spending": {
                "total": 2_270_000_000, "not_explained": 2_040_000_000, "page": 607,
                "quotes": ["the County spent Kshs.2.27 billion on “other operating expenses - other,”",
                           "the County did not report on the disaggregation of Kshs.2.04 billion"],
            },
            "travel": {
                "inside_kenya": 685_530_000, "abroad": 164_930_000, "page": 608,
                "quotes": ["Expenditure on domestic travel amounted to Kshs.685.53 million",
                           "Expenditure on foreign travel amounted to Kshs. 164.93 million"],
                "largest_trips": [
                    {"people": 10, "place": "Singapore", "amount": 29_922_856, "printed_amount": "29,922,856",
                     "purpose": "Strategic Human Resource Management and Workforce Transformation Programme",
                     "printed_dates": "6th-18th April 2026", "page": 608},
                    {"people": 135, "place": "Kampala, Uganda", "amount": 29_174_480, "printed_amount": "29,174,480",
                     "purpose": "East Africa Local Authorities Sports & Cultural Association (EALASCA) Games",
                     "printed_dates": "22nd 28th Feb 2025", "page": 608,
                     "note": "The report prints a February 2025 date, which falls in the year before."},
                ],
            },
            "owed_to_county_lines": {
                "page": 603, "as_of": "2026-06-30", "total": 59_086_263_984,
                "lines": [
                    {"name": "Land rates", "printed_name": "Land Rates", "amount": 51_339_825_801},
                    {"name": "Kenya Power", "printed_name": "Way Leaves-Kplc", "amount": 5_643_993_600},
                ],
            },
        },
    },
    "national_2025_26": {
        "stages": {
            "page": 56,
            "quotes": ["The approved gross national government budget at the beginning of FY 2025/26 amounted to "
                       "Kshs.4.69 trillion, revised to Kshs.5.50 trillion in Supplementary Estimates I and "
                       "Kshs.5.27 trillion in Supplementary Estimates II"],
            "stages": [
                {"stage": "original", "label": "Approved, July 2025", "amount": 4_690_000_000_000},
                {"stage": "first_revision", "label": "First change", "amount": 5_500_000_000_000},
                {"stage": "second_revision", "label": "Second change", "amount": 5_270_000_000_000},
            ],
        },
        "unpaid_bills": {
            "as_of": "2026-06-30", "total": 475_526_854_971, "ministries": 109_895_199_048,
            "state_companies": 365_631_655_922, "year_before": 557_329_336_125, "page": 89,
            "quotes": ["475,526,854,971"],
        },
    },
    "national_2024_25": {
        "stages": {
            "page": 53,
            "quotes": ["The approved gross budget for the FY 2024/2025 amounted to Kshs.4.49 trillion, revised to "
                       "Kshs.4.37 trillion in Supplementary Estimates I, Kshs.4.64 trillion in Supplementary "
                       "Estimates II and Kshs.4.37 trillion in Supplementary Estimates III"],
            "stages": [
                {"stage": "original", "label": "Approved, July 2024", "amount": 4_490_000_000_000},
                {"stage": "first_revision", "label": "First change", "amount": 4_370_000_000_000},
                {"stage": "second_revision", "label": "Second change", "amount": 4_640_000_000_000},
                {"stage": "third_revision", "label": "Third change", "amount": 4_370_000_000_000},
            ],
            "year_before": {"year": "2023/24", "amount": 4_430_000_000_000,
                            "quote": "compared to Kshs.4.43 trillion in FY 2023/2024"},
        },
    },
    "national_2026_27_first_3_months": {
        "stages": {
            "page": 53,
            "quotes": ["The approved gross national government budget for FY 2026/27 amounts to Kshs.5.49 trillion"],
            "stages": [
                {"stage": "original", "label": "Approved, July 2026", "amount": 5_490_000_000_000},
            ],
        },
        "unpaid_bills": {
            "as_of": "2026-09-30", "total": 523_720_000_000, "ministries": 105_010_000_000,
            "state_companies": 418_710_000_000, "year_before": None, "page": 80,
            "quotes": ["as of 30 September, 2026 amounted to Kshs.523.72 billion, comprising Kshs.418.71 billion",
                       "Kshs.105.01 billion (20 per cent)"],
        },
    },
}

# ── What ministries promised ────────────────────────────────────────────────

def _aim(sector, page, indicator, label, promised, delivered, *, unit="", at_one_moment=False, absent=None):
    return {"sector": sector, "page": page, "indicator": indicator, "label": label, "promised": promised,
            "delivered": delivered, "unit": unit, "at_one_moment": at_one_moment, "absent": absent}


_NIL = "The report prints a dash: nothing was reported for these three months."
AIMS = {
    "national_2025_26": [
        _aim("education", 122, "Number of learners enrolled in public primary schools",
             "Children in public primary schools", "6,971,542", "5,027,633", at_one_moment=True),
        _aim("education", 122, "Number of learners enrolled in public junior school",
             "Children in public junior schools", "3,552,530", "2,952,950", at_one_moment=True),
        _aim("education", 116, "Number of students enrolled in Public Universities",
             "Students in public universities", "654,987", "661,832", at_one_moment=True),
        _aim("energy-roads-ict", 132, "Number of Bridges Constructed", "Bridges built", "20", "2"),
        _aim("energy-roads-ict", 132, "Number of Km of roads rehabilitated", "Roads repaired", "210", "29.76", unit="km"),
        _aim("energy-roads-ict", 132, "Number of Kilometres (Km) Constructed", "New roads built", "348.93", "789.81", unit="km"),
        _aim("public-administration", 293, "Amount of ordinary Revenue collected (Kshs Billion)",
             "Taxes and other income collected", "2,694.2", "2,568.2", unit="KES billion"),
        _aim("public-administration", 293, "Funds disbursed to MDAs as % of external resources mobilised",
             "Donor money passed on, of every 100", "100", "81", unit="percent", at_one_moment=True),
        _aim("public-administration", 293, "Number of informal sector workers enrolled in the financial year",
             "Informal workers joining a pension", "700,000", "1,495,865"),
        _aim("justice-law-order", 216, "No. of officers trained on basic investigations",
             "Officers trained to investigate", "600", "0"),
        _aim("justice-law-order", 224, "Number of cases resolved by Magistrates’ Courts",
             "Magistrates’ court cases finished", "428,953", "390,674"),
        _aim("justice-law-order", 224, "Number of cases resolved by the High Court",
             "High Court cases finished", "45,000", "47,356"),
        _aim("national-security", 257, "Number of flying hours",
             "Hours flown to guard Kenya’s air space", "550", "291.95", unit="hours"),
        _aim("health", 245, "Number of oncology sessions on (Chemotherapy and radiotherapy)",
             "Cancer treatment sessions", "47,646", "9,173"),
        _aim("health", 246, "Percentage completion rate of the human vaccine fill",
             "Work on the vaccine factory", "70", "40", unit="percent", at_one_moment=True),
        _aim("health", 246, "Number of people currently on ARV", "People on HIV treatment", "1,326,419", "1,337,622",
             at_one_moment=True),
        _aim("agriculture", 102, "Number of soil sample testing reports", "Soil tests for farmers", "5,000", "0"),
        _aim("agriculture", 102, "Area under cotton (Acres)", "Acres of cotton planted", "34,762", "18,852"),
        _aim("agriculture", 102, "Number of farmers facilitated for re-voucher support",
             "Farmers given vouchers again", "750,000", "1,375,288"),
        _aim("environment-water", 162, "% completion of the Kipkarren Dam Water Supply project",
             "Work on a new water supply for Eldoret", "100", "55", unit="percent", at_one_moment=True),
        _aim("social-protection", 339, "Number of persons with disabilities registered",
             "People with disabilities registered", "100,000", "63,723"),
        _aim("social-protection", 339, "Number of older persons supported with cash transfers",
             "Older people sent cash", "1,045,388", "1,149,270", at_one_moment=True),
        _aim("trade-economy", 203, "Number of graduates (short courses)", "Hotel students graduating", "1,200", "918"),
        _aim("trade-economy", 189, "Number of CAIP’s Established", "Industrial parks set up with counties", "25", "34"),
    ],
    "national_2026_27_first_3_months": [
        _aim("education", 119, "Number of learners enrolled in public primary schools",
             "Children in public primary schools", "6,265,111", "5,044,629", at_one_moment=True),
        _aim("education", 119, "Number of learners enrolled in public junior school",
             "Children in public junior schools", "3,621,798", "0", at_one_moment=True,
             absent="The report prints 0, which cannot be the number of children in school."),
        _aim("education", 114, "Number of GoK-sponsored students in public universities financed",
             "University students the state pays for", "74,532", "18,633"),
        _aim("energy-roads-ict", 129, "Number of Bridges Constructed", "Bridges built", "19", "3"),
        _aim("energy-roads-ict", 129, "Number of Km of roads rehabilitated", "Roads repaired", "52", "10", unit="km"),
        _aim("energy-roads-ict", 129, "Number of Kilometres (Km) Constructed", "New roads built", "967", "294", unit="km"),
        _aim("public-administration", 297, "Amount of ordinary Revenue collected (Kshs Billion)",
             "Taxes and other income collected", "2,901.90", "680.60", unit="KES billion"),
        _aim("public-administration", 297, "Funds disbursed to MDAs as % of external resources mobilised",
             "Donor money passed on, of every 100", "100", "45.54", unit="percent", at_one_moment=True),
        _aim("public-administration", 297, "Number of informal sector workers enrolled in the financial year",
             "Informal workers joining a pension", "2,500,000", "193,598"),
        _aim("justice-law-order", 219, "No. of officers trained on basic investigations",
             "Officers trained to investigate", "1,200", "-", absent=_NIL),
        _aim("justice-law-order", 227, "Number of cases resolved by Magistrates’ Courts",
             "Magistrates’ court cases finished", "107,238", "25,071"),
        _aim("justice-law-order", 227, "Number of cases resolved by the High Court",
             "High Court cases finished", "12,500", "11,750"),
        _aim("national-security", 263, "No. of students trained", "Students trained by the military", "1,200", "1,524"),
        _aim("health", 251, "Number of oncology sessions (Chemotherapy and radiotherapy)",
             "Cancer treatment sessions", "40,590", "4,053"),
        _aim("health", 252, "Percentage completion rate of the human vaccine fill",
             "Work on the vaccine factory", "100", "25", unit="percent"),
        _aim("agriculture", 96, "No.of farmers accessing fertiliser", "Farmers buying cheaper fertilizer",
             "1,264,158", "351,422"),
        _aim("agriculture", 96, "Area under cotton (Acres)", "Acres of cotton planted", "38,243", "-", absent=_NIL),
        _aim("agriculture", 96, "Number of farmers reached with TIMPs", "Farmers shown new methods", "500,000", "112,484"),
        _aim("environment-water", 161, "% completion of the Kipkarren Dam Water Supply project",
             "Work on a new water supply for Eldoret", "100", "100", unit="percent", at_one_moment=True),
        _aim("social-protection", 342, "No. of households with PWSDs supported with cash",
             "Homes with a disabled person sent cash", "63,939", "62,654", at_one_moment=True),
        _aim("social-protection", 341, "No. of community groups registered under CDMIS",
             "Community groups registered", "100,253", "30,870"),
        _aim("trade-economy", 206, "No. international arrivals (million)", "Visitors from abroad", "3", "0.79",
             unit="million"),
    ],
}


# ── Reading ─────────────────────────────────────────────────────────────────

def _repair_repeated_sector_total(grouped: Dict[str, List[dict]], groups: Dict[str, dict]) -> None:
    """Table 4.154 of 2026/27's first quarter ends with the whole health group's total, not its own office's."""
    offices, sector = grouped["health"], groups["health"]
    office = next(o for o in offices if o["name"].startswith("Public Health"
                  ) or "Public Health" in o["name"])
    others = [o for o in offices if o is not office]
    if abs(office["given"] - sector["given"]) > 100_000:
        raise ReportTableError("the first-quarter Public Health total is not the repeated sector total")
    office["given"] = sum(line["given"] for line in office["lines"])
    office["spent"] = sum(line["spent"] for line in office["lines"])
    office["lines_add_up"] = True
    office["note"] = ("The report’s own total row repeats the whole health group’s total. "
                      "This is the sum of the lines above it.")
    for field in ("given", "spent"):
        if abs(office[field] + sum(o[field] for o in others) - sector[field]) > 1_000_000:
            raise ReportTableError(f"health does not add up after the repair: {field}")


CENSUS = {
    "file": "census.pdf",
    "sha256": "740093a7e0d3a2f34bc85bebfe343c3b45e6b8401a394470f191d281b280ae4e",
    "title": "2019 Kenya Population and Housing Census, Volume I: Population by County and Sub-County",
    "url": "https://www.knbs.or.ke/wp-content/uploads/2023/09/"
           "2019-Kenya-population-and-Housing-Census-Volume-1-Population-By-County-And-Sub-County.pdf",
    "published": "2019-11",  # the cover gives a month, not a day
}


def build_census(path: Path) -> dict:
    """The 2019 count of people, by county: what "per person" divides by."""
    import pdfplumber

    from seeding.extractors.knbs_census_population import extract_census_population

    with pdfplumber.open(path) as pdf:
        census = extract_census_population(pdf)
    counties = {county_slug(row.county): row.total for row in census.counties}
    if set(counties) != set(COUNTY_SLUGS) or sum(counties.values()) != census.national_total:
        raise ReportTableError("the census table does not cover 47 counties and add up")
    return {"year": 2019, "table": "Table 2.2", "page": census.page, "counties": counties,
            "printed_total": census.national_total}


def by_hand(key: str) -> ByHand:
    """Everything a person wrote for this report."""
    return ByHand(
        misprints=MISPRINTS.get(key, ()), not_reported=NOT_REPORTED.get(key, ()), nil=NIL.get(key, {}),
        notes=COUNTY_NOTES.get(key, ()), quoted=QUOTED.get(key, {}), aims=AIMS.get(key, ()), without=WITHOUT.get(key, ()),
        repair=_repair_repeated_sector_total if key == "national_2026_27_first_3_months" else None)


def read(path: Path, key: str) -> dict:
    """What the reader makes of it, in the shape of the file. A file has no count of pages and no list of promises kept."""
    meta = REPORTS[key]
    reading = read_report(path, kind=meta["level"], year=meta["year"], part=meta["part"] or "", by_hand=by_hand(key))
    if reading.body is None:
        raise SystemExit(f"{path.name}: {reading.checks[-1]}")
    body = {name: part for name, part in reading.body.items() if name not in ("page_count", "promises_kept")}
    return body


def build(folder: Path, keys: Optional[List[str]] = None) -> None:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for key in keys or [*REPORTS, "census_2019"]:
        meta = dict(CENSUS if key == "census_2019" else REPORTS[key])
        path = folder / meta.pop("file")
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        if digest != meta["sha256"]:
            raise SystemExit(f"{path.name}: SHA-256 {digest}, expected {meta['sha256']}")
        document = {"schema": 1, "key": key, "publisher": "Controller of Budget", "money_unit": "KES",
                    **meta, "bytes": path.stat().st_size}
        if key == "census_2019":
            document["publisher"] = "Kenya National Bureau of Statistics"
            del document["money_unit"]
            document.update(build_census(path))
        else:
            assert (meta["covers_from"], meta["covers_to"]) == dates_of(meta["year"], meta["part"] or "")
            document.update(read(path, key))
        target = OUTPUT / f"{key}.json"
        target.write_text(json.dumps(document, ensure_ascii=False, indent=1, sort_keys=False) + "\n")
        print(f"{key}: {target.stat().st_size:,} bytes")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    build(Path(sys.argv[1]), sys.argv[2:] or None)
