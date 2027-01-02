"""Handing in a report: one link for one file, and nothing is kept that isn't the file that was promised.

The store is a dictionary. No file passes through the server, and none leaves this computer.
"""
import hashlib
import json
from datetime import timedelta
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select, update

from database import get_db
from models import IngestionJob, IngestionStatus
from routers import admin_reports as routes, admin_site
from seeding.run_records import add_run, add_switch, change_run
from services import admin_runs, handed_in_reports as reports, handed_in_store
from tests.made_up_reports import COUNTY, NATIONAL, ROOT, MadeUpStore, county_report
from tests.test_admin_runs import RUNS, clock, db, factory, github, the_load_says  # noqa: F401
from tests.test_admin_site import bearer, login, unguarded  # noqa: F401
from utils.audit_policy import safe_audit_payload

REPORTS = "/api/v1/admin/reports"
FULL_NATIONAL = ROOT + "national-government-budget-implementation-review-report-fy-2025-2026/?wpdmdl=16481"
FULL_COUNTY = ROOT + "county-governments-budget-implementation-review-report-for-the-financial-year-2025-26/?wpdmdl=16482"


@pytest.fixture
def store(monkeypatch):
    made = MadeUpStore()
    monkeypatch.setattr(handed_in_store, "store", lambda: made)
    return made


@pytest.fixture
def history(monkeypatch):
    kept = []
    for place in (routes, __import__("routers.admin_runs", fromlist=["x"])):
        monkeypatch.setattr(place, "record_admin_action", lambda db, *, actor, action, target_type, target_id, payload=None:
                            kept.append((actor.id, action, target_id, safe_audit_payload(action, payload or {}))))
    return kept


@pytest.fixture
def site(db, github, clock, history, store, login, monkeypatch):  # noqa: F811
    monkeypatch.setattr(reports, "now_utc", lambda: clock.now)
    app = FastAPI()
    app.include_router(admin_site.router)
    app.dependency_overrides[get_db] = lambda: db
    client = TestClient(app, raise_server_exceptions=False, headers=bearer("admin"))

    def ask(body=b"%PDF-1.4 made up %%EOF", address=COUNTY, **more):
        return client.post(REPORTS, json={"sha256": hashlib.sha256(body).hexdigest(), "bytes": len(body), "address": address, **more})

    def add(body=b"%PDF-1.4 made up %%EOF", address=COUNTY, sent=None):
        given = ask(body, address).json()
        store.put(given["upload"]["url"], body if sent is None else sent)
        return client.post(f"{REPORTS}/{given['file']['id']}/arrived")
    client.ask, client.add = ask, add
    client.look = lambda: client.get(REPORTS).json()
    client.away = lambda file: client.post(f"{REPORTS}/{file['id']}/throw-away")
    return client


def refused(answer, code, status=409):
    assert (answer.status_code, answer.json().get("code")) == (status, code), answer.json()
    assert answer.json()["text"] == reports.REASONS[code]


def rows(db):  # noqa: F811
    return [dict(row._mapping) for row in db.execute(select(reports.files).order_by(reports.files.c.asked_at))]


def test_every_route_is_for_admins_only(site, store):
    assert unguarded(site.app) == []
    anybody = TestClient(site.app, raise_server_exceptions=False)
    for method, path in (("GET", REPORTS), ("POST", REPORTS), ("POST", f"{REPORTS}/{uuid4()}/arrived"), ("POST", f"{REPORTS}/{uuid4()}/throw-away")):
        for headers, expected in ((None, 401), (bearer("x"), 401), (bearer("reader"), 403)):
            assert anybody.request(method, path, headers=headers, json={"sha256": "a" * 64, "bytes": 5, "address": COUNTY}).status_code == expected
    assert not store.links
    assert site.get(REPORTS).status_code == 200
    assert site.post(f"{REPORTS}/{uuid4()}/arrived").status_code == site.post(f"{REPORTS}/{uuid4()}/throw-away").status_code == 404


def test_a_file_is_promised_sent_checked_and_written_in_the_history(site, db, store, history):  # noqa: F811
    body = county_report()
    answer = site.ask(body)
    assert answer.status_code == 201 and answer.headers["cache-control"] == "private, no-store"
    file, upload = answer.json()["file"], answer.json()["upload"]
    assert (file["state"], file["kind"], file["year"], file["part"]) == ("asked", "county", "2025/26", "9M")
    assert store.links == [("put", f"handed-in/{file['sha256']}/{file['id']}.pdf", len(body), 600)]
    assert upload["headers"]["If-None-Match"] == "*" and upload["until"] == "2027-01-01T14:10:00Z" and not history
    refused(site.post(f"{REPORTS}/{file['id']}/arrived"), "not_here_yet")

    assert store.put(upload["url"], body) == 200
    assert store.put(upload["url"], b"another") == 412, "the link works once"
    here = site.post(f"{REPORTS}/{file['id']}/arrived").json()
    assert (here["state"], here["address"]) == ("here", COUNTY)
    assert {use["source"]: use["ready"] for use in here["uses"]} == {"stalled_projects": True}
    again = site.post(f"{REPORTS}/{file['id']}/arrived")
    assert again.status_code == 200 and again.json()["state"] == "here"
    assert history == [("admin", "reports.handed_in", file["id"], {"kind": "county", "year": "2025/26", "part": "9M", "sha256": file["sha256"]})]
    # Who and when are ours to know, and the link is nobody's.
    (kept,) = rows(db)
    assert (kept["handed_in_by"], kept["read_link"]) == ("admin", None) and kept["here_at"]
    assert "admin" not in json.dumps(site.look()["files"]) and "?put" not in json.dumps(site.look())


@pytest.mark.parametrize("sent, why", [
    (b"%PDF-1.4 tampered %%EOF.", "changed_on_the_way"), (b"%PDF-1.4 mad3 up %%EOF", "changed_on_the_way"), (b"", "changed_on_the_way")])
def test_a_file_that_changed_on_the_way_is_refused_and_deleted(site, store, history, sent, why):
    answer = site.add(sent=sent).json()
    assert (answer["state"], answer["reason"]["code"]) == ("refused", why)
    assert not store.files and not history and site.look()["files"] == []


def test_a_file_of_another_size_is_refused_without_reading_it(site, store, monkeypatch):
    monkeypatch.setattr(store, "read", lambda *_: pytest.fail("it was read"))
    assert site.add(sent=b"%PDF-1.4 far more than was promised %%EOF").json()["reason"]["code"] == "changed_on_the_way"


@pytest.mark.parametrize("body, why", [(b"PK\x03\x04 a spreadsheet %%EOF", "not_a_pdf"), (b"<html>%PDF-1.4 %%EOF", "not_a_pdf"),
                                       (b"%PDF-1.4 cut off in the mid", "file_broken")])
def test_what_isnt_a_whole_pdf_is_refused_and_deleted(site, store, body, why):
    assert site.add(body).json()["reason"] == reports.reason(why) and not store.files


def test_a_link_used_late_and_a_closed_tab_leave_nothing_behind(site, db, clock, store):  # noqa: F811
    body = b"%PDF-1.4 made up %%EOF"
    first = site.ask(body).json()
    # The tab is opened again before it ends: the same file is still on its way.
    assert [file["state"] for file in site.look()["files"]] == ["asked"]
    clock.on(minutes=31)
    store.put(first["upload"]["url"], body)
    refused(site.post(f"{REPORTS}/{first['file']['id']}/arrived"), "too_late")
    assert not store.files and site.look()["files"] == []
    # Nobody came back for this one. The next look at the page clears it.
    second = site.ask(body).json()
    store.put(second["upload"]["url"], body)
    clock.on(minutes=31)
    assert site.look()["files"] == [] and not store.files
    assert [(row["state"], row["cleared"]) for row in rows(db)] == [("late", True), ("late", True)]


def test_a_link_still_open_after_a_refusal_cannot_leave_a_file(site, clock, store):
    given = site.ask().json()
    store.put(given["upload"]["url"], b"something else")
    site.post(f"{REPORTS}/{given['file']['id']}/arrived")
    store.put(given["upload"]["url"], b"and again")
    clock.on(minutes=31)
    site.look()
    assert not store.files


def test_the_same_file_in_two_tabs_is_one_file(site, db, store):  # noqa: F811
    body = b"%PDF-1.4 made up %%EOF"
    one, two = site.ask(body).json(), site.ask(body).json()
    assert store.put(one["upload"]["url"], body) == store.put(two["upload"]["url"], body) == 200
    refused(site.post(f"{REPORTS}/{one['file']['id']}/arrived"), "too_late")
    assert site.post(f"{REPORTS}/{two['file']['id']}/arrived").json()["state"] == "here"
    assert site.ask(body).json() == {"file": {**site.look()["files"][0]}, "upload": None}
    # Both had been promised before either came: the database keeps one.
    db.execute(update(reports.files).where(reports.files.c.id == one["file"]["id"]).values(state="asked"))
    db.commit()
    assert site.post(f"{REPORTS}/{one['file']['id']}/arrived").json()["id"] == two["file"]["id"]
    assert [row["state"] for row in rows(db)].count("here") == 1


def test_only_the_admin_it_was_made_for_can_finish_it(site, db):  # noqa: F811
    given = site.ask().json()
    db.execute(update(reports.files).values(handed_in_by="another admin"))
    db.commit()
    assert site.post(f"{REPORTS}/{given['file']['id']}/arrived").status_code == 404 and site.look()["files"] == []


@pytest.mark.parametrize("address, code", [
    (None, "not_their_address"), ("", "not_their_address"), ("https://example.invalid/report.pdf", "not_their_address"),
    (COUNTY.replace("https", "http"), "not_their_address"), (COUNTY.replace("cob.go.ke", "cob.go.ke.example.invalid"), "not_their_address"),
    (COUNTY.replace("cob.go.ke", "cob.go.ke@example.invalid"), "not_their_address"), (COUNTY.split("?")[0], "not_their_address"),
    ("https://cob.go.ke/wp-content/uploads/a.pdf", "not_their_address"), (COUNTY + "\nhttps://example.invalid", "not_their_address"),
    (ROOT + "a-circular-fy-2025-26/?wpdmdl=9", "not_known"), (COUNTY.replace("first-nine-months", "last-three-months"), "not_known"),
    (COUNTY.replace("2025-26", "2025-28"), "not_known")])
def test_only_a_reports_own_address_on_its_publishers_site(site, store, address, code):
    refused(site.ask(address=address), code)
    assert not store.links


def test_every_report_of_theirs_can_be_added(site, store):
    assert site.ask(address=FULL_NATIONAL).status_code == 201


def test_an_address_as_a_browser_copies_it_is_understood(site):
    file = site.ask(address=COUNTY.replace("cob.go.ke", "www.cob.go.ke") + "&refresh=67abc").json()["file"]
    assert file["address"] == COUNTY


@pytest.mark.parametrize("address, kind, year, part", [
    (COUNTY, "county", "2025/26", "9M"), (NATIONAL, "national", "2025/26", "9M"), (FULL_COUNTY, "county", "2025/26", ""),
    (FULL_NATIONAL, "national", "2025/26", ""), (reports.WANTED[0].address, "national", "2024/25", ""), (reports.WANTED[1].address, "national", "2025/26", "Q1"),
    (ROOT + "annual-county-governments-budget-implementation-review-report-fy-2020-21/?wpdmdl=1", "county", "2020/21", ""),
    (ROOT + "county-governments-budget-implementation-review-report-for-the-first-half-of-fy-2025-26/?wpdmdl=2", "county", "2025/26", "H1")])
def test_the_address_says_which_report_it_is(address, kind, year, part):
    found = reports.report_at(address)
    assert (found.kind, found.year, found.part, found.address) == (kind, year, part, address)


def test_which_sources_take_a_file_is_written_in_one_place(monkeypatch):
    def ready():
        return {(use.source, use.full_year) for use in reports.USES if use.ready}
    assert ready() == {("stalled_projects", None), ("national_budget", False)}
    assert {use.source for use in reports.uses_of(reports.report_at(FULL_COUNTY))} == {"stalled_projects", "counties_budget", "pending_bills"}
    assert [use.ready for use in reports.uses_of(reports.report_at(FULL_NATIONAL))] == [False]


def test_bigger_than_the_store_takes_is_refused_before_anything_is_sent(site, store):
    refused(site.ask(bytes=reports.MOST_BYTES + 1), "too_big")
    assert site.ask(bytes=0).status_code == site.ask(name="x").status_code == 422 and not store.links
    assert site.ask(bytes=reports.MOST_BYTES).status_code == 201
    assert site.look()["most_bytes"] == 64 * 1024 * 1024


def test_a_copy_that_differs_from_the_one_we_read_ourselves_is_refused(site, db, clock, store):  # noqa: F811
    def read(sha256, when):
        db.add(IngestionJob(domain="stalled_projects", status=IngestionStatus.COMPLETED, dry_run=False, started_at=when, meta={"saved_reports": [
            {"url": COUNTY, "sha256": sha256, "bytes": 9, "created_at": 1.0, "fingerprint": None}]}))
        db.commit()
    from datetime import datetime
    now = datetime.utcnow()
    read("f" * 64, now)
    refused(site.ask(), "not_their_copy")
    assert not store.links
    read(hashlib.sha256(b"%PDF-1.4 made up %%EOF").hexdigest(), now + timedelta(seconds=1))
    assert site.ask().status_code == 201


# ── The two a fix waits for ─────────────────────────────────────────────────

@pytest.mark.parametrize("which", [0, 1])
def test_the_two_the_fix_waits_for_are_kept_and_never_put_on_the_site(site, db, store, github, history, monkeypatch, which):  # noqa: F811
    """The second is a report for part of a year. National spending could read it, and still it isn't for that."""
    body = b"%PDF-1.4 the very file %%EOF"
    sha256 = hashlib.sha256(body).hexdigest()
    both = list(reports.WANTED)
    first = both[which]
    both[which] = reports.Wanted(sha256, len(body), first.address, first.year, first.part)
    monkeypatch.setattr(reports, "WANTED", tuple(both))
    assert [(item["year"], item["part"], item["have"]) for item in site.look()["waiting"]] == [("2024/25", "", False), ("2025/26", "Q1", False)]
    refused(site.ask(b"%PDF-1.4 not that one %%EOF", first.address), "not_the_file")
    refused(site.ask(body, bytes=len(body) + 1), "not_the_file")

    file = site.add(body, None).json()   # the fingerprint says which it is, so no address is needed
    assert (file["state"], file["wanted"], file["uses"], file["address"]) == ("here", True, [], first.address)
    assert [item["have"] for item in site.look()["waiting"]] == [which == 0, which == 1] and len(history) == 1
    answer = site.post(f"{RUNS}/national_budget", json={"kind": "try", "file": sha256})
    assert answer.json()["code"] == "file_not_ready" and not github.asked
    # It doesn't stand in the way of another report.
    assert site.add().json()["state"] == "here"


def test_the_two_are_the_files_the_script_expects():
    """From backend/seeding/domains/fiscal_summary/history_measures.py in pull request 1305, read on 1 January 2027."""
    assert [(one.sha256[:8], one.bytes, one.address[-5:]) for one in reports.WANTED] == [
        ("a99fff8e", 15_791_559, "16252"), ("7361a3bc", 13_503_733, "16327")]


# ── With a run ──────────────────────────────────────────────────────────────

def start(site, github, file, kind="try", of=None, source="stalled_projects"):  # noqa: F811
    answer = site.post(f"{RUNS}/{source}", json={"kind": kind, "file": file["sha256"], **({"of": of} if of else {})})
    return answer.json()


def ends(site, db, github, run, **more):  # noqa: F811
    github.begins()
    the_load_says(db, run["id"], **more)
    github.begins("completed", "success")
    site.get(f"{RUNS}/run/{run['id']}")


def test_a_try_lends_github_a_link_and_never_the_key(site, db, github, store):  # noqa: F811
    file = site.add().json()
    run = start(site, github, file)
    assert (run["state"], run["file"]) == ("asked", file["sha256"])
    (kept,) = rows(db)
    assert kept["read_link"].endswith("?read") and store.links[-1][2] == 45 * 60
    # What GitHub is sent is public, so the link isn't in it.
    assert "store.invalid" not in json.dumps(github.sent) and "store.invalid" not in json.dumps(run) + json.dumps(site.look())
    assert site.look()["files"][0]["run"] == {"id": run["id"], "source": "stalled_projects"}
    refused(site.away(file), "being_read")
    ends(site, db, github, run)
    assert site.away(file).json()["state"] == "gone" and not store.files
    assert [row["read_link"] for row in rows(db)] == [None]


def test_a_source_that_cant_read_the_report_is_refused(site, github):  # noqa: F811
    file = site.add().json()
    for source in ("counties_budget", "pending_bills", "national_budget", "debt_timeline"):
        assert start(site, github, file, source=source)["code"] == "file_not_ready"
    assert not github.asked


def test_a_load_follows_a_try_of_the_same_file(site, db, github):  # noqa: F811
    file = site.add().json()
    run = start(site, github, file)
    ends(site, db, github, run)
    github.start = (200, {"workflow_run_id": 77})
    assert site.post(f"{RUNS}/stalled_projects", json={"kind": "load", "of": run["id"]}).json()["code"] == "try_first"
    load = start(site, github, file, "load", run["id"])
    assert (load["state"], load["kind"], load["file"]) == ("asked", "load", file["sha256"])


@pytest.mark.parametrize("said", [{"state": "finished"}, {"state": "failed", "kept": {"figures": "x", "changes": "y"}}])
def test_a_report_figures_rest_on_is_kept(site, db, github, store, said):  # noqa: F811
    """Also when GitHub went quiet after saving: what a load keeps is saved with its figures."""
    file = site.add().json()
    run = start(site, github, file)
    ends(site, db, github, run)
    load = start(site, github, file, "load", run["id"])
    ends(site, db, github, load, **said)
    refused(site.away(file), "keeps_figures")
    assert store.files and site.look()["files"][0]["uses"] == [{"source": "stalled_projects", "ready": True, "loaded": True}]


def test_after_its_figures_were_put_back_it_starts_again_with_a_check(site, db, github, clock):  # noqa: F811
    file = site.add().json()
    run = start(site, github, file)
    ends(site, db, github, run)
    clock.on(minutes=1)
    load = start(site, github, file, "load", run["id"])
    ends(site, db, github, load)
    change_run(db, load["id"], over_at=clock.now)
    assert site.look()["files"][0]["run"]["id"] == load["id"]
    back = str(uuid4())
    assert add_run(db, id=back, source="stalled_projects", kind="put_back", of_run=load["id"], release_sha="a" * 40, asked_by="admin", asked_at=clock.now)
    assert site.look()["files"][0]["run"]["id"] == load["id"], "it isn't back before that is done"
    change_run(db, back, state="finished", started_at=clock.now, finished_at=clock.now, over_at=clock.now)
    assert site.look()["files"][0]["run"] is None
    refused(site.away(file), "keeps_figures")


def test_one_report_at_a_time(site, db, github, store):  # noqa: F811
    site.add()
    refused(site.ask(b"%PDF-1.4 the next one %%EOF", NATIONAL), "finish_first")
    assert site.away(site.look()["files"][0]).json()["state"] == "gone"
    assert site.ask(b"%PDF-1.4 the next one %%EOF", NATIONAL).status_code == 201


def test_throwing_it_away_really_deletes_it_and_says_so_when_it_cant(site, db, store, history, clock):  # noqa: F811
    file = site.add().json()
    store.silent = True
    refused(site.away(file), "store_silent", 503)
    assert store.files and site.look()["files"][0]["state"] == "here"
    store.silent = False
    assert site.away(file).json()["state"] == "gone" and not store.files
    assert site.away(file).json()["state"] == "gone"
    assert [entry[1] for entry in history] == ["reports.handed_in", "reports.thrown_away"]
    (kept,) = rows(db)
    assert kept["gone_by"] == "admin" and kept["gone_at"]
    assert site.ask().status_code == 201, "the same file can be added again"


# ── What isn't there yet ────────────────────────────────────────────────────

def test_without_the_store_the_page_opens_and_says_so(site, monkeypatch):
    monkeypatch.undo()
    for name in handed_in_store.SETTINGS:
        monkeypatch.delenv(name, raising=False)
    assert handed_in_store.store() is None
    with pytest.raises(reports.Refused, match="no_store"):
        reports.ask(None, sha256="a" * 64, size=5, address=COUNTY, by="x")


def test_the_page_says_what_is_missing(site, db, monkeypatch):  # noqa: F811
    monkeypatch.setattr(handed_in_store, "store", lambda: None)
    answer = site.look()
    assert answer["why_not"] == reports.reason("no_store") and len(answer["waiting"]) == 2
    refused(site.ask(), "no_store", 503)
    assert site.post(f"{RUNS}/stalled_projects", json={"kind": "try", "file": "a" * 64}).json()["code"] == "file_not_ready"
    reports.files.drop(db.get_bind())
    db.commit()
    answer = site.get(REPORTS)
    assert answer.status_code == 200 and answer.json()["why_not"] == reports.reason("no_table")
    assert answer.json()["files"] == answer.json()["waiting"] == []


@pytest.mark.parametrize("settings", [
    {}, {"HANDED_IN_R2_ENDPOINT": "https://example.invalid"}, {"HANDED_IN_R2_ENDPOINT": "http://" + "a" * 32 + ".r2.cloudflarestorage.com"},
    {"HANDED_IN_R2_BUCKET": "Not A Bucket"}, {"HANDED_IN_R2_SECRET_KEY": " "}])
def test_the_real_link_takes_one_file_of_one_size(monkeypatch, settings):
    """Made by the real signing code. Nothing is sent."""
    from urllib.parse import parse_qs, urlsplit

    whole = {"HANDED_IN_R2_ENDPOINT": "https://" + "a" * 32 + ".r2.cloudflarestorage.com", "HANDED_IN_R2_BUCKET": "made-up-reports",
             "HANDED_IN_R2_ACCESS_KEY": "made-up", "HANDED_IN_R2_SECRET_KEY": "made-up-too"}
    for name, value in {**whole, **settings}.items():
        monkeypatch.setenv(name, value)
    found = handed_in_store.store()
    if settings:
        assert found is None
        return
    given = found.link_to_put("handed-in/x.pdf", 1234, 600)
    url = urlsplit(given["url"])
    signed = parse_qs(url.query)
    assert url.path == "/made-up-reports/handed-in/x.pdf" and signed["X-Amz-Expires"] == ["600"]
    assert {"content-length", "content-type", "host", "if-none-match"} == set(signed["X-Amz-SignedHeaders"][0].split(";"))
    assert "checksum" not in given["url"].lower() and "made-up-too" not in given["url"]
    assert urlsplit(found.link_to_read("handed-in/x.pdf", 60)).path == url.path


# ── What we wait for ────────────────────────────────────────────────────────

def nights(monkeypatch, *missed):
    from services import nights as real

    monkeypatch.setattr(real, "read_nights", lambda db, count: {"nights": [
        {"state": "partly", "sources": [{"source": source, "state": "no_answer" if source in names else "loaded"}
                                        for source in ("stalled_projects", "counties_budget", "imf_weo")]} for names in missed]})


def test_a_source_that_keeps_missing_is_waited_for(site, db, monkeypatch):  # noqa: F811
    both, imf = ("stalled_projects", "counties_budget", "imf_weo"), ("imf_weo",)
    nights(monkeypatch, both, imf, both, both, imf)
    waited = {item["source"]: (item["missed"], item["ready"], item["page"]) for item in site.look()["waiting"] if item["source"]}
    assert waited == {"stalled_projects": (3, True, reports.COUNTY_PAGE), "counties_budget": (3, False, reports.COUNTY_PAGE)}
    for quiet in ((imf, both, both, both), (both, both, imf)):   # it loaded last night, or missed only twice
        nights(monkeypatch, *quiet)
        assert not any(item["source"] for item in site.look()["waiting"])


def test_the_page_knows_what_the_next_night_wont_read(site, db, clock):  # noqa: F811
    assert site.look()["switched_off"] == []
    add_switch(db, "stalled_projects", False, by="x", at=clock.now)
    assert site.look()["switched_off"] == ["stalled_projects"]


def test_no_sentence_here_promises_or_hides_anything():
    for code, text in reports.REASONS.items():
        assert text.endswith((".", "number.")) and "{" not in text and "http" not in text.replace("https://cob.go.ke/download/", "")
        assert not {"job", "domain", "payload", "ingestion", "dispatch", "revision"} & set(text.lower().split()), code
        assert admin_runs.REASONS[code] == text
