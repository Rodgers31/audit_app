from decimal import Decimal
from types import SimpleNamespace

import pytest

from models import Extraction, SourceDocument
from seeding.treasury_bond_receipt import _exact_download, _treasury_cells
from services.figure_comparison import CBK_BOND_EDITIONS
from test_loan_figure_comparison import add_observation, register, verify

COVER = "THE NATIONAL TREASURY PUBLIC DEBT BULLETIN JUNE 2026"
SECTION = "4. Domestic Debt Domestic debt stock"
BODY = (
    "billion as at end May 2026 to Ksh 1,118.15 billion as at end June 2026, the stock of Treasury Bonds "
    "increased by Ksh 76.70 billion from Ksh 5,944.45 billion to Ksh 6021.15 billion over the same period"
)
ANNEX = (
    "ANNEX III: STOCK OF DOMESTIC DEBT AS AT THE END JUNE 2026 IN KSH (MILLIONS) "
    "May-26 Jun-26 Difference T-Bills 1,106,912.50 1,118,151.35 11,238.85 "
    "T-Bonds 5,944,450.88 6,021,154.08 76,703.20 Others"
)


def test_treasury_bond_stock_keeps_the_reported_and_witness_precision():
    assert _treasury_cells(COVER, SECTION, BODY, ANNEX) == (Decimal("6021.15"), Decimal("6021154.08"))


@pytest.mark.parametrize("changed", ["stock", "period", "unit", "annex"])
def test_wrong_measure_period_units_or_annex_value_refuse_treasury_pair(changed):
    body, annex = BODY, ANNEX
    if changed == "stock":
        body = body.replace("stock of Treasury Bonds", "issuance of Treasury Bonds")
    if changed == "period":
        body = body.replace("end June 2026", "end March 2026")
    if changed == "unit":
        body = body.replace("6021.15 billion", "6021.15 million")
    if changed == "annex":
        annex = annex.replace("6,021,154.08", "6,021,254.08")
    with pytest.raises(ValueError, match="Treasury"):
        _treasury_cells(COVER, SECTION, body, annex)


def test_modified_publisher_bytes_are_refused_even_if_network_claim_matches(tmp_path):
    def download(url, path, **kwargs):
        path.write_bytes(b"changed")

    client = SimpleNamespace(download_to_file=download, download_receipt=lambda _: {"digest": "a" * 64})
    with pytest.raises(ValueError, match="publisher PDF edition"):
        _exact_download(client, tmp_path / "edition.pdf", url="https://pdmo.treasury.go.ke/publications/3/download",
                        digest="a" * 64, size=7)


def _register_link(db, loan, document_id, url, digest, *, wrong_basis=False, **observation):
    item = add_observation(db, loan, document_id=document_id, edition_digest=digest, **observation)
    document = db.get(SourceDocument, document_id)
    document.url = url
    extraction = db.get(Extraction, item["receipt"]["extraction_id"])
    receipt = extraction.extracted_json["response_receipt"]
    extraction.extracted_json = {"response_receipt": {**receipt, "request_url": url, "response_url": url}}
    if wrong_basis:
        item["identity"]["basis"] = "projected"
    return item


@pytest.mark.parametrize("register_document", [31, 32])
def test_archive_and_catalogue_delivery_share_one_cell_without_switching_the_main_source(
    client, db_session, register, register_document,
):
    digest, archive, catalogue = CBK_BOND_EDITIONS["2026-06"]
    _register_link(db_session, register, 31, archive, digest)
    _register_link(db_session, register, 32, catalogue, digest)
    add_observation(db_session, register, bureau="treasury", document_id=33, raw="6021.15")
    register.source_document_id = register_document
    db_session.commit()
    report = verify(client, register)
    history = report["loan_evidence"]
    assert db_session.get(SourceDocument, register.source_document_id).url == {31: archive, 32: catalogue}[register_document]
    assert report["source_url"] == catalogue
    assert len(history["observations"]) == 2
    cbk = history["observations"][history["selected_observation"]]
    assert cbk["qualification"]["source_url"] == catalogue
    assert cbk["qualification"]["source_document_id"] == register_document
    assert history["comparison"]["status"] == "agreement"
    assert Decimal(history["comparison"]["precision_kes"]) == 10_000_000


@pytest.mark.parametrize("fault", ["unknown_digest", "projected_basis"])
def test_catalogue_link_cannot_grant_proof_for_edited_receipt(client, db_session, register, fault):
    digest, _, catalogue = CBK_BOND_EDITIONS["2026-06"]
    _register_link(db_session, register, 31, catalogue, "a" * 64 if fault == "unknown_digest" else digest,
                   wrong_basis=fault == "projected_basis")
    add_observation(db_session, register, bureau="treasury", document_id=33, raw="6021.15")
    db_session.commit()
    history = verify(client, register)["loan_evidence"]
    assert len(history["observations"]) == 1
    assert history["comparison"]["status"] == "unavailable"


@pytest.mark.parametrize("fault", ["different_host", "different_path", "query", "wrong_page", "crossed_receipt", "unchecked"])
def test_migrated_cbk_history_retains_only_the_exact_edition_identity(client, db_session, register, fault):
    december_digest, _, december_url = CBK_BOND_EDITIONS["2025-12"]
    june_digest, archive, june_url = CBK_BOND_EDITIONS["2026-06"]
    _register_link(db_session, register, 2430, december_url, december_digest, period="2025-12", raw="5578982.4")
    _register_link(db_session, register, 2561, june_url, june_digest)

    url = {
        "different_host": june_url.replace("centralbank.go.ke", "centralbank.go.ke.example.invalid"),
        "different_path": june_url.replace("75890805_", ""),
        "query": june_url + "?download=1",
    }.get(fault, june_url)
    other = _register_link(db_session, register, 2562, url, june_digest, verified=fault != "unchecked")
    extraction = db_session.get(Extraction, other["receipt"]["extraction_id"])
    receipt = extraction.extracted_json["response_receipt"]
    if fault == "crossed_receipt":
        extraction.extracted_json = {"response_receipt": {**receipt, "request_url": archive}}
    if fault == "wrong_page":
        other["locator"]["page"] = 56
        [observed] = receipt["observations"]
        extraction.extracted_json = {"response_receipt": {
            **receipt, "observations": [{**observed, "locator": other["locator"]}],
        }}

    register.source_document_id = 2562
    db_session.commit()
    report = verify(client, register)
    history = report["loan_evidence"]
    assert history["selected_observation"] is None
    assert history["comparison"]["status"] == "unavailable"
    assert report["qualifications"]["outstanding"]["status"] != "verified"
    assert [(item["qualification"]["identity"]["period"], item["qualification"]["source_document_id"],
             item["qualification"]["digest"], Decimal(item["precision_kes"])) for item in history["observations"]] == [
        ("2025-12", 2430, december_digest, Decimal(100_000)),
        ("2026-06", 2561, june_digest, Decimal(100_000)),
    ]


def test_registrar_requires_a_fresh_post_repair_plan_and_only_adds_a_comparison(
    db_session, register, tmp_path, monkeypatch,
):
    from datetime import datetime
    from hashlib import sha256

    import httpx

    from models import DocumentType
    from scripts import register_treasury_bond_receipt as command
    from seeding import treasury_bond_receipt as treasury
    from seeding.config import SeedingSettings
    from seeding.http_client import SeedingHttpClient
    from seeding.pdf_evidence import cell_evidence, seal_pdf_observations
    from services.receipt_store import LocalReceiptStore, receipt_target
    from services.response_receipts import capture_response, copy_receipt

    register.id = treasury.BOND_REGISTER_LOAN_ID
    register.principal = register.outstanding = command.EXPECTED_BALANCE
    register.issue_date = datetime(2025, 7, 1)
    for period, document_id in (("2025-12", command.DECEMBER_DOCUMENT_ID), (treasury.PERIOD, treasury.CBK_JUNE_DOCUMENT_ID)):
        digest, _, url = CBK_BOND_EDITIONS[period]
        item = _register_link(db_session, register, document_id, url, digest, period=period, raw=treasury.CBK_AMOUNTS[period])
        document = db_session.get(SourceDocument, document_id)
        document.doc_type = DocumentType.LOAN
        document.http_status = 200
        extraction = db_session.get(Extraction, item["receipt"]["extraction_id"])
        extraction.page_number = 57
        receipt = extraction.extracted_json["response_receipt"]
        extraction.extracted_json = {"response_receipt": {
            **receipt, "request": {"method": "GET", "url": url}, "byte_size": treasury.SIZES[period],
        }}
    register.source_document_id = treasury.CBK_JUNE_DOCUMENT_ID
    db_session.commit()
    previous = command._row_state(register)
    body = b"%PDF-1.7\nsynthetic local transport"
    digest = sha256(body).hexdigest()
    for module in (command, treasury):
        monkeypatch.setattr(module, "SHA256", digest)
        monkeypatch.setattr(module, "TREASURY_BYTES", len(body))
    monkeypatch.setattr(command, "_METADATA", {"dataset": command.DATASET, "sha256": digest})
    calls = []
    staged = []
    settings = SeedingSettings(_env_file=None, storage_path=tmp_path / "approved")
    target = receipt_target(settings)

    class Destination(LocalReceiptStore):
        storage_scope = "test_destination"

        def put(self, payload):
            calls.append(("put", sha256(payload).hexdigest()))
            return super().put(payload)

        def read(self, key):
            calls.append(("read", key))
            return super().read(key)

    destination = Destination(tmp_path / "durable-fixture")

    def open_destination():
        calls.append(("open", target))
        return destination

    def acquire_changed_body():
        altered = body[:-1] + b"!"
        transport = httpx.MockTransport(lambda _: httpx.Response(
            200, content=altered, headers={"Content-Type": "application/pdf"},
        ))
        with SeedingHttpClient(settings, client=httpx.Client(transport=transport),
                               receipt_store=LocalReceiptStore(tmp_path / "staging")) as client:
            return treasury.acquire_treasury(
                client, tmp_path / "changed.pdf", cbk_amount_million_kes="6021154.1",
            )[0]

    def acquired():
        response = httpx.Response(200, content=body, request=httpx.Request("GET", treasury.URL),
                                  headers={"Content-Type": "application/pdf"})
        receipt = capture_response(response, LocalReceiptStore(tmp_path), source_kind="pdf")
        item = cell_evidence(
            receipt=copy_receipt(receipt, parser_version=treasury.PARSER), identity=treasury.observation_identity(),
            raw_value=Decimal(treasury.TREASURY_PRINTED_BILLIONS), value=treasury.TREASURY_AMOUNT_KES,
            raw_unit="KES billion", factor="1000000000", locator=treasury.LOCATOR,
        )
        seal_pdf_observations([item])
        staged.append(dict(item["_response_receipt"]))
        return item

    plan = command.register(db_session, acquired, target=target)
    assert plan["receipt_target"] == target and all(plan["write_set"].values())
    assert command._row_state(register) == previous
    with pytest.raises(ValueError, match="differs from the approved post-repair plan"):
        command.register(db_session, acquired, target={"backend": "r2", "sha256": "b" * 64},
                         approved_plan=plan["plan_sha256"], durable_store=open_destination)
    with pytest.raises(ValueError, match="Exact publisher PDF"):
        command.register(db_session, acquire_changed_body, target=target,
                         approved_plan=plan["plan_sha256"], durable_store=open_destination)
    assert not calls and command._row_state(register) == previous
    applied = command.register(db_session, acquired, target=target,
                               approved_plan=plan["plan_sha256"], durable_store=open_destination)
    assert applied["comparison"]["status"] == "agreement"
    assert applied["comparison"]["period_basis"] == "selected_reporting_period"
    assert command._row_state(register) == {
        **previous, "provenance": [register.provenance[0], *previous["provenance"]],
    }
    extraction = db_session.get(Extraction, applied["treasury_extraction_id"])
    assert extraction.page_number == 2
    assert extraction.extracted_json[command.DATASET] == {
        "receipt_target": target, "approved_plan_sha256": plan["plan_sha256"],
    }
    retained = extraction.extracted_json["response_receipt"]
    assert retained["storage_scope"] == destination.storage_scope
    assert {key: val for key, val in retained.items() if key not in {"storage_scope", "byte_check"}} == {
        key: val for key, val in staged[-1].items() if key not in {"storage_scope", "byte_check"}
    }
    assert calls == [("open", target), ("put", digest), ("read", digest), ("read", digest)]
    calls.clear()
    repeated = command.register(db_session, acquired, target=target,
                               approved_plan=plan["plan_sha256"], durable_store=open_destination)
    assert not any(repeated["write_set"].values())
    assert repeated["treasury_extraction_id"] == applied["treasury_extraction_id"]
    assert calls == [("open", target), ("read", digest)]
    calls.clear()
    destination._path(digest).unlink()
    with pytest.raises(ValueError, match="Configured Treasury receipt custody could not be read"):
        command.register(db_session, acquired, target=target,
                         approved_plan=plan["plan_sha256"], durable_store=open_destination)
    assert calls == [("open", target), ("read", digest)]
