"""The audit records routes: findings, counts, verdicts, ministries, daily words."""
import json
import re
from datetime import datetime, timezone

import pytest

from models import (Audit, Country, DocumentStatus, DocumentType, Entity, EntityType,
                    FiscalPeriod, Severity, SourceDocument)
from services import audit_accounts, audit_plain_words, audit_records

EXECUTIVES = "https://www.oagkenya.go.ke/wp-content/uploads/2026/05/AUDITOR-GENERALS-REPORT-ON-COUNTY-GOVERNMENTS-COUNTY-EXECUTIVES-2024-2025-1.pdf"
EXECUTIVES_BEFORE = "https://www.oagkenya.go.ke/wp-content/uploads/2025/02/GREEN-BOOK-EXECUTIVES-2024-FINAL-5.3.2025-SIGNED.pdf"
VOLUMES_2021 = ("https://www.oagkenya.go.ke/wp-content/uploads/2023/02/REPORT-OF-THE-AUDITOR-GENERAL-FOR-THE"
                "-COUNTY-GOVERNMENTS-FOR-THE-YEAR-2020-2021-_VOLUME-")
NATIONAL = "https://www.oagkenya.go.ke/wp-content/uploads/2026/05/AUDITOR-GENERALS-REPORT-ON-NATIONAL-GOVERNMENT-2024-2025.pdf"
WHOLE = {"last_paragraph": 2819, "missing_paragraphs": 0}
ROUTE = "/api/v1/audit-records"
WORDS = audit_plain_words.FOLDER


@pytest.fixture()
def records(db_session, seed_country, tmp_path, monkeypatch):
    """A few findings from three real volumes, and an empty words folder."""
    monkeypatch.setattr(audit_plain_words, "FOLDER", tmp_path)
    audit_plain_words._entries.cache_clear()
    audit_records._earlier_names.cache_clear()

    def doc(url, meta=None):
        row = SourceDocument(country_id=seed_country.id, publisher="OAG", title="Report", url=url,
                             fetch_date=datetime(2026, 12, 1, tzinfo=timezone.utc), meta=meta or {},
                             doc_type=DocumentType.AUDIT, status=DocumentStatus.AVAILABLE)
        db_session.add(row)
        db_session.flush()
        return row

    docs = {"exec": doc(EXECUTIVES), "before": doc(EXECUTIVES_BEFORE),
            "2021 executives": doc(VOLUMES_2021 + "I-COUNTY-EXECUTIVES.pdf"),
            "2021 assemblies": doc(VOLUMES_2021 + "II-COUNTY-ASSEMBLIES.pdf"),
            "nat": doc(NATIONAL, {"extraction_stats": dict(WHOLE)})}
    entities = {}
    for name, kind in (("Tana River County", EntityType.COUNTY), ("Nairobi City County", EntityType.COUNTY),
                       ("State Department for Basic Education", EntityType.MINISTRY)):
        entities[name] = Entity(country_id=seed_country.id, type=kind, canonical_name=name,
                                slug=name.lower().replace(" ", "-"))
    periods = {y: FiscalPeriod(country_id=seed_country.id, label=f"FY{y-1}/{y%100}",
                               start_date=datetime(y - 1, 7, 1), end_date=datetime(y, 6, 30))
               for y in (2021, 2022, 2024, 2025)}
    db_session.add_all([*entities.values(), *periods.values()])
    db_session.flush()

    def add(entity, source, reference, page, title, text, severity=Severity.WARNING, year=2025, auditee=None):
        db_session.add(Audit(
            entity_id=entities[entity].id, period_id=periods[year].id, source_document_id=docs[source].id,
            finding_text=f"{title} {text}", severity=severity, audit_year=year, page_ref=f"p.{page}",
            external_reference=reference, amount=999, publishable=True, status="published_report",
            provenance=[{"title": title, "auditee": auditee}]))
        db_session.commit()

    add("Tana River County", "exec", "OAG-CV-2024/2025-E4-P377", 377, "Unsupported Expenditure",
        "The statement reflects payments of Kshs.900,000,000. Included are unsupported payments"
        " amounting to Kshs.20,000,000.", Severity.CRITICAL, auditee="County Executive of Tana River")
    add("Tana River County", "exec", "OAG-CV-2024/2025-E4-P378", 378, "Weak Fuel Controls",
        "Fuel cards were not assigned to vehicles.", auditee="County Executive of Tana River")
    add("Tana River County", "before", "OAG-CV-2023/2024-E4-P40", 40, "Weak Fuel Controls",
        "Fuel registers were not kept.", year=2024, auditee="County Executive of Tana River")
    add("Nairobi City County", "exec", "OAG-CV-2024/2025-E47-P1286", 624, "Trade and Other Payables",
        "Unsupported payables amounting to Kshs.40,000,000 were noted.",
        auditee="County Executive of Nairobi City")
    add("State Department for Basic Education", "nat", "OAG-BB-2024/2025-V1066-P717", 246,
        "Unsupported Imprests Balance", "Unsupported payments amounting to Kshs.7,000,000 were made.")
    add("State Department for Basic Education", "nat", "OAG-BB-2024/2025-V1066-P742", 255,
        "Bank Records", "The records did not agree.", Severity.INFO)
    yield {"docs": docs, "entities": entities, "add": add, "words": tmp_path}
    audit_plain_words._entries.cache_clear()
    audit_records._earlier_names.cache_clear()


def _get(client, path):
    response = client.get(ROUTE + path)
    assert response.status_code == 200, response.text
    return response.json()


def _words(folder, entries):
    (folder / "2024-25").mkdir(exist_ok=True)
    (folder / "2024-25" / "some.json").write_text(json.dumps({"findings": entries}))
    audit_plain_words._entries.cache_clear()


def test_a_finding_has_the_agreed_shape(client, records):
    first = _get(client, "/findings?county=tana-river&year=2024/25")["findings"][0]
    assert first["key"] == "oag:033e2aa26aa7:p377:377"
    assert (first["level"], first["year"], first["scope"], first["county"], first["group"]) == (
        "serious", "2024/25", "county", "tana-river", None)
    assert first["office"] == "County Executive of Tana River"
    assert first["heading"] == "Unsupported Expenditure"
    assert first["text"].startswith("The statement reflects")
    assert first["plain"] is None
    assert first["amount"] == {"kes": 20_000_000, "label": "Amount in question"}
    assert first["report"]["page"] == 377 and first["report"]["size_mb"] == 13.8
    assert first["report"]["copy_url"] is None


def test_worst_first_or_largest_first_and_none_last(client, records):
    by_level = _get(client, "/findings?year=2024/25")
    assert [f["level"] for f in by_level["findings"]] == ["serious", "warning", "warning"]
    assert by_level["counts"] == {"serious": 1, "warning": 2, "note": 0, "total": 3}
    by_amount = _get(client, "/findings?sort=amount")
    assert by_amount["year"] == "2024/25"  # said, because it was not asked for
    assert [f["amount"] and f["amount"]["kes"] for f in by_amount["findings"]] == [4e7, 2e7, None]


def test_pages_and_level_keep_the_count_of_every_level(client, records):
    body = _get(client, "/findings?level=warning&limit=1&page=2")
    assert (body["total"], body["pages"], len(body["findings"])) == (3, 3, 1)
    assert body["counts"]["serious"] == 1


def test_search_reads_both_the_auditors_and_the_plain_words(client, records):
    assert _get(client, "/findings?q=fuel cards")["total"] == 1
    assert _get(client, "/findings?q=lorries")["total"] == 0
    assert _get(client, "/findings?q=%25%25")["total"] == 0  # a sign is not a wildcard
    _words(records["words"], {"oag:033e2aa26aa7:p378:378": {
        "title": "Fuel for lorries nobody tracked", "happened": "x", "second": None, "answer": None,
        "quote": "Fuel cards were not assigned to vehicles.", "amount": None, "amount_label": None, "parts": None}})
    from main import clear_all_caches
    clear_all_caches()
    found = _get(client, "/findings?q=lorries cards")
    assert found["total"] == 1
    assert found["findings"][0]["plain"]["title"] == "Fuel for lorries nobody tracked"
    assert "amount" not in found["findings"][0]["plain"]


def test_raised_before_is_true_or_unknown(client, records):
    found = {f["heading"]: f["raised_before"]
             for f in _get(client, "/findings?county=tana-river&year=2024/25")["findings"]}
    assert found == {"Unsupported Expenditure": None, "Weak Fuel Controls": True}
    national = _get(client, "/findings?scope=national&office=1066")["findings"]
    assert national[0]["raised_before"] is True  # on the auditor's list of unfixed issues


def test_office_picks_executive_assembly_or_account(client, records):
    records["add"]("Nairobi City County", "exec", "OAG-CV-2024/2025-A47-P9", 9, "Bills", "Late.",
                   auditee="Nairobi City County Assembly")
    assert _get(client, "/findings?office=assembly")["total"] == 1
    assert _get(client, "/findings?office=executive")["total"] == 4
    body = _get(client, "/findings?scope=national&office=1066-3")
    assert body["total"] == 1 and body["findings"][0]["account"] == "1066-3"


@pytest.mark.parametrize("recorded", [True, False])
def test_the_2020_21_volume_says_whose_finding_it_is(client, records, recorded):
    """The live rows of 2020/21 name no office: 1,498 findings were in neither list, and the page gave them all
    to the assembly. Nairobi's Executive also has one about bills it owes the Assembly, which is the Executive's."""
    for volume, page, heading, office in (
        ("2021 executives", 5, "Bills owed to the County Assembly", "County Executive of Nairobi City"),
        ("2021 assemblies", 6, "Bills", "County Assembly of Nairobi City"),
    ):
        records["add"]("Nairobi City County", volume, f"OAG-BB-2020/2021-V47-P{page}", page, heading, "Late.",
                       year=2021, auditee=office if recorded else None)
    for office, heading in (("assembly", "Bills"), ("executive", "Bills owed to the County Assembly")):
        found = _get(client, f"/findings?county=nairobi&year=2020/21&office={office}")["findings"]
        assert [f["heading"] for f in found] == [heading]
        assert found[0]["office"].startswith(f"County {office.title()} of Nairobi")


@pytest.mark.parametrize("volume, before", [("2021 assemblies", True), ("2021 executives", None)])
def test_raised_before_means_by_the_same_office(client, records, volume, before):
    """2020/21 rows name no office, so an assembly's repeated finding was compared with the Executive's."""
    records["add"]("Nairobi City County", volume, "OAG-BB-2020/2021-V47-P7", 7, "Unpaid Bills", "Late.", year=2021)
    records["add"]("Nairobi City County", "exec", "OAG-CV-2021/2022-A47-P9", 9, "Unpaid Bills", "Late.", year=2022,
                   auditee="County Assembly of Nairobi City")
    found = _get(client, "/findings?county=nairobi&year=2021/22&office=assembly")["findings"]
    assert [f["raised_before"] for f in found] == [before]


def test_unknown_places_are_404_and_an_unread_year_is_null_not_zero(client, records):
    for path in ("/findings?county=atlantis", "/findings?scope=national&group=magic",
                 "/findings?year=2024/26", "/ministries/magic", "/verdicts?year=1999/00"):
        assert client.get(ROUTE + path).status_code == 404, path
    body = _get(client, "/findings?scope=national&year=2022/23")
    assert body["total"] is None and body["counts"] is None
    assert body["absent_reason"] == "no_findings_read_for_this_year"


@pytest.mark.parametrize("stats", [None, {}, {"last_paragraph": 999, "missing_paragraphs": 0},
                                   {"last_paragraph": 2819, "missing_paragraphs": 3}])
def test_half_a_report_gives_no_national_counts(client, db_session, records, stats):
    records["docs"]["nat"].meta = {"extraction_stats": stats}
    db_session.commit()
    for path in ("/findings?scope=national", "/counts?scope=national"):
        body = _get(client, path)
        assert body["counts"] is None
        assert body["absent_reason"] == "report_not_read_to_the_end"
    group = _get(client, "/ministries/education")
    assert group["counts"] is None and group["largest_finding"] is None
    assert all(o["counts"] is None for o in group["offices"])
    assert group["verdicts"]["total"] == 26  # the auditor's list does not depend on our reading


def test_counts_by_place_year_and_level(client, records):
    body = _get(client, "/counts")
    assert body["counts"] == {"serious": 1, "warning": 3, "note": 0, "total": 4}
    tana = next(p for p in body["places"] if p["key"] == "tana-river")
    assert [(y["year"], y["total"]) for y in tana["years"]] == [("2024/25", 2), ("2023/24", 1)]
    national = _get(client, "/counts?scope=national&group=education")
    assert {p["key"]: p["counts"]["total"] for p in national["places"]} == {"1066": 1, "1066-3": 1}


def test_verdicts_are_the_auditors_lists(client):
    county = _get(client, "/verdicts")
    assert [(y["year"], y["counts"]["clean"], y["counts"]["parts"], y["counts"]["wrong"])
            for y in county["years"]] == [
        ("2024/25", 1, 44, 2), ("2023/24", 0, 47, 0), ("2022/23", 0, 41, 6),
        ("2021/22", 0, 37, 10), ("2020/21", 1, 38, 8)]
    newest = {p["key"]: p["verdicts"][0] for p in county["places"]}
    assert len(newest) == 47
    assert {k for k, v in newest.items() if v["verdict"] == "wrong"} == {"tana-river", "kericho"}
    assert {k for k, v in newest.items() if v["verdict"] == "clean"} == {"makueni"}
    assert {v["report"]["page"] for v in newest.values()} == {685, 686, 687}
    assert next(p["name"] for p in county["places"] if p["key"] == "muranga") == "Murang'a"
    national = _get(client, "/verdicts?scope=national")
    assert national["years"][0]["counts"] == {
        "clean": 301, "parts": 56, "wrong": 2, "unjudged": 3, "total": 362}
    assert len(national["accounts"]) == 362


def test_the_ten_ministry_groups(client, records):
    body = _get(client, "/ministries")
    assert len(body["groups"]) == 10 and body["verdicts"]["total"] == 362
    assert sum(g["verdicts"]["total"] for g in body["groups"]) == 362
    education = _get(client, "/ministries/education")
    office = next(o for o in education["offices"] if o["id"] == "1066")
    assert (office["verdict"], office["counts"]["total"]) == ("parts", 1)
    assert office["largest_finding"]["amount"]["kes"] == 7_000_000
    assert {p["kind"] for p in education["projects"]} == {"project"}
    unfixed = next(n for n in education["not_yet_fixed"] if n["account"] == "1066")
    assert unfixed["count"] == 8 and unfixed["report"]["page"] == 247
    # No names file in this folder: the auditor's headings still come through.
    assert unfixed["issues"][0]["title"] and {i["plain"] for i in unfixed["issues"]} == {None}


def test_earlier_problems_carry_their_plain_names(client, records, monkeypatch):
    monkeypatch.setattr(audit_plain_words, "FOLDER", WORDS)
    audit_records._earlier_names.cache_clear()
    education = _get(client, "/ministries/education")
    unfixed = next(n for n in education["not_yet_fixed"] if n["account"] == "1066")
    plain = {i["title"]: i["plain"] for i in unfixed["issues"]}
    assert plain["Budgetary Control and Performance"] == "Spending that did not match the budget"
    assert None not in plain.values()
    treasury = _get(client, "/ministries/public-administration")["not_yet_fixed"]
    assert {i["title"]: i["plain"] for n in treasury for i in n["issues"]}["System"] is None


def _entry(quote, amount=20_000_000):
    return {"title": "t", "happened": "h", "second": None, "answer": None, "quote": quote,
            "amount": amount, "amount_label": "No papers", "parts": None}


def test_the_days_words_are_the_same_all_day_and_only_checked_ones(client, db_session, records):
    empty = _get(client, "/daily-words")
    assert empty["county"] is None and empty["absent_reason"] == "no_checked_words_yet"
    _words(records["words"], {
        "oag:033e2aa26aa7:p377:377": _entry("unsupported payments amounting to Kshs.20,000,000"),
        "oag:033e2aa26aa7:p378:378": _entry("words that are not in the report"),
        "oag:033e2aa26aa7:p624:1286": _entry("Unsupported payables", amount=None),
        "oag:d8c72b4fbda2:p246:717": _entry("Unsupported payments amounting to Kshs.7,000,000", amount=7_000_000),
    })
    for day in ("2026-12-23", "2026-12-24", "2026-12-25"):
        one, two = (audit_records.daily_words(db_session, day) for _ in range(2))
        assert one == two
        assert one["county"]["key"] == "oag:033e2aa26aa7:p377:377"
        assert one["county"]["amount"] == {"kes": 20_000_000, "label": "No papers"}
        assert one["national"]["office"] == "State Department for Basic Education"


def test_the_choice_changes_with_the_day(db_session, records):
    _words(records["words"], {
        "oag:033e2aa26aa7:p377:377": _entry("unsupported payments"),
        "oag:033e2aa26aa7:p624:1286": _entry("Unsupported payables", amount=40_000_000),
    })
    picks = {audit_records.daily_words(db_session, f"2026-12-{d}")["county"]["key"] for d in range(10, 26)}
    assert len(picks) == 2


def test_withheld_findings_and_other_countries_stay_out(client, db_session, records):
    row = db_session.query(Audit).filter_by(external_reference="OAG-CV-2024/2025-E4-P378").one()
    row.page_ref, row.publishable = None, False
    other = Country(iso_code="UGA", name="Uganda", currency="UGX", timezone="Africa/Kampala",
                    default_locale="en_UG")
    db_session.add(other)
    db_session.flush()
    records["entities"]["Nairobi City County"].country_id = other.id
    db_session.commit()
    assert _get(client, "/findings?year=2024/25")["total"] == 1


def test_no_route_holds_a_sum(client, records):
    """Every money value belongs to one finding."""
    for path in ("/findings", "/counts", "/ministries", "/ministries/education",
                 "/verdicts", "/counts?scope=national"):
        body = _get(client, path)
        names = set(re.findall(r'"([a-z_]*(?:amount|kes|flagged|questioned|waste)[a-z_]*)":', json.dumps(body)))
        assert names <= {"amount", "amount_label", "kes"}, (path, names)


def test_reading_more_findings_costs_no_more_queries(client, db_session, records):
    from sqlalchemy import event
    seen = []
    engine = db_session.get_bind().engine

    def record(_c, _cur, sql, *_):
        seen.append(sql)

    event.listen(engine, "before_cursor_execute", record)
    try:
        audit_records.findings(db_session, scope="county")
        few = len(seen)
        event.remove(engine, "before_cursor_execute", record)
        for n in range(30):
            records["add"]("Nairobi City County", "exec", f"OAG-CV-2024/2025-E47-P{2000 + n}", 600, "Bills", "Late.")
        seen.clear()
        event.listen(engine, "before_cursor_execute", record)
        audit_records.findings(db_session, scope="county")
        assert len(seen) == few
    finally:
        if event.contains(engine, "before_cursor_execute", record):
            event.remove(engine, "before_cursor_execute", record)


def test_every_verdict_file_agrees_with_its_own_counts():
    for year in audit_accounts.national_years():
        report = audit_accounts.national_report(year)
        found = audit_records._verdict_counts(a["verdict"] for a in report["accounts"])
        assert {k: found[k] for k in report["counts"]} == report["counts"]


def test_a_persons_sum_the_finding_does_not_print_is_never_shown(client, db_session, records):
    """The words at a place can change when a report is read again."""
    key = "oag:033e2aa26aa7:p377:377"
    _words(records["words"], {key: _entry("unsupported payments", amount=8_443_652_216)})
    first = _get(client, "/findings?county=tana-river&year=2024/25")["findings"][0]
    assert first["key"] == key
    assert first["amount"] == {"kes": 20_000_000, "label": "Amount in question"}
    assert audit_records.daily_words(db_session, "2026-12-23")["county"] is None
