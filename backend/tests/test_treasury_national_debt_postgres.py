"""Actual-byte registration controls on an isolated schema in disposable PostgreSQL."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import os
from pathlib import Path
from threading import Event
from time import monotonic, sleep
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

from models import Base, Country, DocumentStatus, DocumentType, Extraction, SourceDocument
from scripts.register_treasury_national_debt import register
from seeding.config import get_settings
from seeding.http_client import SeedingHttpClient
from seeding.treasury_national_debt import TreasuryEditionRefused, acquire
from services.receipt_store import LocalReceiptStore
from services.response_receipts import persist_receipt
from services.treasury_national_debt import EXTRACTOR, MONTHLY, PUBLISHER, QEBR, latest_treasury_observation


@pytest.fixture(scope="module")
def captured(tmp_path_factory):
    root = os.environ.get("TREASURY_TEST_PDF_ROOT")
    if not root:
        pytest.skip("Set TREASURY_TEST_PDF_ROOT to the two verified Treasury PDF files")
    paths = {MONTHLY.url: Path(root) / "monthly-www.pdf", QEBR.url: Path(root) / "qebr.pdf"}
    bodies = {url: path.read_bytes() for url, path in paths.items()}
    store = LocalReceiptStore(tmp_path_factory.mktemp("treasury-receipts"))

    def response(request):
        return httpx.Response(200, headers={"Content-Type": "application/pdf"}, content=bodies[str(request.url)])

    def pair():
        path = tmp_path_factory.mktemp("treasury-acquire")
        with SeedingHttpClient(
            get_settings(), client=httpx.Client(transport=httpx.MockTransport(response)), receipt_store=store,
        ) as client:
            return acquire(client, path)

    return pair


@pytest.fixture
def db():
    configuration = os.environ.get("TREASURY_TEST_POSTGRES_URL")
    if not configuration:
        pytest.skip("Set TREASURY_TEST_POSTGRES_URL to a disposable loopback database")
    address = make_url(configuration)
    if address.get_backend_name() != "postgresql" or address.host not in ("127.0.0.1", "::1", "localhost"):
        pytest.fail("Treasury registration tests require local PostgreSQL")
    schema = f"treasury_test_{uuid4().hex}"
    control = create_engine(address)
    with control.begin() as connection:
        connection.execute(text(f'CREATE SCHEMA "{schema}"'))
    engine = create_engine(address, connect_args={"options": f"-csearch_path={schema} -cstatement_timeout=10000"})
    try:
        Base.metadata.create_all(engine, tables=[Country.__table__, SourceDocument.__table__, Extraction.__table__])
        factory = sessionmaker(bind=engine)
        with factory.begin() as session:
            session.add(Country(id=1, iso_code="KEN", name="Kenya", currency="KES", timezone="Africa/Nairobi", default_locale="en"))
        yield factory
    finally:
        engine.dispose()
        with control.begin() as connection:
            connection.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        control.dispose()


def test_first_writer_wins_even_if_the_other_snapshot_predates_the_commit(db, captured):
    first, stale = captured(), captured()
    with db.begin() as old_snapshot:
        old_snapshot.connection(execution_options={"isolation_level": "REPEATABLE READ"})
        assert latest_treasury_observation(old_snapshot) is None
        with db.begin() as session:
            written = register(session, first, apply=True)
        with pytest.raises(TreasuryEditionRefused, match="READ COMMITTED"):
            register(old_snapshot, stale, apply=True)
    with db.begin() as session:
        assert session.query(SourceDocument).count() == session.query(Extraction).count() == 2
        assert latest_treasury_observation(session)["as_of"] == "2026-09-30"
        assert [item["source_document_id"] for item in register(session, stale)] == [
            item["source_document_id"] for item in written
        ]


def test_two_read_committed_writers_register_the_same_pair_once(db, captured):
    first, second = captured(), captured()
    ready = Event()
    contender_pid = None

    def concurrent_apply():
        nonlocal contender_pid
        with db.begin() as session:
            contender_pid = session.scalar(text("SELECT pg_backend_pid()"))
            ready.set()
            return register(session, second, apply=True)

    with ThreadPoolExecutor(max_workers=1) as executor:
        with db.begin() as session:
            holder_pid = session.scalar(text("SELECT pg_backend_pid()"))
            inserted = register(session, first, apply=True)
            future = executor.submit(concurrent_apply)
            assert ready.wait(1)
            deadline = monotonic() + 1
            while holder_pid not in session.scalar(text("SELECT pg_blocking_pids(:pid)"), {"pid": contender_pid}):
                assert monotonic() < deadline, "The registration must contend on the same country lock"
                sleep(0.01)
        reused = future.result(timeout=3)
    assert [item["disposition"] for item in inserted] == ["inserted", "inserted"]
    assert [item["disposition"] for item in reused] == ["unchanged", "unchanged"]
    assert [item["extraction_id"] for item in inserted] == [item["extraction_id"] for item in reused]


@pytest.mark.parametrize(("timeout", "minimum", "maximum"), [("250ms", 0.2, 1.5), ("0", 1.5, 3.5)])
def test_long_held_country_lock_refuses_and_restores_the_callers_timeout(db, captured, timeout, minimum, maximum):
    receipts = captured()
    with db.begin() as holder, db.begin() as contender:
        holder.query(Country).with_for_update(key_share=True).one()
        contender.execute(text("SELECT set_config('lock_timeout', :timeout, true)"), {"timeout": timeout})
        started = monotonic()
        with pytest.raises(TreasuryEditionRefused, match="registration is busy"):
            register(contender, receipts, apply=True)
        assert minimum <= monotonic() - started < maximum
        assert contender.scalar(text("SHOW lock_timeout")) == timeout
        assert contender.query(SourceDocument).count() == contender.query(Extraction).count() == 0
    with db.begin() as session:
        assert [row["disposition"] for row in register(session, receipts, apply=True)] == ["inserted", "inserted"]


def test_unrelated_same_url_and_incomplete_counterpart_cannot_be_overwritten(db, captured):
    fixture_receipts = captured()
    receipts = captured()
    genuine_other_metadata = {"archived_by": "earlier treasury importer", "sha256": MONTHLY.digest}
    with db.begin() as session:
        document = SourceDocument(
            country_id=1, publisher=PUBLISHER, title=MONTHLY.title, url=MONTHLY.url, doc_type=DocumentType.REPORT,
            status=DocumentStatus.AVAILABLE, http_status=200, meta=genuine_other_metadata,
            fetch_date=datetime.now(timezone.utc),
        )
        session.add(document)
        session.flush()
        identity = document.id
        prior = persist_receipt(session, document, fixture_receipts[0], extractor=EXTRACTOR, page_number=MONTHLY.page)
        prior_id = prior.id
    with db.begin() as session:
        with pytest.raises(TreasuryEditionRefused, match="existing document conflicts"):
            register(session, receipts, apply=True)
        assert session.get(SourceDocument, identity).meta == genuine_other_metadata
        assert session.get(Extraction, prior_id).extracted_json["response_receipt"]["digest"] == MONTHLY.digest
        assert session.query(SourceDocument).count() == session.query(Extraction).count() == 1
        session.get(SourceDocument, identity).meta = MONTHLY.metadata
        session.add(SourceDocument(
            country_id=1, publisher=PUBLISHER, title=QEBR.title, url=QEBR.url, doc_type=DocumentType.REPORT,
            status=DocumentStatus.AVAILABLE, http_status=200, meta=QEBR.metadata,
            fetch_date=datetime.now(timezone.utc),
        ))
    with db.begin() as session:
        with pytest.raises(TreasuryEditionRefused, match="lacks one verified extraction"):
            register(session, receipts, apply=True)
        assert session.get(SourceDocument, identity).meta == MONTHLY.metadata
        assert session.query(SourceDocument).count() == 2 and session.query(Extraction).count() == 1
        assert latest_treasury_observation(session) is None
