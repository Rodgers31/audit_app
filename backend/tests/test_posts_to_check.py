"""The Posts page: what waits, oldest first, with the figure and its source on each card."""
from datetime import datetime, timezone
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import event

import supabase_auth
from database import get_db
from routers import admin_site
from services import audit_records, post_figures, posts_to_check
from social.contracts import canonical_hash
from social.models import SocialAccount, SocialControls, SocialPost, SocialPostRevision

PAGE = "/api/v1/admin/post-figures/to-check"
COB = "https://cob.go.ke/download/county-report/?wpdmdl=16482"
NAIROBI = "Nairobi County owes KES 86.9 billion in unpaid bills."
TAX = "Kenya’s yearly tax result for 2025/26 is on the Revenue Authority’s site."
ONE_POST = "/api/v1/admin/post-figures/of-post"


@pytest.fixture(autouse=True)
def no_findings(monkeypatch):
    monkeypatch.setattr(audit_records, "findings", lambda db, **asked: {"findings": []})
    monkeypatch.setattr(audit_records, "ministries", lambda db: {"groups": []})
    post_figures.forget()


@pytest.fixture
def site(db_session, monkeypatch):
    real = supabase_auth._decode_supabase_jwt
    monkeypatch.setattr(supabase_auth, "_decode_supabase_jwt",
                        lambda token: {"sub": token} if token in {"admin", "reader"} else real(token))
    monkeypatch.setattr(supabase_auth, "_fetch_roles",
                        lambda uid: ("nobody@example.invalid", ["admin"] if uid == "admin" else ["user"]))
    app = FastAPI()
    app.include_router(admin_site.router)
    app.dependency_overrides[get_db] = lambda: db_session
    return TestClient(app, raise_server_exceptions=False)


def write(db, title, words, source, created, state="pending_review", accounts=(), **more):
    post = SocialPost(id=uuid4(), title=title, content_type="general", editorial_state=state, origin_type="manual",
                      created_at=datetime.fromisoformat(created).replace(tzinfo=timezone.utc), **more)
    db.add(post)
    db.flush()
    document = {"schema_version": 1, "master": {"text": words, "link": "https://www.auditgava.com/", "hashtags": [], "media": []},
                "targets": [{"account_id": str(account.id), "format": "text", "overrides": {}} for account in accounts]}
    evidence = {"references": [{"url": url, "label": label} for url, label in source]}
    revision = SocialPostRevision(id=uuid4(), post_id=post.id, revision_no=1, document=document, evidence_snapshot=evidence,
                                  content_hash=canonical_hash({"document": document, "evidence_snapshot": evidence}))
    db.add(revision)
    db.flush()
    post.current_revision_id = revision.id
    db.commit()
    return str(post.id)


def read(site, path=PAGE, status=200):
    answer = site.get(path, headers={"Authorization": "Bearer admin"})
    assert answer.status_code == status, answer.text
    return answer.json()


def test_oldest_first_with_the_figure_or_why_there_is_none(site, db_session):
    account = SocialAccount(id=uuid4(), platform="facebook", api_product="fixture", connection_method="fixture",
                            external_account_id="1", display_name="Page", connection_state="connected", publishing_enabled=True,
                            capability_snapshot={}, granted_scopes=[])
    db_session.add(account)
    tax = write(db_session, "A tax report is out", TAX, [("https://www.kra.go.ke/results", "Primary source")], "2026-11-02T08:00:00", accounts=[account])
    nairobi = write(db_session, "Nairobi’s unpaid bills", NAIROBI, [(COB, None)], "2026-11-01T08:00:00", accounts=[account])
    write(db_session, "Not finished", "Words", [], "2026-10-01T08:00:00", state="draft")
    write(db_session, "Dropped", "Words", [], "2026-10-01T08:00:00", state="rejected")
    write(db_session, "Put away", "Words", [], "2026-10-01T08:00:00", state="archived")
    write(db_session, "Approved", "Words", [], "2026-10-01T08:00:00", state="approved")
    answer = read(site)
    assert [post["id"] for post in answer["posts"]] == [nairobi, tax] and answer["total"] == 2 and answer["old_drafts"] == 3
    first, second = answer["posts"]
    assert first["figure"]["key"] == "county-unpaid-bills:nairobi:2025/26" and first["needs_a_figure"] is False
    assert first["sources"] == [{"url": COB, "publisher": "Controller of Budget"}]
    assert (first["created_at"], first["platforms"], first["own_picture"]) == ("2026-11-01T08:00:00Z", ["facebook"], None)
    assert second["figure"] is None and second["needs_a_figure"] is True and second["words"] == TAX
    assert second["sources"][0]["publisher"] == "Revenue Authority"


def test_ideas_are_the_four_drawn_kinds_and_never_a_post_that_waits(site, db_session):
    assert [idea["key"].split(":")[0] for idea in read(site)["ideas"]] == list(post_figures.IDEAS)
    kilifi = post_figures.figures(db_session, q="Kilifi owes suppliers")["figures"][0]
    assert kilifi["key"] in {idea["key"] for idea in read(site)["ideas"]}
    write(db_session, "Kilifi", kilifi["words"], [(kilifi["source"]["url"], None)], "2026-11-01T08:00:00")
    ideas = read(site)["ideas"]
    assert len(ideas) == 4 and not [idea for idea in ideas if "Kilifi" in idea["sentence"]]
    assert all(idea["picture"]["style"] != "bar" or len(idea["picture"]["parts"]) == 2 for idea in ideas)


def test_nothing_waiting(site):
    answer = read(site)
    assert (answer["posts"], answer["total"], answer["pages"], answer["old_drafts"]) == ([], 0, 1, 0) and answer["ideas"]


def test_it_says_if_posting_is_on(site, db_session):
    assert read(site)["posting_on"] is False
    controls = db_session.get(SocialControls, 1) or SocialControls(id=1)
    controls.publishing_enabled = True
    db_session.add(controls)
    db_session.commit()
    assert read(site)["posting_on"] is True


def test_many_posts_come_in_pages_without_a_read_for_each(site, db_session):
    for day in range(1, 24):
        write(db_session, f"Post {day}", TAX, [], f"2026-11-{day:02d}T08:00:00")
    asked = []

    def count(conn, cursor, statement, *rest):
        asked.append(statement)
    event.listen(db_session.get_bind(), "before_cursor_execute", count)
    try:
        first = read(site)
    finally:
        event.remove(db_session.get_bind(), "before_cursor_execute", count)
    assert [post["title"] for post in first["posts"]] == [f"Post {day}" for day in range(1, 21)] and first["pages"] == 2
    assert len(asked) <= 6
    assert [post["title"] for post in read(site, PAGE + "?page=2")["posts"]] == ["Post 21", "Post 22", "Post 23"]


def test_the_figure_of_one_saved_post(site, db_session):
    post = write(db_session, "Nairobi", NAIROBI, [(COB, None)], "2026-11-01T08:00:00", state="draft")
    answer = read(site, f"{ONE_POST}/{post}")
    assert answer["figure"]["proof"]["printed"] == "86,899.38" and answer["needs_a_figure"] is False
    assert "no such post" in read(site, f"{ONE_POST}/{uuid4()}", 404)["detail"]
    read(site, f"{ONE_POST}/7", 422)


@pytest.mark.parametrize("url, label, expected", [
    ("https://www.kra.go.ke/a", "Primary source", "Revenue Authority"), ("https://kra.go.ke/a", None, "Revenue Authority"),
    ("https://notkra.go.ke/a", None, "notkra.go.ke"), ("https://www.example.org/a", None, "example.org"), ("https://example.org/a", "A paper", "A paper")])
def test_who_put_the_report_out(url, label, expected):
    assert posts_to_check.publisher_of(url, label) == expected


@pytest.mark.parametrize("path", [PAGE, f"{ONE_POST}/{uuid4()}"])
@pytest.mark.parametrize("who, status", [(None, 401), ("made-up", 401), ("reader", 403)])
def test_it_is_for_admins_only(site, path, who, status):
    assert site.get(path, headers={"Authorization": f"Bearer {who}"} if who else {}).status_code == status


def test_a_failed_read_says_nothing_about_the_database(site, monkeypatch):
    def fail(*args):
        raise RuntimeError("postgresql://owner:hunter2@db.example.com")
    monkeypatch.setattr(posts_to_check, "read_page", fail)
    assert read(site, status=503) == {"detail": "Operations data unavailable"}
