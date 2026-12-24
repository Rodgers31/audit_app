"""The repair for 46 county unpaid-bills rows with no PDF fingerprint (#1324).

The nightly job replaces a stock for the same date only when the stored
fingerprint equals the report's. These rows were stored with none, so the job
refuses them every night. The repair fills the fingerprint in, but only when
every stored row is what the exact report prints.
"""

from __future__ import annotations

from copy import deepcopy
from decimal import Decimal
from hashlib import sha256

import pytest
from models import Entity, EntityType, Loan, SourceDocument
from scripts import repair_county_pending_bills_digest as repair
from seeding.domains.pending_bills import fetcher, parser, writer
from seeding.domains.pending_bills.stock_publication import require_stock_replacement
from seeding.pdf_evidence import cell_evidence
from seeding.pdf_parsers import KENYAN_COUNTIES

BODY = b"%PDF-1.7 a stand-in for the report"
REPORT = repair.Edition(url=repair.REPORT.url, sha256=sha256(BODY).hexdigest(), bytes=len(BODY), as_at="2026-06-30")


def _entries():
    """What the parser returns: 46 counties with a figure and Nandi without."""
    entries = []
    for number, county in enumerate(KENYAN_COUNTIES, start=1):
        reported = county != "Nandi"
        total = f"{number}00.25" if reported else None
        entries.append({
            "county": county, "page": 51, "cob_marked_inconsistent": False, "total_millions": total,
            "assembly_printed": reported, "status": "reported" if reported else "not_reported",
            "withheld_reason": None, "unit_checked": True, "chapter_table": "Table 3.1", "chapter_page": 75,
            "chapter_total_millions": total, "as_at": "2026-06-30", "fiscal_year": "FY 2025/26", "table": "Table 2.10",
        })
    return entries


@pytest.fixture()
def stored(db_session, seed_country):
    """Rows written the way production got them: evidence whose download
    envelope was not sealed, so the writer kept the cell and dropped the digest."""
    for name in KENYAN_COUNTIES:
        slug = name.lower().replace(" ", "-").replace("'", "")
        db_session.add(Entity(country_id=seed_country.id, type=EntityType.COUNTY,
                              canonical_name=f"{name} County", slug=f"{slug}-county"))
    db_session.flush()
    entries = _entries()
    payload = fetcher.county_payables_payload(entries, REPORT.url)
    cells = {f"{e['county']} County": e for e in entries}
    unsealed = {"digest": REPORT.sha256, "status": 200, "content_type": "application/pdf"}
    for row in payload["pending_bills"]:
        cell = cells[row["entity_name"]]
        row["source_evidence"] = [cell_evidence(
            receipt=unsealed, raw_value=cell["total_millions"], value=row["total_pending"], raw_unit="KES million",
            factor="1000000", locator={"page": 51, "table": "Table 2.10", "cell": f"{cell['county']} / Grand Total"},
            identity={"measure": "outstanding", "entity_id": None, "geography": row["entity_name"],
                      "period": "2026-06-30", "unit": "KES", "basis": "actual", "dimensions": {
                          "lender": f"Pending Bills — County Governments ({row['entity_name']})",
                          "debt_category": "pending_bills"}},
        )]
    writer.write_pending_bills(
        session=db_session, records=parser.parse_pending_bills_payload(payload), source_url=payload["source_url"],
        source_title=payload["source_title"], publication=payload["publication"], publisher=payload["publisher"],
        county_table=payload["county_table"])
    db_session.commit()
    return db_session


def _nightly_check(session):
    payload = fetcher.county_payables_payload(_entries(), REPORT.url)
    records = {writer._build_lender_name(r): r for r in parser.parse_pending_bills_payload(payload)}
    return require_stock_replacement(_rows(session), records, payload["publication"], "2026-06-30",
                                     REPORT.sha256, REPORT.url, payload["county_table"])


def _rows(session):
    session.expire_all()
    return session.query(Loan).order_by(Loan.id).all()


def _digests(session):
    return [r.provenance["source_evidence"][0]["receipt"]["digest"] for r in _rows(session)]


def test_the_nightly_refuses_rows_with_no_fingerprint_until_they_are_repaired(stored):
    assert _digests(stored) == [None] * 46
    with pytest.raises(ValueError, match="needs a verified publisher revision"):
        _nightly_check(stored)
    approved = repair.repair(stored, _entries(), REPORT)["plan_sha256"]
    repair.repair(stored, _entries(), REPORT, approved_plan=approved)
    stored.commit()
    assert len(_nightly_check(stored)) == 46


def test_a_preview_proves_every_row_and_changes_nothing(stored):
    before = [deepcopy(r.provenance) for r in _rows(stored)]
    report = repair.repair(stored, _entries(), REPORT)
    stored.commit()
    assert (report["rows_proven"], report["rows_to_fill"], report["applied"]) == (46, 46, False)
    assert report["counties_the_report_has_no_figure_for"] == ["Nandi"]
    assert [r.provenance for r in _rows(stored)] == before


def test_the_repair_fills_the_fingerprint_and_claims_nothing_else(stored):
    before = [(r.outstanding, deepcopy(r.provenance)) for r in _rows(stored)]
    approved = repair.repair(stored, _entries(), REPORT)["plan_sha256"]
    repair.repair(stored, _entries(), REPORT, approved_plan=approved)
    stored.commit()
    for row, (amount, provenance) in zip(_rows(stored), before):
        after = deepcopy(row.provenance)
        note = after.pop("digest_repair")
        assert note["sha256"] == after["source_evidence"][0]["receipt"].pop("digest") == REPORT.sha256
        assert "no download is claimed" in note["proof"]
        assert provenance["source_evidence"][0]["receipt"].pop("digest") is None
        assert after == provenance and row.outstanding == amount
        assert after["source_evidence"][0]["receipt"]["extraction_id"] is None
        assert not any(after["source_evidence"][0]["checks"].values())
    again = repair.repair(stored, _entries(), REPORT)
    assert (again["rows_proven"], again["rows_to_fill"]) == (46, 0)


def _change(session, change):
    row = _rows(session)[7]
    provenance = deepcopy(row.provenance)
    change(row, provenance)
    row.provenance = provenance
    session.commit()


@pytest.mark.parametrize("change, named", [
    (lambda r, p: setattr(r, "outstanding", r.outstanding + 1), "amount"),
    (lambda r, p: setattr(r, "principal", r.principal - Decimal("0.01")), "amount"),
    (lambda r, p: p["source_evidence"][0].update(raw_value="1.00"), "printed amount"),
    (lambda r, p: p["source_evidence"][0]["locator"].update(page=52), "table and page"),
    (lambda r, p: p["source_evidence"][0]["identity"].update(geography="Nandi County"), "county"),
    (lambda r, p: p["source_evidence"][0]["identity"].update(period="2025-06-30"), "date"),
    (lambda r, p: p.update(source_url="https://cob.go.ke/another"), "source link"),
    (lambda r, p: p["source_evidence"][0]["receipt"].update(digest="0" * 64), "fingerprint"),
    (lambda r, p: p["source_evidence"][0]["receipt"].update(extraction_id=5), "download"),
    (lambda r, p: p.update(source_evidence=[]), "exactly one observation"),
    (lambda r, p: p.update(reader_notes=[{"code": "made_up"}]), "reader notes"),
])
def test_one_row_it_cannot_prove_stops_all_of_them(stored, change, named):
    _change(stored, change)
    before = [deepcopy(r.provenance) for r in _rows(stored)]
    with pytest.raises(repair.RepairRefused, match=named):
        repair.repair(stored, _entries(), REPORT)
    with pytest.raises(repair.RepairRefused):
        repair.repair(stored, _entries(), REPORT, approved_plan="0" * 64)
    assert [r.provenance for r in _rows(stored)] == before


def test_a_missing_county_stops_all_of_them(stored):
    stored.delete(_rows(stored)[0])
    stored.commit()
    with pytest.raises(repair.RepairRefused, match="Missing"):
        repair.repair(stored, _entries(), REPORT)


def _older_copy(session, **changes):
    """The report was stored under more than one title before these rows."""
    used = session.get(SourceDocument, _rows(session)[0].source_document_id)
    copy = SourceDocument(country_id=used.country_id, publisher=used.publisher, title="Controller of Budget County BIRR FY2025/26",
                          url=used.url, doc_type=used.doc_type, fetch_date=used.fetch_date,
                          meta={"county_payables": {**used.meta["county_payables"], **changes}})
    session.add(copy)
    session.commit()
    return used.id


def test_older_copies_of_the_same_table_do_not_stop_it(stored):
    used = _older_copy(stored)
    report = repair.repair(stored, _entries(), REPORT)
    assert (report["source_document_id"], report["rows_proven"], report["rows_to_fill"]) == (used, 46, 46)


def test_an_older_copy_that_disagrees_stops_all_of_them(stored):
    _older_copy(stored, not_reported=[])
    with pytest.raises(repair.RepairRefused, match="differs from the report"):
        repair.repair(stored, _entries(), REPORT)


def test_rows_from_more_than_one_document_are_not_touched(stored):
    _older_copy(stored)
    other = stored.query(SourceDocument).order_by(SourceDocument.id.desc()).first().id
    _rows(stored)[7].source_document_id = other
    stored.commit()
    with pytest.raises(repair.RepairRefused, match="do not all name one stored document"):
        repair.repair(stored, _entries(), REPORT)


def test_rows_that_changed_after_the_preview_are_not_touched(stored):
    approved = repair.repair(stored, _entries(), REPORT)["plan_sha256"]
    _change(stored, lambda r, p: p.update(extracted_at="2026-12-23T00:00:00+00:00"))
    with pytest.raises(repair.RepairRefused, match="differ from the plan"):
        repair.repair(stored, _entries(), REPORT, approved_plan=approved)
    assert _digests(stored) == [None] * 46


@pytest.mark.parametrize("body", [BODY + b" ", b"%PDF-1.7 a stand-in for the Report", b"<html>"])
def test_any_other_file_is_refused(body):
    with pytest.raises(repair.RepairRefused, match="not the report"):
        repair.require_exact_bytes(body, REPORT)
    repair.require_exact_bytes(BODY, REPORT)


def test_the_command_does_nothing_without_an_explicit_mode(capsys):
    with pytest.raises(SystemExit):
        repair.main(["--pdf", "report.pdf"])
    assert "--preflight" in capsys.readouterr().err
