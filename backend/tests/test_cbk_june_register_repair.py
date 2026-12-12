"""Scoped #1215 register restoration on owned PostgreSQL."""

from datetime import datetime
from decimal import Decimal
from hashlib import sha256
from types import SimpleNamespace

import httpx
import pytest
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from models import Base, Country, DebtCategory, DocumentType, Entity, EntityType, Extraction, Loan, SourceDocument
from scripts import repair_cbk_june_register as command
from seeding.config import SeedingSettings
from seeding.domains.national_debt import cbk_bulletin, parser, writer
from services.receipt_store import LocalReceiptStore
from tests.acceptance_owned_pg import owned_schema


JUNE_URL = "https://centralbank.go.ke/wp-content/uploads/documents/test-june-2026-bulletin.pdf"
LEGACY_JUNE_URL = (
    "https://www.centralbank.go.ke/uploads/statistical_bulletin/"
    "75890805_Statistical Bulletin - June 2026.pdf"
)
OTHER_JUNE_URL = "https://www.centralbank.go.ke/uploads/statistical_bulletin/replayed-june-2026-bulletin.pdf"


def _parse_bulletin(body, store, monkeypatch, *, month="June", url=JUNE_URL):
    row = ("July 1000000.1 6021154.1 0.0 90992.7 3558.3 78331.9 7194037.1"
           if month == "July" else "June 1133165.1 6021154.1 0.0 90992.7 3558.3 78331.9 7327202.1")
    year = "2025/2026" if month == "June" else "2026/2027"
    page = cbk_bulletin._located_text(
        f"{cbk_bulletin._TABLE_TITLE_ANCHOR}\nShillings million\n{year}\n{row}\n", 57)
    monkeypatch.setattr(cbk_bulletin, "_extract_domestic_debt_page_text", lambda _: page)
    response = httpx.Response(200, headers={"content-type": "application/pdf"}, content=body,
                              request=httpx.Request("GET", url))
    case = SimpleNamespace(get=lambda *_args, **_kwargs: response, receipt_store=store)
    loans = cbk_bulletin.fetch_domestic_debt_from_cbk_bulletin(case,
        SeedingSettings(cbk_statistical_bulletin_url=url))
    return parser.parse_debt_payload({"loans": loans})


def stage_register(engine, records):
    """Seed the five accepted rows, then reproduce the historical fixture overwrite."""
    document_args = dict(country_id=1, publisher="Central Bank of Kenya", doc_type=DocumentType.LOAN,
                         title="CBK test bulletin", fetch_date=datetime(2026, 9, 1))
    by_lender = {name: (loan_id, amount) for loan_id, (name, amount) in command.JUNE_ROWS.items()}
    with Session(engine) as db, db.begin():
        db.add(Country(id=1, iso_code="KEN", name="Kenya", currency="KES", timezone="Africa/Nairobi",
                       default_locale="en_KE"))
        db.flush()
        db.add(Entity(id=73, canonical_name="National Government", slug="national-government",
                      country_id=1, type=EntityType.NATIONAL))
        db.add(SourceDocument(id=command.JUNE_DOCUMENT, url=records[0].source_url, **document_args))
        db.add(SourceDocument(id=command.DECEMBER_DOCUMENT, url=command.DECEMBER_URL, **document_args))
        db.flush()
        for record in records:
            loan_id, amount = by_lender[record.lender]
            db.add(Loan(id=loan_id, entity_id=73, lender=record.lender, currency="KES",
                        principal=amount, outstanding=amount, source_document_id=command.JUNE_DOCUMENT,
                        issue_date=command.REGISTER_FISCAL_START))
        db.add(Loan(id=900, entity_id=73, lender="External IDS control", currency="KES",
                    debt_category=DebtCategory.EXTERNAL_MULTILATERAL,
                    principal=100, outstanding=100, source_document_id=command.DECEMBER_DOCUMENT,
                    issue_date=datetime(2025, 1, 1)))
        db.add_all(
            Loan(id=loan_id, entity_id=73, lender=f"External IDS control {loan_id}", currency="KES",
                 debt_category=DebtCategory.EXTERNAL_MULTILATERAL, principal=loan_id, outstanding=loan_id,
                 source_document_id=command.DECEMBER_DOCUMENT, issue_date=datetime(2025, 1, 1))
            for loan_id in range(901, 944)
        )
        db.add_all(
            Loan(id=loan_id, entity_id=73, lender=f"Pending bills control {loan_id}", currency="KES",
                 debt_category=DebtCategory.PENDING_BILLS, principal=100, outstanding=100,
                 source_document_id=command.DECEMBER_DOCUMENT, issue_date=datetime(2025, 1, 1))
            for loan_id in (944, 945)
        )
        db.flush()
        assert writer.write_verified_debt_records(db, records, "native", None) == (0, 5)
        fixture = []
        for loan_id, (amount, issue, maturity) in command.BEFORE.items():
            name, _ = command.JUNE_ROWS[loan_id]
            fixture.append(dict(lender=name, entity_name="National Government", entity_type="national",
                debt_category=command._COLUMNS[name][1], currency="KES", outstanding=str(amount),
                principal=str(amount), source_url=command.DECEMBER_URL, publisher="Central Bank of Kenya",
                issue_date=issue.isoformat(), maturity_date=maturity.isoformat() if maturity else None))
        assert writer.write_debt_records(db, parser.parse_debt_payload({"loans": fixture}), "old-fixture-path", None) == (0, 3)


@pytest.fixture
def case(request, tmp_path, monkeypatch):
    store = LocalReceiptStore(tmp_path)
    body = b"%PDF-1.7\n synthetic June fixture"
    monkeypatch.setattr(command, "JUNE_DIGEST", sha256(body).hexdigest())
    monkeypatch.setattr(command, "JUNE_BYTES", len(body))
    catalogue_url = getattr(request, "param", JUNE_URL)
    records = _parse_bulletin(body, store, monkeypatch, url=catalogue_url)
    with owned_schema() as (engine, _):
        Base.metadata.create_all(engine)
        stage_register(engine, records)
        if catalogue_url == LEGACY_JUNE_URL:
            # Earlier ingestion retained the catalogue spelling even though
            # HTTP receipts already recorded the same URL with encoded spaces.
            with Session(engine) as db, db.begin():
                db.get(SourceDocument, command.JUNE_DOCUMENT).url = catalogue_url
        yield engine, store


def _snapshot(engine):
    with Session(engine) as db:
        return tuple(db.execute(select(model.__table__).order_by(model.id)).mappings().all()
                     for model in (Loan, SourceDocument, Extraction))


def _preflight(engine, store):
    with Session(engine) as db, db.begin():
        db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
        return command.repair(db, store)


def test_restore_three_june_rows_and_replay_without_receipt_or_other_row_churn(case):
    engine, store = case
    original = _snapshot(engine)
    assert len(original[0]) == 51
    assert sum(row["debt_category"] != DebtCategory.PENDING_BILLS for row in original[0]) == 49
    plan = _preflight(engine, store)
    assert _snapshot(engine) == original
    assert plan["register_outstanding_delta_kes"] == "1381311900000.00"
    assert [r["loan_id"] for r in plan["loans"] if r["disposition"] == "would_update"] == [381, 383, 384]
    with Session(engine) as db, db.begin():
        applied = command.repair(db, store, approved_plan=plan["plan_sha256"])
    assert [r["loan_id"] for r in applied["loans"] if r["disposition"] == "updated"] == [381, 383, 384]
    after = _snapshot(engine)
    assert after[1:] == original[1:]
    for before, current in zip(original[0], after[0], strict=True):
        if before["id"] in command.BEFORE:
            assert current["outstanding"] == current["principal"] == command.JUNE_ROWS[before["id"]][1]
            assert current["source_document_id"] == command.JUNE_DOCUMENT
            assert current["provenance"][:-1] == before["provenance"]
        else:
            assert before == current
    with Session(engine) as db, db.begin():
        replay = command.repair(db, store, approved_plan=plan["plan_sha256"])
    assert all(r["disposition"] == "unchanged" for r in replay["loans"])
    assert _snapshot(engine) == after


@pytest.mark.parametrize("case", [JUNE_URL, LEGACY_JUNE_URL], indirect=True, ids=["current-url", "literal-space-url"])
@pytest.mark.parametrize("damage", [None, "conflict", "incomplete", "missing_locator"])
def test_public_register_keeps_cbk_report_dates_separate_from_instrument_dates(case, client, monkeypatch, damage):
    from copy import deepcopy

    from database import get_db
    from main import app
    from services.figure_qualification import qualify_rows

    engine, store = case
    preview = _preflight(engine, store)
    with Session(engine) as db, db.begin():
        command.repair(db, store, approved_plan=preview["plan_sha256"])
        # A genuine individual instrument can have a fiscal-year opening date.
        instrument = db.get(Loan, 900)
        instrument.lender = command.JUNE_ROWS[381][0]
        instrument.debt_category = DebtCategory.DOMESTIC_BONDS
        instrument.source_document_id = command.JUNE_DOCUMENT
        instrument.issue_date = datetime(2023, 7, 1)
        instrument.maturity_date = datetime(2044, 12, 31)
        matured = db.get(Loan, 901)
        matured.issue_date = datetime(2020, 2, 2)
        matured.maturity_date = datetime(2022, 8, 31)
        aggregate = db.get(Loan, 383)
        aggregate.maturity_date = datetime(2025, 12, 31)
        if damage:
            history = deepcopy(aggregate.provenance)
            if damage == "conflict":
                history[-1]["source_evidence"][0]["locator"]["page"] = 58
            else:
                for entry in history:
                    for evidence in entry.get("source_evidence", []):
                        if damage == "incomplete":
                            evidence["checks"].pop("value")
                        else:
                            evidence.pop("locator")
            aggregate.provenance = history

    def owned_db():
        with Session(engine) as db:
            yield db

    monkeypatch.setitem(app.dependency_overrides, get_db, owned_db)
    before_read = _snapshot(engine)
    citation_url = next(doc["url"] for doc in before_read[1] if doc["id"] == command.JUNE_DOCUMENT).replace(" ", "%20")
    for endpoint in ("/api/v1/debt/loans", "/api/v1/debt/top-loans?limit=100"):
        response = client.get(endpoint)
        assert response.status_code == 200, response.text
        public = {row["id"]: row for row in response.json()["loans"]}
        assert len(public) == 49 and 944 not in public and 945 not in public
        for loan_id in command.JUNE_ROWS:
            row = public[loan_id]
            assert row["issue_date"] == row["maturity_date"] == ""
            assert row["status"] is None
            outstanding = row["qualifications"]["outstanding"]
            if damage and loan_id == 383:
                assert row["reporting_date"] is None
                assert outstanding["status"] == ("qualified" if damage == "incomplete" else "conflicting")
            else:
                assert row["reporting_date"] == "2026-06-30", (loan_id, outstanding)
                assert outstanding["status"] == "verified"
                assert outstanding["source_url"] == citation_url
        instrument = public[900]
        assert instrument["issue_date"] == "2023-07-01"
        assert instrument["maturity_date"] == "2044-12-31"
        assert instrument["status"] == "active"
        assert "reporting_date" not in instrument
        assert public[901]["issue_date"] == "2020-02-02"
        assert public[901]["maturity_date"] == "2022-08-31"
        assert public[901]["status"] == "matured"

    detail = client.get("/api/v1/provenance/verify/loans", params={"record_id": 381})
    assert detail.status_code == 200
    payload = detail.json()
    assert payload["verification_status"] == "verified"
    assert payload["qualifications"]["outstanding"]["identity"]["period"] == "2026-06"
    assert payload["qualifications"]["outstanding"]["locator"]["page"] == 57
    assert _snapshot(engine) == before_read

    with Session(engine) as db:
        loan = db.get(Loan, 381)
        different = deepcopy(loan.provenance)
        different[-1]["source_evidence"][0]["locator"]["page"] = 58
        loan.provenance = different
        proof = qualify_rows(db, "loans", [loan])[loan.id]["outstanding"]
        assert proof["status"] == "conflicting"
        assert proof["reason"] == "multiple_observation_evidence"
    assert _snapshot(engine) == before_read


@pytest.mark.parametrize("case", [JUNE_URL, LEGACY_JUNE_URL], indirect=True, ids=["current-url", "literal-space-url"])
@pytest.mark.parametrize("variant", [
    "same_url", "other_cbk_path", "changed_locator", "failed_byte_check", "unbound_receipt_url",
])
def test_public_register_same_june_pdf_reacquisition(case, client, monkeypatch, variant):
    from copy import deepcopy

    from database import get_db
    from main import app, clear_all_caches

    engine, store = case
    approved = _preflight(engine, store)
    with Session(engine) as db, db.begin():
        command.repair(db, store, approved_plan=approved["plan_sha256"])
        old_source = db.get(SourceDocument, command.JUNE_DOCUMENT).url
    url = OTHER_JUNE_URL if variant == "other_cbk_path" else old_source.replace(" ", "%20")
    records = _parse_bulletin(store.read(command.JUNE_DIGEST), store, monkeypatch, url=url)
    with Session(engine) as db, db.begin():
        writer.write_verified_debt_records(db, records, "native", None)
        row = db.get(Loan, 383)
        original = row.provenance[0]["source_evidence"][0]["receipt"]
        replayed = row.provenance[-1]["source_evidence"][0]["receipt"]
        assert original["extraction_id"] != replayed["extraction_id"]
        assert original["digest"] == replayed["digest"]
        if variant == "changed_locator":
            history = deepcopy(row.provenance)
            history[0]["source_evidence"][0]["locator"]["page"] = 58
            row.provenance = history
        if variant in ("failed_byte_check", "unbound_receipt_url"):
            extraction = db.get(Extraction, original["extraction_id"])
            payload = deepcopy(extraction.extracted_json)
            receipt = payload["response_receipt"]
            if variant == "failed_byte_check":
                receipt["byte_check"]["status"] = "missing"
            else:
                other_edition = old_source.rsplit("/", 1)[0] + "/different-bulletin.pdf"
                receipt["request_url"] = receipt["response_url"] = receipt["request"]["url"] = other_edition
            extraction.extracted_json = payload

    def owned_db():
        with Session(engine) as db:
            yield db

    monkeypatch.setitem(app.dependency_overrides, get_db, owned_db)
    clear_all_caches()
    for endpoint in ("/api/v1/debt/loans", "/api/v1/debt/top-loans?limit=100"):
        response = client.get(endpoint)
        assert response.status_code == 200, response.text
        loan = next(loan for loan in response.json()["loans"] if loan["id"] == 383)
        proof = loan["qualifications"]["outstanding"]
        if variant in ("same_url", "other_cbk_path"):
            assert loan["reporting_date"] == "2026-06-30"
            assert proof["status"] == "verified"
            assert proof["source_url"] == url and proof["locator"]["page"] == 57
            assert proof["source_document_id"] == replayed["source_document_id"]
        else:
            assert loan["reporting_date"] is None and proof["status"] == "conflicting"
        assert loan["issue_date"] == loan["maturity_date"] == "" and loan["status"] is None


@pytest.mark.parametrize("variant", [
    "decrease", "inactive_receipt", "conflicting_current", "missing_current",
    "older_entry_last", "older_active_source", "legacy_null", "legacy_list", "legacy_int",
    "legacy_dict", "legacy_with_evidence", "legacy_date_claim", "legacy_as_head",
])
def test_cbk_public_later_edition_uses_only_verified_current_cell(case, client, monkeypatch, variant):
    from copy import deepcopy

    from database import get_db
    from main import app, clear_all_caches

    engine, store = case
    approved = _preflight(engine, store)
    with Session(engine) as db, db.begin():
        command.repair(db, store, approved_plan=approved["plan_sha256"])
    june = _snapshot(engine)
    july = _parse_bulletin(b"%PDF-1.7\nsynthetic July fixture", store, monkeypatch, month="July",
                           url="https://centralbank.go.ke/wp-content/uploads/documents/test-july-2026-bulletin.pdf")
    with Session(engine) as db, db.begin():
        writer.write_verified_debt_records(db, july, "native", None)
        loan = db.get(Loan, 383)
        history = deepcopy(loan.provenance)
        assert history[0]["measurement_period"] == "2026-06"
        assert history[-1]["measurement_period"] == "2026-07"
        if variant == "inactive_receipt":
            historical_id = history[0]["source_evidence"][0]["receipt"]["extraction_id"]
            old = db.get(Extraction, historical_id)
            payload = deepcopy(old.extracted_json)
            payload["response_receipt"]["byte_check"]["status"] = "missing"
            old.extracted_json = payload
        elif variant == "conflicting_current":
            competitor = deepcopy(history[-1])
            competitor["source_evidence"][0]["locator"]["page"] = 58
            history.insert(-1, competitor)
        elif variant == "missing_current":
            history[-1]["source_evidence"] = []
        elif variant == "older_entry_last":
            history.append(history[0])
        elif variant == "older_active_source":
            loan.source_document_id = history[0]["source_evidence"][0]["receipt"]["source_document_id"]
        elif variant == "legacy_with_evidence":
            malformed = deepcopy(history[0])
            malformed["measurement_period"] = []
            history.insert(-1, malformed)
        elif variant == "legacy_as_head":
            history.append({"measurement_period": None})
        elif variant == "legacy_date_claim":
            history.insert(-1, {"measurement_period": None, "as_of": "2027-01-31"})
        elif variant.startswith("legacy_"):
            value = {"legacy_null": None, "legacy_list": [], "legacy_int": 202606,
                     "legacy_dict": {"year": 2026}}[variant]
            history.insert(-1, {"measurement_period": value, "source_evidence": []})
        loan.provenance = history

    def owned_db():
        with Session(engine) as db:
            yield db

    monkeypatch.setitem(app.dependency_overrides, get_db, owned_db)
    clear_all_caches()
    before_read = _snapshot(engine)
    previous_bill = next(row for row in june[0] if row["id"] == 383)
    latest_bill = next(row for row in before_read[0] if row["id"] == 383)
    assert latest_bill["outstanding"] < previous_bill["outstanding"]
    assert latest_bill["provenance"][0] == previous_bill["provenance"][0]
    for endpoint in ("/api/v1/debt/loans", "/api/v1/debt/top-loans?limit=100"):
        response = client.get(endpoint)
        assert response.status_code == 200
        loan = next(loan for loan in response.json()["loans"] if loan["id"] == 383)
        proof = loan["qualifications"]["outstanding"]
        if variant in ("decrease", "inactive_receipt", "legacy_null", "legacy_list", "legacy_int", "legacy_dict"):
            assert loan["reporting_date"] == "2026-07-31" and proof["status"] == "verified"
            assert proof["identity"]["period"] == "2026-07" and proof["locator"]["page"] == 57
            assert proof["source_document_id"] == latest_bill["source_document_id"]
        else:
            assert loan["reporting_date"] is None and proof["status"] == "conflicting"
        assert loan["issue_date"] == loan["maturity_date"] == "" and loan["status"] is None
    assert _snapshot(engine) == before_read


@pytest.mark.parametrize("variant", [
    "verified", "wrong_marker", "missing_bytes", "wrong_page", "competing_cbk", "duplicate_markers",
    "wrong_loan", "wrong_byte_count", "wrong_treasury_value",
])
def test_supplemental_treasury_cell_does_not_become_an_active_cbk_stock_candidate(case, client, monkeypatch, variant):
    from copy import deepcopy

    from database import get_db
    from main import app, clear_all_caches
    from seeding.treasury_bond_receipt import LOCATOR, SHA256, TITLE, TREASURY_BYTES, URL
    from test_loan_figure_comparison import add_observation

    engine, store = case
    approved = _preflight(engine, store)
    with Session(engine) as db, db.begin():
        command.repair(db, store, approved_plan=approved["plan_sha256"])
        loan = db.get(Loan, 381)
        original = deepcopy(loan.provenance)
        original.insert(0, {"measurement_period": "2025-12"})
        dataset = "treasury-june-2026-bond-stock-comparison"
        raw = "6021.16" if variant == "wrong_treasury_value" else "6021.15"
        evidence = add_observation(db, loan, raw=raw, bureau="treasury", document_id=3000,
                                   edition_digest=SHA256, verified=variant != "missing_bytes")
        treasury = db.get(SourceDocument, evidence["receipt"]["source_document_id"])
        treasury.url, treasury.title, treasury.http_status = URL, TITLE, 200
        treasury.meta = {"dataset": dataset, "sha256": SHA256}
        extraction = db.get(Extraction, evidence["receipt"]["extraction_id"])
        extraction.page_number = 3 if variant == "wrong_page" else LOCATOR["page"]
        receipt = extraction.extracted_json["response_receipt"]
        extraction.extracted_json = {"response_receipt": {
            **receipt, "request": {"method": "GET", "url": URL}, "request_url": URL, "response_url": URL,
            "byte_size": TREASURY_BYTES + (variant == "wrong_byte_count"),
        }}
        supplement = {
            "dataset_id": "other-dataset" if variant == "wrong_marker" else dataset,
            "measurement_period": "2026-06", "source_evidence": [evidence],
        }
        if variant == "competing_cbk":
            competing = deepcopy(original[-1])
            competing["source_evidence"][0]["locator"]["page"] = 58
            original.insert(-1, competing)
        loan.provenance = [supplement, *original]
        if variant == "duplicate_markers":
            loan.provenance = [deepcopy(supplement), *loan.provenance]
        if variant == "wrong_loan":
            loan.id = 990

    def owned_db():
        with Session(engine) as db:
            yield db

    monkeypatch.setitem(app.dependency_overrides, get_db, owned_db)
    clear_all_caches()
    snapshot = _snapshot(engine)
    for endpoint in ("/api/v1/debt/loans", "/api/v1/debt/top-loans?limit=100"):
        response = client.get(endpoint)
        assert response.status_code == 200
        row = next(loan for loan in response.json()["loans"] if loan["id"] == (990 if variant == "wrong_loan" else 381))
        proof = row["qualifications"]["outstanding"]
        if variant == "verified":
            assert row["reporting_date"] == "2026-06-30"
            assert proof["status"] == "verified" and proof["source_document_id"] == command.JUNE_DOCUMENT
        else:
            assert row["reporting_date"] is None and proof["status"] == "conflicting"
        assert Decimal(str(row["outstanding"])) == command.JUNE_ROWS[381][1]
    assert _snapshot(engine) == snapshot


def test_cbk_instrument_sharing_stock_bulletin_keeps_issue_date(case, client, monkeypatch):
    from database import get_db
    from main import app, clear_all_caches

    engine, store = case
    approved = _preflight(engine, store)
    with Session(engine) as db, db.begin():
        command.repair(db, store, approved_plan=approved["plan_sha256"])
        stock = db.get(Loan, 383)
        instrument = Loan(id=990, lender=stock.lender, entity_id=stock.entity_id,
                          source_document_id=stock.source_document_id, debt_category=stock.debt_category,
                          currency="KES", principal=100, outstanding=100, issue_date=datetime(2026, 2, 10),
                          maturity_date=datetime(2031, 2, 10), provenance=[{"measurement_period": "2026-06"}])
        db.add(instrument)

    def owned_db():
        with Session(engine) as db:
            yield db

    monkeypatch.setitem(app.dependency_overrides, get_db, owned_db)
    clear_all_caches()
    for endpoint in ("/api/v1/debt/loans", "/api/v1/debt/top-loans?limit=100"):
        response = client.get(endpoint)
        assert response.status_code == 200
        by_id = {loan["id"]: loan for loan in response.json()["loans"]}
        assert by_id[383]["reporting_date"] == "2026-06-30"
        assert by_id[990]["issue_date"] == "2026-02-10"
        assert by_id[990]["maturity_date"] == "2031-02-10"
        assert "reporting_date" not in by_id[990]


def test_stale_preflight_and_missing_retained_bytes_preserve_register(case, tmp_path):
    engine, store = case
    plan = _preflight(engine, store)
    with Session(engine) as db, db.begin():
        row = db.get(Loan, 381)
        row.provenance = [*row.provenance, {"operator_review": "changed since approved preflight"}]
    before = _snapshot(engine)
    with Session(engine) as db, db.begin():
        with pytest.raises(command.DomesticAdmissionError, match="approved preflight"):
            command.repair(db, store, approved_plan=plan["plan_sha256"])
        with pytest.raises(command.DomesticAdmissionError, match="could not be read"):
            command.repair(db, LocalReceiptStore(tmp_path/"missing"))
        with pytest.raises(command.DomesticAdmissionError, match="do not match"):
            command.repair(db, SimpleNamespace(read=lambda _: b"%PDF-1.7\n tampered bytes"))
    assert _snapshot(engine) == before


def test_preloaded_register_uses_current_row_and_extraction_after_peer_commit(case):
    engine, store = case
    approved = _preflight(engine, store)
    extraction_id = approved["loans"][0]["existing_extraction_id"]
    with Session(engine) as stale, stale.begin():
        loan = stale.get(Loan, 381)
        extraction = stale.get(Extraction, extraction_id)
        prior_history = loan.provenance
        prior_receipt = extraction.extracted_json
        with Session(engine) as peer, peer.begin():
            row = peer.get(Loan, 381)
            row.provenance = [*row.provenance, {"operator_review": "peer committed after preview"}]
        with pytest.raises(command.DomesticAdmissionError, match="approved preflight"):
            command.repair(stale, store, approved_plan=approved["plan_sha256"])
        assert loan.provenance != prior_history
        assert command.repair(stale, store)["plan_sha256"] == _preflight(engine, store)["plan_sha256"]
        with Session(engine) as peer, peer.begin():
            peer.get(Extraction, extraction_id).extracted_json = {}
        assert extraction.extracted_json == prior_receipt
        before = _snapshot(engine)
        for plan in (None, approved["plan_sha256"]):
            with pytest.raises(command.DomesticAdmissionError, match="history is incomplete"):
                command.repair(stale, store, approved_plan=plan)
        assert _snapshot(engine) == before


def test_late_evidence_failure_rolls_back_all_three_rows(case, monkeypatch):
    engine, store = case
    before = _snapshot(engine)
    plan = _preflight(engine, store)
    native = command.stored_domestic_batch

    def lost_readback(session, *, head_only=False):
        return {} if head_only else native(session)

    monkeypatch.setattr(command, "stored_domestic_batch", lost_readback)
    with Session(engine) as db, db.begin():
        with pytest.raises(command.DomesticAdmissionError, match="lacks active June evidence"):
            command.repair(db, store, approved_plan=plan["plan_sha256"])
    assert _snapshot(engine) == before


def test_complete_newer_publisher_edition_refuses_june_repair(case, monkeypatch):
    engine, store = case
    new = _parse_bulletin(b"%PDF-1.7\n synthetic July fixture", store, monkeypatch, month="July")
    with Session(engine) as db, db.begin():
        assert writer.write_verified_debt_records(db, new, "native", None) == (0, 5)
    before = _snapshot(engine)
    with pytest.raises(command.DomesticAdmissionError, match="history is incomplete, newer, or conflicts"):
        _preflight(engine, store)
    assert _snapshot(engine) == before
