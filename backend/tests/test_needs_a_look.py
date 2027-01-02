"""The buttons on Needs a look: each does what it says, once, and the nightly load never undoes it.

The reports and findings are made up. The load here is the real one (``load_blue_book_extractions``).
"""
import json
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

import database
from models import AdminAuditLog, Audit, Base, DocumentStatus, EntityType, Extraction, Severity, SourceDocument
from routers import admin_sources as buttons
from routers import audit_reports
from seeding.config import SeedingSettings
from seeding.domains.audits.loader import load_blue_book_extractions
from seeding.exclusion import DomainExecution
from seeding.types import DomainRunContext
from services import admin_sources, admin_waiting, needs_a_look
from services.county_audit_findings import withheld_findings_by_entity
from services.publication_gate import (
    backfill_publishable_audits, count_withheld_audits, count_withheld_by_reason, publishable_audit_criterion,
)
from tests.test_admin_site import bearer, login, site  # noqa: F401 - the same two logins and the same site
from tests.test_admin_sources import document, period, place
from tests.test_blue_book_loader import _extraction

PG = os.getenv("NEEDS_A_LOOK_PG_URL")
on_postgres = pytest.mark.skipif(not PG, reason="needs a throwaway PostgreSQL: NEEDS_A_LOOK_PG_URL")
LOOK = "/api/v1/admin/sources/needs-a-look"
SHA = "a" * 64
WORDS = "Report of the Auditor-General on County Assembly of Homa Bay. I draw your attention to my report"


def pdf(*pages):
    """A real PDF with these words on its pages."""
    parts = ["<< /Type /Catalog /Pages 2 0 R >>",
             f"<< /Type /Pages /Count {len(pages)} /Kids [{' '.join(f'{4 + 2 * i} 0 R' for i in range(len(pages)))}] >>",
             "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    for i, lines in enumerate(pages):
        drawn = "BT /F1 12 Tf 40 760 Td " + " ".join(f"({line}) Tj 0 -16 Td" for line in lines.split("\n")) + " ET"
        parts += [f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents {5 + 2 * i} 0 R "
                  "/Resources << /Font << /F1 3 0 R >> >> >>",
                  f"<< /Length {len(drawn)} >>\nstream\n{drawn}\nendstream"]
    out, at = "%PDF-1.4\n", []
    for number, part in enumerate(parts, 1):
        at.append(len(out))
        out += f"{number} 0 obj\n{part}\nendobj\n"
    table = len(out)
    out += f"xref\n0 {len(parts) + 1}\n0000000000 65535 f \n" + "".join(f"{one:010} 00000 n \n" for one in at)
    return (out + f"trailer << /Size {len(parts) + 1} /Root 1 0 R >>\nstartxref\n{table}\n%%EOF\n").encode("latin-1")


REPORT = pdf("Contents", "Another county", "Report of the Auditor-General on County\nAssembly of Homa Bay.\nI draw your attention to my report",
             "A foot of a page\nReport of the Auditor-General on County Assembly", "of Homa Bay. I draw your attention to my report")


@pytest.fixture
def db_session():
    """A database of its own, where a commit and a rollback are real: these buttons depend on both.

    Every test here also runs on PostgreSQL: give NEEDS_A_LOOK_PG_URL an empty throwaway database on this computer.
    """
    if PG and make_url(PG).host != "127.0.0.1":
        raise ValueError("Only a throwaway database on this computer")
    engine = create_engine(PG) if PG else create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    try:
        with Session(engine, autoflush=False) as session:
            yield session
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


@pytest.fixture
def db(db_session, seed_country, monkeypatch):
    # History has its own connection on the real server. SQLite has one, so here it is a step inside ours.
    monkeypatch.setattr(database, "audit_session", lambda: Session(db_session.get_bind()) if PG else Session(
        db_session.connection(), join_transaction_mode="create_savepoint"))

    def held(sha256):
        if sha256 != SHA:
            raise FileNotFoundError("s3://private/" + sha256)
        return REPORT
    monkeypatch.setattr(audit_reports, "_held_bytes", held)
    return db_session


@pytest.fixture
def report(db):
    place(db, "Homa Bay County")
    period(db, "FY2021/22", "2021-07-01", "2022-06-30")
    row = document(db, "Office of the Auditor-General", "https://example.com/homa-bay.pdf", status=DocumentStatus.AVAILABLE,
                   meta={"dataset_id": "oag", "pdf_artifact_v1": {"sha256": SHA}})
    db.commit()
    return row


def extraction(report, words=WORDS, page=None, number=1):
    one = _extraction(report, page or 1, {"entity_name": "County Assembly of Homa Bay", "fiscal_year": "2021/2022",
                                      "finding_text": words, "title": words[:20], "paragraph_no": number, "amounts": [], "pdf_page": page})
    one.page_number = page
    return one


def load(db, report):
    """What the night does with a report it has read."""
    load_blue_book_extractions(db, report, SeedingSettings(), DomainRunContext(since=None, dry_run=False))
    db.commit()
    db.expire_all()


@pytest.fixture
def held_back(db, report):
    """One finding with no page, and one on the site."""
    db.add_all([extraction(report), extraction(report, "Money was spent without papers", 7, number=2)])
    db.commit()
    load(db, report)
    return waiting(db)[0]["id"]


def waiting(db):
    return admin_sources.read_held_back(db, 1, 20)["items"]


def shown(db):
    return [one for one, in db.query(Audit.id).filter(publishable_audit_criterion()).order_by(Audit.id)]


def public_counts(db):
    return {"shown": len(shown(db)), "held": count_withheld_audits(db), "why": count_withheld_by_reason(db),
            "stored": db.query(Audit).filter(Audit.publishable.is_(True)).count(),
            "by_county": withheld_findings_by_entity(db, Audit.id > 0)}


def press(site, what, who="admin", **body):  # noqa: F811
    return site.post(f"{LOOK}/{what}", headers=who and bearer(who), json=body or None)


def history(db):
    return [(row.action, row.target_id, row.payload) for row in db.query(AdminAuditLog).order_by(AdminAuditLog.id)]


# ── Who may press them ───────────────────────────────────────────────────────

@pytest.mark.parametrize("what,body", [("findings/{}/page", {"page": 3}), ("findings/{}/delete", {}),
                                       ("findings/{}/bring-back", {}), ("files/clear", {"ids": [1]})])
def test_only_an_admin_can_press_a_button(site, db, held_back, what, body):  # noqa: F811
    before = public_counts(db)
    for who, status in ((None, 401), ("x", 401), ("reader", 403)):
        answer = press(site, what.format(held_back), who, **body)
        assert answer.status_code == status and answer.headers["cache-control"] == "private, no-store"
    assert public_counts(db) == before and history(db) == [] and len(waiting(db)) == 1
    assert site.get(f"{LOOK}/deleted", headers=bearer("reader")).status_code == 403


# ── Delete it ────────────────────────────────────────────────────────────────

def test_a_deleted_finding_leaves_the_list_and_moves_no_public_count(site, db, held_back):  # noqa: F811
    before = public_counts(db)
    assert press(site, f"findings/{held_back}/delete").json() == {"ok": True}
    db.expire_all()
    answer = admin_sources.read_needs_a_look(db, 1, 20)
    assert (answer["held_back"]["total"], answer["held_back"]["items"], answer["deleted"]) == (0, [], 1)
    assert public_counts(db) == before
    assert admin_waiting._findings_held_back(db) == {"count": 0} and before["held"] == 1
    row = db.get(Audit, held_back)
    assert (row.finding_text, row.publishable, row.quarantine_reason) == (WORDS, False, "removed_after_review")
    assert history(db) == [("sources.finding_deleted", str(held_back), {})]
    listed = site.get(f"{LOOK}/deleted", headers=bearer("admin")).json()
    assert [(one["id"], one["place"], one["year"]) for one in listed["items"]] == [(held_back, "Homa Bay County", "2021/22")]


def test_a_deleted_finding_stays_deleted_after_the_next_load(db, report, held_back):
    needs_a_look.delete_finding(db, held_back)
    db.commit()
    load(db, report)
    assert waiting(db) == [] and held_back not in shown(db)


def test_even_when_the_load_writes_it_as_a_new_row(db, report, held_back):
    needs_a_look.delete_finding(db, held_back)
    db.commit()
    db.add(extraction(report, WORDS.replace(" ", "  ")))
    db.commit()
    load(db, report)
    assert db.query(Audit).count() == 3
    assert waiting(db) == [] and len(shown(db)) == 1


def test_and_even_when_the_load_now_finds_its_page(db, report, held_back):
    """Then only the deletion keeps it off the site."""
    needs_a_look.delete_finding(db, held_back)
    db.commit()
    db.add(extraction(report, page=3))
    for one in db.query(Extraction).filter(Extraction.page_number.is_(None)):
        one.extracted_json = {**one.extracted_json, "pdf_page": 3}
    db.commit()
    load(db, report)
    assert len(shown(db)) == 1 and waiting(db) == []
    why = count_withheld_by_reason(db)
    assert why["removed_after_review"] == 2 and sum(why.values()) == count_withheld_audits(db) == 2
    assert backfill_publishable_audits(db) == {"published": 1, "withheld": 2}


def test_another_finding_with_the_same_words_is_left_alone(db, report, held_back):
    db.add_all([extraction(report, page=3), extraction(report)])
    db.commit()
    load(db, report)
    on_site = shown(db)
    needs_a_look.delete_finding(db, held_back)
    db.commit()
    load(db, report)
    assert shown(db) == on_site and len(on_site) == 2 and len(waiting(db)) == 1


def test_a_deleted_finding_can_be_brought_back_and_stays_back(site, db, report, held_back):  # noqa: F811
    press(site, f"findings/{held_back}/delete")
    db.add(extraction(report))
    db.commit()
    load(db, report)
    before = public_counts(db)
    assert press(site, f"findings/{held_back}/bring-back").status_code == 200
    db.expire_all()
    assert len(waiting(db)) == 2 and public_counts(db) == before
    assert db.get(Audit, held_back).quarantine_reason == "no_page_reference"
    load(db, report)
    assert len(waiting(db)) == 2 and admin_sources.list_deleted(db, 1, 20)["total"] == 0
    assert history(db)[-1] == ("sources.finding_brought_back", str(held_back), {})


def write_again(db, report, finding_id, words=WORDS):
    """A changed reading takes the old rows away and writes new ones (``extractors/reconciliation.py``)."""
    old = db.get(Audit, finding_id)
    read, known = old.extraction_id, {one for one, in db.query(Audit.id)}
    db.delete(old)
    db.flush()
    db.delete(db.get(Extraction, read))
    db.add(extraction(report, words))
    db.commit()
    load(db, report)
    (new,) = {one for one, in db.query(Audit.id)} - known or {finding_id}
    return new


def test_one_written_again_can_still_be_found_and_brought_back(site, db, report, held_back):  # noqa: F811
    db.add(extraction(report, "The last row, so that no number is used twice", 9, number=5))
    db.commit()
    load(db, report)
    press(site, f"findings/{held_back}/delete")
    new = write_again(db, report, held_back)
    assert new != held_back and waiting(db) == []
    answer = admin_sources.read_needs_a_look(db, 1, 20)
    assert answer["deleted"] == 1 and [one["id"] for one in admin_sources.list_deleted(db, 1, 20)["items"]] == [new]
    assert press(site, f"findings/{new}/bring-back").status_code == 200
    db.expire_all()
    assert [one["id"] for one in waiting(db)] == [new]


def test_one_the_report_no_longer_has_is_not_offered(db, report, held_back):
    needs_a_look.delete_finding(db, held_back)
    db.commit()
    db.query(Audit).filter(Audit.id == held_back).delete()
    db.commit()
    assert admin_sources.read_needs_a_look(db, 1, 20)["deleted"] == 0 and admin_sources.list_deleted(db, 1, 20)["items"] == []


def test_a_twin_written_again_is_not_taken_for_the_deleted_one(db, report, held_back):
    db.add(extraction(report, number=8))
    db.commit()
    load(db, report)
    db.query(Audit).filter(Audit.id == held_back).update({"external_reference": None})
    db.commit()
    needs_a_look.delete_finding(db, held_back)
    db.commit()
    twin = waiting(db)[0]["id"]
    db.add(Audit(**{name: getattr(db.get(Audit, twin), name) for name in (
        "entity_id", "period_id", "finding_text", "severity", "source_document_id", "external_reference")}))
    db.commit()
    backfill_publishable_audits(db)
    assert len(waiting(db)) == 2


def test_the_second_press_changes_nothing_and_says_what_happened(site, db, held_back):  # noqa: F811
    press(site, f"findings/{held_back}/delete")
    for what, body, said in (("delete", {}, "This finding was already deleted. Nothing was changed."),
                             ("page", {"page": 3}, "This finding was already deleted. Nothing was changed.")):
        answer = press(site, f"findings/{held_back}/{what}", **body)
        assert (answer.status_code, answer.json()["detail"]) == (409, said)
    press(site, f"findings/{held_back}/bring-back")
    answer = press(site, f"findings/{held_back}/bring-back")
    assert (answer.status_code, answer.json()["detail"]) == (409, "This finding was already brought back. Nothing was changed.")
    assert len(history(db)) == 2


def test_one_on_the_site_cannot_be_deleted_here_and_a_missing_one_is_not_there(site, db, held_back):  # noqa: F811
    on_site = shown(db)[0]
    answer = press(site, f"findings/{on_site}/delete")
    assert answer.status_code == 409 and "not held back any more" in answer.json()["detail"]
    assert press(site, "findings/999999/delete").status_code == 404
    assert shown(db) == [on_site] and history(db) == []


def test_nothing_changes_when_history_cannot_be_written(site, db, held_back, monkeypatch):  # noqa: F811
    before = public_counts(db)
    monkeypatch.setattr(buttons, "record_admin_action", lambda *_, **__: False)
    assert press(site, f"findings/{held_back}/delete").status_code == 503
    db.expire_all()
    assert public_counts(db) == before and len(waiting(db)) == 1
    assert admin_sources.list_deleted(db, 1, 20)["total"] == 0


def test_what_is_kept_on_the_report_is_really_saved_and_holds_no_words_or_names(site, db, report, held_back):  # noqa: F811
    press(site, f"findings/{held_back}/delete")
    # Asked in SQL: an equal value set on a JSON column is never written.
    stored = db.execute(text("SELECT CAST(metadata AS TEXT) FROM source_documents WHERE id = :id"), {"id": report.id}).scalar()
    assert json.loads(stored)["dataset_id"] == "oag"
    (kept,) = json.loads(stored)["finding_decisions_v1"]
    assert set(kept) == {"what", "finding", "entity", "period", "words", "reference", "others", "at"}
    assert "Homa" not in stored and "@" not in stored and "admin" not in stored


# ── Add the page ─────────────────────────────────────────────────────────────

@pytest.fixture
def cleared(monkeypatch):
    calls = []
    monkeypatch.setattr(buttons, "invalidate_all", lambda: calls.append(1))
    return calls


@pytest.mark.parametrize("page", [3, 4])
def test_a_finding_goes_on_the_site_at_the_page_its_words_start_on(site, db, held_back, cleared, page):  # noqa: F811
    """Page 3 has all of them. On page 4 they start at the foot and go on overleaf."""
    before = public_counts(db)
    assert press(site, f"findings/{held_back}/page", page=page).json() == {"ok": True, "page": page, "refreshed": True}
    db.expire_all()
    after = public_counts(db)
    assert (after["shown"], after["stored"], after["held"]) == (before["shown"] + 1, before["stored"] + 1, before["held"] - 1)
    row = db.get(Audit, held_back)
    assert (row.page_ref, row.publishable, row.quarantine_reason) == (f"p.{page}", True, None)
    assert held_back in shown(db) and waiting(db) == [] and cleared == [1]
    assert history(db) == [("sources.page_added", str(held_back), {"page": page})]
    again = press(site, f"findings/{held_back}/page", page=page)
    assert again.status_code == 409 and "not held back any more" in again.json()["detail"] and cleared == [1]


@pytest.mark.parametrize("page,status,said", [
    (2, 422, "The finding’s words aren’t on page 2. Nothing was changed."),
    (5, 422, "The finding’s words aren’t on page 5. Nothing was changed."),
    (6, 422, "This report has 5 pages. Nothing was changed."),
    (0, 422, "Invalid operations parameters"), ("3", 422, "Invalid operations parameters")])
def test_a_page_without_the_words_changes_nothing(site, db, held_back, cleared, page, status, said):  # noqa: F811
    before = public_counts(db)
    answer = press(site, f"findings/{held_back}/page", page=page)
    assert (answer.status_code, answer.json()["detail"]) == (status, said)
    db.expire_all()
    assert public_counts(db) == before and len(waiting(db)) == 1 and history(db) == [] and cleared == []


@pytest.mark.parametrize("meta", [{"pdf_artifact_v1": {"sha256": "b" * 64}}, {"pdf_artifact_v1": {"sha256": "../x"}}, {}])
def test_a_report_we_have_no_copy_of_cannot_be_checked(site, db, report, held_back, cleared, meta):  # noqa: F811
    report.meta = meta
    db.commit()
    answer = press(site, f"findings/{held_back}/page", page=3)
    assert (answer.status_code, answer.json()["detail"]) == (409, needs_a_look.NO_COPY)
    assert "private" not in answer.text and len(waiting(db)) == 1


def test_a_page_cannot_put_codes_on_the_site(site, db, report, cleared):  # noqa: F811
    db.add(extraction(report, "(cid:31)(cid:30)(cid:29)", 3))
    db.commit()
    load(db, report)
    answer = press(site, f"findings/{waiting(db)[0]['id']}/page", page=3)
    assert answer.status_code == 409 and shown(db) == []


def test_an_added_page_stays_after_the_next_load(db, report, held_back):
    needs_a_look.add_page(db, held_back, 3)
    db.commit()
    load(db, report)
    assert held_back in shown(db) and db.get(Audit, held_back).page_ref == "p.3" and waiting(db) == []


def test_an_added_page_is_put_on_a_new_row_too_but_not_on_other_words(db, report, held_back):
    needs_a_look.add_page(db, held_back, 3)
    db.commit()
    db.add_all([extraction(report), extraction(report, "Different words nobody checked", number=3)])
    db.commit()
    load(db, report)
    assert len(shown(db)) == 3 and [one["words"] for one in waiting(db)] == ["Different words nobody checked"]


def test_a_page_the_load_finds_itself_wins(db, report, held_back):
    needs_a_look.add_page(db, held_back, 3)
    db.commit()
    one = db.query(Extraction).filter(Extraction.page_number.is_(None)).one()
    one.extracted_json = {**one.extracted_json, "pdf_page": 4}
    db.commit()
    load(db, report)
    assert db.get(Audit, held_back).page_ref == "p.4"


def test_it_is_still_on_the_site_when_the_kept_answers_cannot_be_cleared(site, db, held_back, monkeypatch):  # noqa: F811
    def broken():
        raise RuntimeError("redis://secret")
    monkeypatch.setattr(buttons, "invalidate_all", broken)
    answer = press(site, f"findings/{held_back}/page", page=3)
    assert answer.json() == {"ok": True, "page": 3, "refreshed": False} and held_back in shown(db)


# ── Clear the list ───────────────────────────────────────────────────────────

@pytest.fixture
def files(db):
    rows = [document(db, "County Treasury", f"https://example.com/{n}.pdf", status=DocumentStatus.FAILED,
                     created_at=datetime(2026, 2, 18), meta={"fetch_error": "404"}) for n in range(3)]
    db.commit()
    return [row.id for row in rows]


def test_only_the_files_the_admin_saw_are_cleared_and_nothing_is_deleted(site, db, files):  # noqa: F811
    seen = admin_sources.read_unread_files(db)
    assert seen["ids"] == files
    later = document(db, "County Treasury", "https://example.com/later.pdf", status=DocumentStatus.FAILED)
    db.commit()
    assert press(site, "files/clear", ids=seen["ids"]).json() == {"ok": True, "files": 3}
    db.expire_all()
    left = admin_sources.read_unread_files(db)
    assert (left["total"], left["ids"], left["groups"][0]["count"]) == (1, [later.id], 1)
    assert [row["id"] for row in admin_sources.list_unread_files(db, 1, 25)["items"]] == [later.id]
    assert db.query(SourceDocument).count() == 4 and db.get(SourceDocument, files[0]).status == DocumentStatus.FAILED
    assert history(db) == [("sources.files_cleared", None, {"files": 3})]
    again = press(site, "files/clear", ids=seen["ids"])
    assert (again.status_code, again.json()["detail"]) == (409, "These files were already cleared. Nothing was changed.")
    assert len(history(db)) == 1


def fetch(db, file_id, *, works):
    """What ``fetch_document`` writes about a file it tried."""
    row = db.get(SourceDocument, file_id)
    if works:
        row.status, row.md5, row.last_verified_at = DocumentStatus.AVAILABLE, "c" * 32, datetime(2027, 1, 2)
    else:
        row.meta = {**row.meta, "fetch_error": "Another answer"}
        row.status, row.http_status, row.last_seen_at = DocumentStatus.FAILED, 503, datetime(2027, 1, 3)
    db.commit()


def test_a_cleared_file_stays_cleared_when_the_night_fails_to_read_it_again(db, files):
    needs_a_look.clear_files(db, files, ())
    db.commit()
    fetch(db, files[0], works=False)
    assert admin_sources.read_unread_files(db)["total"] == 0


def test_one_that_was_read_and_then_fails_is_new(db, files):
    needs_a_look.clear_files(db, files, ())
    db.commit()
    fetch(db, files[0], works=True)
    assert admin_sources.read_unread_files(db)["total"] == 0
    fetch(db, files[0], works=False)
    assert admin_sources.read_unread_files(db)["ids"] == [files[0]]


def test_a_file_a_finding_on_the_site_uses_is_not_cleared(db, files):
    db.add(Audit(entity_id=place(db, "Homa Bay County").id, period_id=period(db, "FY2021/22", "2021-07-01", "2022-06-30").id,
                 finding_text="Words", severity=Severity.INFO, source_document_id=files[1], page_ref="p.1"))
    db.commit()
    assert needs_a_look.clear_files(db, files, ()) == 2
    assert admin_sources.read_unread_files(db)["ids"] == [files[1]]


@pytest.mark.parametrize("ids", [[], ["1"], [0], [True], list(range(1, 5002))])
def test_a_wrong_list_is_refused(site, db, files, ids):  # noqa: F811
    assert site.post(f"{LOOK}/files/clear", headers=bearer("admin"), json={"ids": ids}).status_code == 422
    assert admin_sources.read_unread_files(db)["total"] == 3


# ── While a load is reading ──────────────────────────────────────────────────

def test_a_decision_waits_while_a_load_is_reading(site, db, held_back, files, monkeypatch):  # noqa: F811
    monkeypatch.setattr(needs_a_look, "_reading", lambda _, domains: "audits" in domains)
    for what, body in ((f"findings/{held_back}/delete", {}), (f"findings/{held_back}/page", {"page": 3}), ("files/clear", {"ids": files})):
        answer = press(site, what, **body)
        assert answer.status_code == 409 and "Try again" in answer.json()["detail"]
    assert len(waiting(db)) == 1 and admin_sources.read_unread_files(db)["total"] == 3 and history(db) == []


def test_it_watches_the_lock_the_load_really_holds(db):
    for domain in ("audits", "pending_bills"):
        assert needs_a_look.load_key(domain) == DomainExecution(lambda: Session(db.get_bind()), domain, None).key


@on_postgres
def test_while_the_load_holds_its_own_lock_nothing_changes(site, db, held_back, files):  # noqa: F811
    load_now = DomainExecution(sessionmaker(db.get_bind()), "audits", None)
    load_now.open()
    try:
        answer = press(site, f"findings/{held_back}/delete")
        assert (answer.status_code, "Try again" in answer.json()["detail"]) == (409, True)
        assert press(site, "files/clear", ids=files).status_code == 409
    finally:
        load_now.close()
    assert press(site, f"findings/{held_back}/delete").status_code == 200


@on_postgres
def test_two_admins_at_once_make_one_change(db, held_back, files):
    factory = sessionmaker(db.get_bind(), autoflush=False)

    def one(work):
        with factory() as session:
            try:
                work(session)
                session.commit()
                return "done"
            except needs_a_look.Refused as refused:
                session.rollback()
                return refused.message
    for work, said in ((lambda s: needs_a_look.delete_finding(s, held_back), "This finding was already deleted. Nothing was changed."),
                       (lambda s: needs_a_look.bring_back(s, held_back), "This finding was already brought back. Nothing was changed."),
                       (lambda s: needs_a_look.add_page(s, held_back, 3), "This finding is not held back any more. Nothing was changed."),
                       (lambda s: needs_a_look.clear_files(s, files, ()), "These files were already cleared. Nothing was changed.")):
        with ThreadPoolExecutor(4) as pool:
            assert sorted(pool.map(one, [work] * 4)) == sorted(["done", said, said, said])
