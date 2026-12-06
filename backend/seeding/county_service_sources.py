"""Exact county service programme editions and their publication limits."""

from dataclasses import dataclass
from decimal import Decimal
from hashlib import file_digest, sha256
import json
from pathlib import Path
import re

from services.response_receipts import acquisition_is_intact, copy_receipt, seal_receipt

PARSER = "county-service-programme-receipts-v1"
PERIOD = "FY 2025/26"
END = "2026-06-30"


@dataclass(frozen=True)
class Edition:
    county: str
    code: str
    title: str
    url: str
    sha256: str
    size: int
    pages: tuple


MAKUENI = Edition(
    "Makueni", "017", "Makueni County Annual Budget Implementation Report FY 2025/26",
    "https://makueni.go.ke/sandbox/site/files/2023/10/MAKUENI-COUNTY-FY-202526-ANNUAL-BUDGET-IMPLEMENTATION-REPORT-SUBMITTED-ON-31.07.-2026.pdf",
    "3781b1541084d1359589f0671c9c8e6aa0c88c9498f2229a5b1113c33a025886", 5977424, (29, 30, 31, 77, 110, 133),
)
MOMBASA = Edition(
    "Mombasa", "001", "Mombasa County Budget Review and Outlook Paper 2026",
    "https://web.mombasa.go.ke/download/mombasa-county-budget-review-and-outlook-paper-cbrop-2026/?wpdmdl=8730",
    "0525d6aaa3cd66e9fac9ae78d620ae86e07347f55e7fa50d53ccee67af518159", 8327928, (36, 37, 39, 50),
)
MOMBASA_Q4 = Edition(
    "Mombasa", "001", "Mombasa County Budget Implementation Review Report Q4 FY 2025/26",
    "https://web.mombasa.go.ke/download/mombasa-county-budget-implementation-report-q4-2025-2026/?wpdmdl=8703",
    "0b63ef234586186b57f232ce82432e2c096d5b90cee6b348cd2f89bada45d271", 5464712, (40,),
)
MAKUENI_PBB = Edition(
    "Makueni", "017", "Makueni County Approved FY 2025/26 Second Supplementary Programme Based Budget",
    "https://makueni.go.ke/sandbox/site/files/2023/10/Makueni-County-Approved-FY-202526-Supplementary-2-Program-Based-Budget-on-13th-April-2026-.pdf",
    "9e6ffa8873bee5f03d3cec90e27128da6a493131e47bbb54d1d9363810506c59", 5571425, (22, 23, 104),
)
NYANDARUA = Edition(
    "Nyandarua", "018", "Nyandarua Fourth Quarter Budget Implementation Report FY 2025/26",
    "https://www.nyandarua.go.ke/wp-content/uploads/2026/09/Q4-Budget-Implementation-Report-for-2025-26-FY-1.pdf",
    "f0064a4067620be9c47cabd1e7593bf52bc388f3887d3df41a700fcd878bb39a", 2298820, (1, 19, 22, 24),
)
NYANDARUA_MANIFEST = "c86f471b95dea64181e6cfd5eb63b1fba42d7724f44dd15adb68c58ce5b3a8ab"
NYERI = Edition(
    "Nyeri", "019", "Nyeri County Budget Review and Outlook Paper 2026 (approved)",
    "https://www.nyeri.go.ke/wp-content/uploads/2026/10/APPROVED-CBROP-2026-WL.pdf",
    "4e8113f82348e2be5367291752d57a43f1d3940679eda0a51381b5a59c47764b", 1734062,
    (2, 17, 18, 19, 20, 21, 23, 24),
)
MAKUENI_CBROP = Edition(
    "Makueni", "017", "Makueni County Budget Review and Outlook Paper 2026 (October submission)",
    "https://makueni.go.ke/sandbox/site/files/2023/10/2026-MAKUENI-COUNTY-BUDGET-REVIEW-AND-OUTLOOK-PAPER-ON-14.10.2026-.pdf",
    "c103852ea8d864e492c7f26bf95e7cff6000d7fc112c41a61dfaa8813b0db885", 3468826, (14, 25, 26, 29, 59),
)
PUBLISHED_EDITIONS = (NYANDARUA, NYERI, MAKUENI_CBROP)
PUBLISHED_MANIFESTS = {
    NYANDARUA: NYANDARUA_MANIFEST,
    NYERI: "0ea2c1fa5cd58d268434caf0b56512c2d00e951c49bcbeee5c91d12b70e7f1cf",
    MAKUENI_CBROP: "22733b0d57d15aa56aa798e65c92e08ce0cd81512fc3aefaba386fad2ccd77f7",
}
PUBLISHED_SEARCH_PAGES = {NYANDARUA: 22, NYERI: 21, MAKUENI_CBROP: 26}
EDITIONS = (MAKUENI, MOMBASA, MOMBASA_Q4, MAKUENI_PBB)
_NUM = re.compile(r"(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d+)?\Z")


def _source_amount(cell, scale=1):
    if not isinstance(cell, str) or not _NUM.fullmatch(cell.strip()):
        raise ValueError("County service amount missing or malformed")
    value = Decimal(cell.replace(",", "")) * scale
    if value != value.to_integral_value():
        raise ValueError("County service amount incompatible with declared unit")
    return int(value)


def _words(value):
    return " ".join((value or "").casefold().split())


def _require(page, *phrases):
    text = _words(page.extract_text())
    if any(_words(phrase) not in text for phrase in phrases):
        raise ValueError("County service period, column, units or basis changed")


def _find(table, label, column):
    indices = [index for index, row in enumerate(table) if _words(row[column]) == _words(label)]
    if len(indices) != 1:
        raise ValueError(f"Missing or ambiguous county service row: {label}")
    return indices[0]


def _pair(row, columns, scale=1):
    return tuple(_source_amount(row[i], scale) for i in columns)


def _observation(edition, name, table, page, columns, amounts, basis, *, stage, notes, totals=None,
                 row_label=None, precision=1):
    if totals is None:
        budget_rec, budget_dev, actual_rec, actual_dev = amounts
        totals = (budget_rec + budget_dev, actual_rec + actual_dev)
    return {
        "country": "KEN", "county_code": edition.code, "county_name": edition.county,
        "period": PERIOD, "as_at": END if totals[1] is not None else None, "unit": "KES",
        "precision_kes": precision,
        "published_scope": name, "stage": stage, "actual_basis": basis,
        "approved_budget_kes": totals[0], "actual_expenditure_kes": totals[1],
        "components_kes": dict(zip(("budget_recurrent", "budget_development", "actual_recurrent", "actual_development"),
                                   amounts, strict=True)) if amounts is not None else None,
        "locator": {"page": page, "table": table, "row": row_label or name, "columns": columns},
        "notes": notes,
    }


def _makueni(pages):
    _require(pages[30], "Table 9:Departmental Expenditure", "2025/26 (Kshs.)",
             "Expenditure (including accrued expenditure)", "as of 30th June 2026 (Kshs.)")
    _require(pages[31], "2025/26 (Kshs.)", "Expenditure (including accrued expenditure)",
             "as of 30th June 2026 (Kshs.)")
    table = pages[31].extract_tables()[0]
    road_name = "Road Transport"
    ecde_name = "Early childhood development education"
    road = _pair(table[_find(table, road_name, 0)], (2, 5, 8, 11))
    early = _pair(table[_find(table, ecde_name, 0)], (2, 5, 8, 11))
    _require(pages[133], "Table 58:", "Supplementary Budget(2)", "June 30th, 2026")
    detail = pages[133].extract_tables()[0]
    if road != _pair(detail[_find(detail, road_name, 0)], (6, 9, 12, 15)):
        raise ValueError("Makueni duplicate Road Transport programme disagrees")
    _require(pages[77], "Table 39:", "2025/26 (Kshs.)", "2026 (Kshs.)")
    detail = pages[77].extract_tables()[0]
    ecde_row = _find(detail, "Early childhood education", 0)
    columns = (3, 6, 9, 12)
    details = [_source_amount((detail[ecde_row][i] or "") + (detail[ecde_row + 1][i] or "")) for i in columns]
    if early != tuple(details):
        raise ValueError("Makueni duplicate early-childhood programme disagrees")

    columns = "Gross Approved Estimates and expenditure including accrued expenditure, Recurrent and Development"
    rows = [
        _observation(MAKUENI, road_name, "Table 9", 31, columns, road, "including_accrued",
                     stage="withheld_conflicting",
                     notes="Annual Table 58, PDF p.133, agrees. Approved Supplementary II PDF pp.22 and 104 differ by KES 40,000."),
        _observation(MAKUENI, ecde_name, "Table 9", 31, columns, early, "including_accrued",
                     stage="named_programme", notes="Early childhood programme only. Matched Table 39 amounts, PDF p.77."),
    ]
    _require(pages[29], "Table 8: Departmental Expenditures", "FY 2025/26", "30th June, 2026")
    table = pages[29].extract_tables()[1]
    primary = _pair(table[_find(table, "Health Services", 1)], (4, 19))
    _require(pages[110], "Table 48: Health Department Summary", "2025/26", "June 2026")
    table = pages[110].extract_tables()[0]
    competing = _pair(table[_find(table, "Total Budget", 0)], (4, 5))
    for page, label, amounts in (
        (29, "Table 8", primary), (110, "Table 48", competing),
    ):
        rows.append(_observation(
            MAKUENI, "Health Services department", label, page, "Supplementary Budget (2) and year-end expenditure",
            None, "publisher_reported", stage="withheld_conflicting", totals=amounts,
            row_label="Health Services" if page == 29 else "Total Budget",
            notes="The approved budget and actual totals differ between the two department tables in this edition.",
        ))
    return rows


def _mombasa_programme(table, label):
    start = _find(table, label, 0) if any(_words(row[0]) == _words(label) for row in table) else _find(table, label, 1)
    recurrent, development = table[start:start + 2]
    cells = ("RECURRENT" in recurrent, "DEVELOPMENT" in development)
    if cells != (True, True):
        raise ValueError("Mombasa named programme lacks paired recurrent and development cells")
    # Unmerged and merged rows use a different physical grid. Resolve the
    # known layout by its programme-label position and its expenditure type.
    recurrent_columns = (9, 12) if recurrent[3] == "RECURRENT" else (10, 13)
    development_columns = (9, 12) if development[3] == "DEVELOPMENT" else (10, 13)
    rec_budget, rec_spent = _pair(recurrent, recurrent_columns)
    dev_budget, dev_spent = _pair(development, development_columns)
    return rec_budget, dev_budget, rec_spent, dev_spent


def _mombasa(pages):
    _require(pages[50], "cash basis was used", "expenditure was not captured within the IFMIS system")
    for number in (36, 37, 39):
        _require(pages[number], "Final Approved Budget FY", "Comparable Basis", "2025/2026")
    tables = {number: pages[number].extract_tables()[0] for number in (36, 37, 39)}
    columns = "Final Approved Budget and Actual on Comparable Basis, Recurrent and Development"
    observations = []
    for number, label, notes in (
        (37, "Roads Infrastructure Development", "Named roads infrastructure programme. Transportation Management and Public Works are separate programmes."),
        (39, "Early Childhood Education", "Named early childhood programme. Vocational Training, Child Care and Elimu Fund are separate."),
    ):
        observations.append(_observation(
            MOMBASA, label, "Table 16", number, columns, _mombasa_programme(tables[number], label),
            "cash_comparable", stage="named_programme", notes=notes,
        ))
    health = tables[36]
    start = _find(health, "3017: HEALTH SERVICES", 0)
    components = [
        _mombasa_programme(health, label) for label in (
            "Administration Unit", "Clinical and Curative Health Services", "Preventive and Promotive Health services",
            "Special Programs", "Coast General Teaching and Referral Hospital",
        )
    ]
    combined = tuple(map(sum, zip(*components, strict=True)))
    totals = _pair(health[start + 11], (10, 13))
    if (combined[0] + combined[1] - totals[0], combined[2] + combined[3] - totals[1]) != (1, 0):
        raise ValueError("Mombasa health vote has an unexpected component difference")
    observations.append(_observation(
        MOMBASA, "Health Services vote", "Table 16", 36, columns, combined,
        "cash_comparable", stage="withheld_incomplete", totals=totals, row_label="3017: HEALTH SERVICES subtotal",
        notes="The budget components are one shilling above the printed total. PDF p.50 reports incomplete Facility Improvement Fund spending in IFMIS.",
    ))
    return observations


def _mombasa_q4(pages):
    page = pages[40]
    _require(page, "Table 15.1:", "FY 2025/26", "Millions)", "Annual FY 2025/26 Programme Performance return")
    table = page.extract_tables()[0]
    amounts = _pair(table[_find(table, "Health Services", 0)], (1, 2, 3, 6), 1_000_000)
    return [_observation(
        MOMBASA_Q4, "Health Services department", "Table 15.1", 40,
        "Recurrent and Development Budget and Expenditure, KSh million", amounts,
        "county_programme_return", stage="withheld_incomplete", row_label="Health Services",
        precision=10_000, notes="This earlier county return differs from the later CBROP cash figure.",
    )]


def _makueni_pbb(pages):
    rows = []
    for number, label, heading in (
        (22, "Road transport", "Budget Summary – Summary by Programme"),
        (23, "Early childhood education", "Department Programme/ Sub Programme"),
        (104, "Road transport", "Summary of Expenditure by Programmes"),
    ):
        page = pages[number]
        _require(page, heading, "FY 2025/26", "Budget(2)")
        match = [
            line for line in page.extract_text().splitlines()
            if line.casefold().startswith("sp") and f" {label.casefold()} " in line.casefold()
        ]
        if len(match) != 1:
            raise ValueError("Missing or ambiguous Makueni supplementary programme row")
        # The reviewed layouts both end with two projected-year columns.
        approved = _source_amount(match[0].split()[-3])
        table = "Table 4" if number < 100 else "Section 12.6 programme summary"
        rows.append(_observation(
            MAKUENI_PBB, label, table, number, "FY 2025/26 Revised Budget (2) Estimates",
            None, "no_actual_in_budget_book", totals=(approved, None), stage="supporting_budget_only",
            notes="Budget-book amount only. Road Transport has conflicting totals across the two schedules.",
        ))
    return rows


def publisher_for(edition):
    return "County Government of Nyandarua" if edition == NYANDARUA else f"{edition.county} County Treasury"


def reviewed_nyandarua_manifest(rows):
    return reviewed_public_manifest(NYANDARUA, rows)


def reviewed_public_manifest(edition, rows):
    if not isinstance(rows, list) or len(rows) != 3:
        return False
    canonical = json.dumps(rows, sort_keys=True, separators=(",", ":")).encode()
    return sha256(canonical).hexdigest() == PUBLISHED_MANIFESTS[edition]


def reviewed_public_receipt(edition, receipt):
    if not isinstance(receipt, dict) or not isinstance(receipt.get("byte_check"), dict):
        return False
    return (
        receipt.get("parser_version") == PARSER and receipt.get("source_kind") == "pdf"
        and receipt.get("status") == 200 and receipt.get("request_url") == edition.url
        and receipt.get("response_url") == edition.url and receipt.get("byte_size") == edition.size
        and receipt.get("digest") == edition.sha256 and receipt.get("storage_key") == edition.sha256
        and receipt["byte_check"].get("status") == "matched" and receipt["byte_check"].get("sha256") == edition.sha256
        and reviewed_public_manifest(edition, receipt.get("observations"))
    )


def _nyandarua(pages):
    _require(pages[1], "County Government of Nyandarua", "2025/26 FY Fourth Quarter Budget Implementation Report",
             "Implementation status as at 30th June 2026")
    _require(pages[19], "Table 9: summary of expenditures", "Expenditure in Kes.",
             "Table 10: Budget Execution By Programmes and Sub-Programmes Report As At 30th June 2026 (Fy 2025-26)",
             "Recurrent Development Recurrent Development")
    summary = pages[19].extract_tables()[0]
    development = summary[_find(summary, "Development", 0)]
    tables = {number: pages[number].extract_tables()[0] for number in (22, 24)}
    for number in tables:
        _require(pages[number], "Sub-Programme Approved Estimates Actual Expenditure as of",
                 "30th June, 2026")
    executive = tables[24][_find(tables[24], "Grand Total", 1)]
    if _pair(development, (3, 6)) != _pair(executive, (10, 16)):
        raise ValueError("Nyandarua programme and executive development columns disagree")

    selected = (
        ("health", "Health infrastructure and equipment", "Infrastructure and Equipment", 22, 3,
         "Named infrastructure and equipment row. Other health programmes are reported separately."),
        ("education", "Early childhood development education", "ECDE", 22, 4,
         "ECDE line only. Youth training and other education-related rows are separate."),
        ("roads", "Road transport", "Transport (Including fuel level, General Administration & Support Services)", 24, 3,
         "The row includes a fuel line, general administration and support services. Public Works has a separate row."),
    )
    report = []
    for service, name, label, number, column, notes in selected:
        table = tables[number]
        amounts = _pair(table[_find(table, label, column)], (column + 6, column + 12))
        report.append({
            **_observation(
                NYANDARUA, name, "Table 10", number,
                "Approved Estimates — Development Expenditure and Actual Expenditure — Development Expenditure",
                None, "county_reported_development", stage="named_programme", totals=amounts,
                row_label=label, notes=notes,
            ),
            "service": service,
            "coverage": "selected_development_programme",
        })
    return report


def _nyeri(pages):
    _require(pages[2], "County Government of Nyeri", "County Budget Review and Outlook Paper 2026", "September 2026")
    _require(pages[17], "Table 4 : Performance of Recurrent Budget in FY 2025/26",
             "Revised Actual Deviation Performance", "(Kshs) (Kshs) (Kshs)")
    _require(pages[18], "Table 5: Performance of the Development Budget in FY 2025/26",
             "figures on the tables may change slightly due to year-end adjustments")
    _require(pages[19], "Table 6: Performance of the Budget by Programme and Sub-Programme FY 2025/26")
    department = "Health Services and Public Health"
    _require(pages[20], department)

    columns = (6, 9, 12, 15)
    tables = {}
    for number in (21, 23, 24):
        _require(pages[number], "Approved Budget Estimates Actual Expenditure Percentage Performance",
                 "Recurrent Development Recurrent Development Recurrent Development")
        tables[number] = pages[number].extract_tables()[0]

    health_table = tables[21]
    start = _find(health_table, "Health Services", 0)
    tail = health_table[start:]
    subtotal = _find(tail[:16], "Total", 4)
    total = _pair(tail[subtotal], (7, 10, 13, 16))
    leaves = [_pair(row, columns) for row in tail[:subtotal] if row[columns[0]]]
    if len(leaves) != 3 or tuple(map(sum, zip(*leaves, strict=True))) != total:
        raise ValueError("Nyeri Health Services programme leaves no longer reconcile")

    recurrent, development = [pages[number].extract_tables()[5] for number in (17, 18)]
    rec_check = _pair(recurrent[_find(recurrent, department, 0)], (3, 4))
    dev_check = _pair(development[_find(development, department, 0)], (4, 5))
    if rec_check != (total[0], total[2]) or dev_check[0] != total[1] or dev_check[1] - total[3] != 2:
        raise ValueError("Nyeri published Health Services comparison changed")

    education_table = tables[23]
    start = _find(education_table, "Education, Training and Devolution", 1)
    ecde = education_table[_find(education_table, "ECDE Manage ment", 3)]
    if education_table[start + 1] != ecde:
        raise ValueError("Nyeri ECDE Management scope changed")

    roads_table = tables[24]
    start = _find(roads_table, "Roads, Transport, Public Works, Infrastructure and Energy", 1)
    tail = roads_table[start + 1:]
    roads = tail[:_find(tail[:30], "Total", 4)]
    row_index = _find(roads, "County", 4)
    if " ".join(_words(row[4]) for row in roads[row_index:row_index + 7]) != "county access and feeder roads improve ment":
        raise ValueError("Nyeri County access and feeder roads improvement scope changed")

    selection = (
        ("health", department, 21, total,
         "Department programme subtotal. The county reports the Health Services Fund separately for revenue."),
        ("education", "ECDE Management", 23, _pair(ecde, columns),
         "Includes the ECDE Management programme. The education vote reports shared support, donor support and youth training separately."),
        ("roads", "County access and feeder roads improvement", 24, _pair(roads[row_index], columns),
         "County access and feeder roads improvement programme. Shared support, buildings and bridges, energy and municipal works are outside this row."),
    )
    report = []
    for service, scope, number, amounts, notes in selection:
        row = _observation(NYERI, scope, "Table 6", number,
                           "Approved Budget Estimates and Actual Expenditure — Recurrent and Development",
                           amounts, "county_reported", stage="named_programme", notes=notes)
        row.update(service=service, coverage="selected_county_programme")
        if service == "health":
            row["development_actual_comparison"] = {
                "table": "Table 5", "page": 18, "reported_kes": dev_check[1],
                "difference_kes": dev_check[1] - total[3],
            }
        report.append(row)
    return report


def _makueni_cbrop(pages):
    _require(pages[14], "2026 County Budget Review and Outlook Paper (CBROP)",
             "performance of the FY 2025/26")
    _require(pages[25], "FY 2025/26", "Revised Budget 2", "at 30th June")
    _require(pages[29], "Table 8: Expenditures per economic classification",
             "Health Services 4,239,644,231", "4,142,637,944")
    _require(pages[59], "total health sector expenditure for FY 2025/26 was Kshs 4,084,581,041")
    page = pages[26]
    _require(page, "Table 7: Expenditure by Programme and Sub Programmes",
             "FY 2025/26 Approved Budget Actual Expenditure as at 30th",
             "June 2026", "Recurrent Development Recurrent Development")
    table = page.extract_tables()[0]
    fields = (
        ("health", "Health Services", "Preventive and promotive health care services",
         (7, 10, 13, 16), "SP3. 1 Preventive and promotive health care",
         "One named health programme. Department and sector actuals differ across the reports."),
        ("education", "ICT, Education and Internship", "Early childhood development education",
         (7, 9, 13, 16), "SP2.1 : Early childhood development education",
         "Early childhood education programme only. Shared administration, training, ICT and internships are separate."),
        ("roads", "Infrastructure, Transport, Public works , Housing & Energy", "Road Transport",
         (7, 10, 13, 16), "SP2.1 : Road transport",
         "Road Transport sub-programme. Other infrastructure, energy and municipal budgets are separate."),
    )
    boundaries = sorted(_find(table, department, 1) for _, department, *_ in fields) + [len(table)]
    sections = {table[start][1]: table[start + 1:end] for start, end in zip(boundaries[:-1], boundaries[1:], strict=True)}
    report = []
    for service, department, name, columns, label, notes in fields:
        section = sections[department]
        row = section[_find(section, name, 1)]
        if _words(row[4]) != _words(label):
            raise ValueError(f"Makueni Table 7 programme scope changed: {name}")
        observation = _observation(
            MAKUENI_CBROP, name, "Table 7", 26,
            "FY 2025/26 Approved Budget and Actual Expenditure at 30 June 2026 — Recurrent and Development",
            _pair(row, columns), "county_reported", stage="named_programme", notes=notes,
        )
        observation.update(service=service, coverage="selected_county_programme")
        if service == "roads":
            observation["approved_budget_comparison"] = {
                "url": MAKUENI_PBB.url, "sha256": MAKUENI_PBB.sha256, "page": 104,
                "table": "Section 12.6", "reported_kes": 495_449_946, "difference_kes": 40_000,
            }
        report.append(observation)
    return report


def acquire(client, directory: Path, editions=EDITIONS):
    import pdfplumber

    readers = dict(zip((*EDITIONS, *PUBLISHED_EDITIONS),
                       (_makueni, _mombasa, _mombasa_q4, _makueni_pbb, _nyandarua, _nyeri, _makueni_cbrop), strict=True))
    for n, edition in enumerate(editions):
        path = directory / f"{n}.pdf"
        client.download_to_file(edition.url, path, max_seconds=90, max_bytes=edition.size)
        receipt = client.download_receipt(edition.url)
        with path.open("rb") as stream:
            digest = file_digest(stream, "sha256").hexdigest()
        if (digest != edition.sha256 or not acquisition_is_intact(receipt)
                or receipt["digest"] != edition.sha256 or receipt["byte_size"] != edition.size
                or receipt["request_url"] != edition.url or receipt["response_url"] != edition.url
                or receipt["status"] != 200 or receipt["byte_check"]["status"] != "matched"):
            raise ValueError(f"Reviewed county service edition authentication failed: {edition.title}")
        with pdfplumber.open(path) as pdf:
            rows = readers[edition]({number: pdf.pages[number - 1] for number in edition.pages})
        if edition in PUBLISHED_EDITIONS and not reviewed_public_manifest(edition, rows):
            raise ValueError(f"{edition.county} manifest differs from its three reviewed observations")
        yield edition, seal_receipt(copy_receipt(receipt, parser_version=PARSER), rows)
