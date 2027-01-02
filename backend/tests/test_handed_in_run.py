"""A handed-in report, read by the real command on a real PostgreSQL, with the night's own readers.

The PDFs are made up and really opened. The store is a dictionary, and the
publisher's site can't be asked for anything.
"""
import hashlib

import pytest

from models import BudgetLine, Entity, IngestionJob
from seeding import admin_run, handed_in, http_client, saved_reports
from seeding.run_records import change_run, read_switches
from services import admin_runs, handed_in_reports, handed_in_store
from tests.made_up_reports import COUNTY, NATIONAL, MadeUpStore, county_report, national_report
from tests.test_admin_run import figures, go, opendata_url, pg, row  # noqa: F401 - one PostgreSQL for all of these


@pytest.fixture
def store(monkeypatch):
    made = MadeUpStore()
    monkeypatch.setattr(handed_in_store, "store", lambda: made)
    monkeypatch.setattr(handed_in, "fetch", made.get)

    def asked(*_, **__):
        raise AssertionError("their site was asked")
    for name in ("get", "head", "download_to_file"):
        monkeypatch.setattr(http_client.SeedingHttpClient, name, asked)
    return made


def hand_in(pg, store, body, address):  # noqa: F811
    sha256 = hashlib.sha256(body).hexdigest()
    with pg.session() as db:
        answer = handed_in_reports.ask(db, sha256=sha256, size=len(body), address=address, by="owner")
        if answer["upload"]:
            assert store.put(answer["upload"]["url"], body) == 200
        file, _ = handed_in_reports.arrived(db, answer["file"]["id"], by="owner")
        assert file["state"] == "here", file
    return file


def run(pg, monkeypatch, source, file, kind="try", of=None):  # noqa: F811
    with pg.session() as db:
        assert admin_runs.file_is_ready(db, source, file["sha256"])
    return go(pg, monkeypatch, source, kind, of, file_sha256=file["sha256"])[1]


def projects(pg):  # noqa: F811
    with pg.session() as db:
        return {county.slug: (county.meta or {}).get("stalled_projects") for county in db.query(Entity).filter(Entity.id > 1)}


def put_back(pg, monkeypatch, source, load):  # noqa: F811
    return go(pg, monkeypatch, source, "put_back", load["id"])[1]


def test_a_right_county_report_is_tried_loaded_and_put_back(pg, store, monkeypatch, tmp_path):  # noqa: F811
    file = hand_in(pg, store, county_report(), COUNTY)
    nothing = projects(pg)

    tried = run(pg, monkeypatch, "stalled_projects", file)
    assert (tried["state"], tried["reason"]) == ("finished", None)
    result = tried["result"]
    assert (result["read"], result["would_change"], result["refused"]) == (2, 2, 0)
    assert result["files"] == [{"url": COUNTY, "sha256": file["sha256"], "bytes": file["bytes"], "handed_in": True}]
    assert result["handed_in"] == {"kind": "county", "year": "2025/26", "part": "9M", "tables": {"checked": 2, "match": 2}}
    assert projects(pg) == nothing, "a try changed the site"

    loaded = run(pg, monkeypatch, "stalled_projects", file, "load", tried["id"])
    assert (loaded["state"], loaded["changes_sha256"]) == ("finished", tried["changes_sha256"])
    shown = projects(pg)["kisumu-county"]
    assert shown["rows"][0]["project_name"] == "Kisumu market" and shown["rows"][0]["source_url"] == COUNTY
    assert (shown["source"]["publisher"], shown["source"]["url"], shown["source"]["sha256"]) == (
        "Office of the Controller of Budget", COUNTY, file["sha256"])
    with pg.session() as db:
        with pytest.raises(handed_in_reports.Refused, match="keeps_figures"):
            handed_in_reports.throw_away(db, file["id"], by="owner")
        # No night may take it for one of its own downloads.
        assert saved_reports.recorded(db) == [] and not list(tmp_path.glob("cache/**/*.pdf"))

    back = put_back(pg, monkeypatch, "stalled_projects", loaded)
    assert (back["state"], back["result"]["would_change"]) == ("finished", 2) and projects(pg) == nothing
    with pg.session() as db:
        assert read_switches(db)[-1]["source"] == "stalled_projects" and not read_switches(db)[-1]["read_nightly"]


def test_a_right_national_report_for_part_of_a_year_is_loaded_and_put_back(pg, store, monkeypatch):  # noqa: F811
    file = hand_in(pg, store, national_report(), NATIONAL)
    nothing = figures(pg, "national_budget")
    tried = run(pg, monkeypatch, "national_budget", file)
    assert (tried["state"], tried["reason"]) == ("finished", None)
    assert (tried["result"]["read"], tried["result"]["would_change"], tried["result"]["refused"]) == (20, 20, 0)
    assert tried["result"]["handed_in"] == {"kind": "national", "year": "2025/26", "part": "9M", "tables": {"checked": 2, "match": 2}}

    loaded = run(pg, monkeypatch, "national_budget", file, "load", tried["id"])
    assert loaded["state"] == "finished" and len(figures(pg, "national_budget")) == len(nothing) + 20
    with pg.session() as db:
        line = db.query(BudgetLine).filter(BudgetLine.category == "Health").first()
        assert line.source_document.url == NATIONAL and "Controller of Budget" in line.source_document.publisher
        # Nothing says our own computer downloaded it.
        evidence = str(line.provenance)
        assert '"transport": True' not in evidence.replace("'", '"') and "web_response" not in evidence
        assert not any((job.meta or {}).get(saved_reports.KEY) for job in db.query(IngestionJob))
    assert put_back(pg, monkeypatch, "national_budget", loaded)["state"] == "finished"
    assert figures(pg, "national_budget") == nothing


@pytest.mark.parametrize("source, address, body, why", [
    ("stalled_projects", COUNTY, lambda: county_report(year="2024/25"), "wrong_report"),
    ("stalled_projects", COUNTY, lambda: county_report(part="FIRST HALF OF "), "wrong_report"),
    ("stalled_projects", COUNTY, lambda: county_report(publisher="Ministry of Made Up"), "wrong_report"),
    ("stalled_projects", COUNTY, lambda: national_report(), "wrong_report"),
    ("national_budget", NATIONAL, lambda: county_report(), "wrong_report"),
    ("national_budget", NATIONAL, lambda: national_report(first="91.46"), "tables_differ"),       # one figure changed
    ("stalled_projects", COUNTY, lambda: county_report(chapters=()), "file_not_understood"),     # no tables in it
    ("stalled_projects", COUNTY, lambda: b"%PDF-1.4 and then nothing a reader knows\n%%EOF", "file_broken"),
])
def test_a_wrong_changed_or_broken_report_is_refused_with_the_reason(pg, store, monkeypatch, source, address, body, why):  # noqa: F811
    file = hand_in(pg, store, body(), address)
    before, shown = figures(pg, "national_budget"), projects(pg)
    tried = run(pg, monkeypatch, source, file)
    assert (tried["state"], tried["reason"], tried["changes_sha256"]) == ("failed", {"code": why}, None)
    assert why in admin_runs.REASONS and (figures(pg, "national_budget"), projects(pg)) == (before, shown)
    with pg.session() as db:
        assert handed_in_reports.throw_away(db, file["id"], by="owner")[0]["state"] == "gone" and not store.files


def test_a_changed_project_is_shown_when_the_county_no_longer_makes_its_total(pg, store, monkeypatch):  # noqa: F811
    """The publisher's own county tables don't always match, so this is said and not refused."""
    tried = run(pg, monkeypatch, "stalled_projects", hand_in(pg, store, county_report(value="6,000,000"), COUNTY))
    assert tried["state"] == "finished" and tried["result"]["handed_in"]["tables"] == {"checked": 2, "match": 0}


def test_an_older_report_never_takes_the_place_of_a_newer_one(pg, store, monkeypatch):  # noqa: F811
    newest = hand_in(pg, store, county_report(), COUNTY)
    tried = run(pg, monkeypatch, "stalled_projects", newest)
    assert run(pg, monkeypatch, "stalled_projects", newest, "load", tried["id"])["state"] == "finished"
    shown = projects(pg)
    older = hand_in(pg, store, county_report(part="FIRST HALF OF ", day="31 December 2025"),
                    COUNTY.replace("first-nine-months", "first-half").replace("16378", "16330"))
    assert run(pg, monkeypatch, "stalled_projects", older)["reason"] == {"code": "older_report"} and projects(pg) == shown


def test_a_file_that_changed_in_the_store_is_never_read(pg, store, monkeypatch):  # noqa: F811
    file = hand_in(pg, store, county_report(), COUNTY)
    tried = run(pg, monkeypatch, "stalled_projects", file)
    for key in store.files:
        store.files[key] = county_report(value="9,000,000")
    nothing = projects(pg)
    loaded = run(pg, monkeypatch, "stalled_projects", file, "load", tried["id"])
    assert (loaded["state"], loaded["reason"]) == ("failed", {"code": "file_not_ready"}) and projects(pg) == nothing


def test_a_load_that_breaks_halfway_leaves_every_old_figure(pg, store, monkeypatch):  # noqa: F811
    from seeding.domains.national_budget import writer

    file = hand_in(pg, store, national_report(), NATIONAL)
    tried = run(pg, monkeypatch, "national_budget", file)
    before, real = figures(pg, "national_budget"), writer.persist_national_budget_records

    def breaks(session, records, *more):
        real(session, records[:9], *more)
        session.flush()
        raise RuntimeError("the connection went away")
    monkeypatch.setattr(writer, "persist_national_budget_records", breaks)
    loaded = run(pg, monkeypatch, "national_budget", file, "load", tried["id"])
    assert loaded["state"] == "failed" and figures(pg, "national_budget") == before


def test_a_reader_that_never_opens_the_file_is_refused(pg, store, monkeypatch):  # noqa: F811
    """It could fall back to figures of our own. Those aren't what the owner handed in."""
    from seeding.domains.national_budget import fetcher

    monkeypatch.setattr(fetcher, "_download_and_parse_ng_pdf", lambda *_: [])
    tried = run(pg, monkeypatch, "national_budget", hand_in(pg, store, national_report(), NATIONAL))
    assert tried["state"] == "failed" and tried["reason"] == {"code": "file_not_read"}


def test_a_file_thrown_away_before_github_gets_to_it_is_not_read(pg, store, monkeypatch):  # noqa: F811
    file = hand_in(pg, store, county_report(), COUNTY)
    with pg.session() as db:
        handed_in_reports.throw_away(db, file["id"], by="owner")
        assert not admin_runs.file_is_ready(db, "stalled_projects", file["sha256"])
    assert go(pg, monkeypatch, "stalled_projects", file_sha256=file["sha256"])[1]["reason"] == {"code": "file_not_ready"}


@pytest.mark.parametrize("link", ["http://" + "a" * 32 + ".r2.cloudflarestorage.com/x", "https://example.invalid/x",
                                  "https://" + "a" * 32 + ".r2.cloudflarestorage.com.example.invalid/x", "file:///etc/passwd"])
def test_only_the_private_store_is_ever_fetched_from(link, monkeypatch):
    monkeypatch.setattr(handed_in.urllib.request, "build_opener", lambda *_: pytest.fail("it was asked"))
    with pytest.raises(handed_in.CantTake):
        handed_in.fetch(link)


def test_a_link_that_fails_is_never_written_down(monkeypatch, caplog, capsys):
    secret = "https://" + "a" * 32 + ".r2.cloudflarestorage.com/x?X-Amz-Signature=secret"

    class Opener:
        def open(self, link, timeout):
            raise OSError(link)
    monkeypatch.setattr(handed_in.urllib.request, "build_opener", lambda *_: Opener())
    with caplog.at_level("DEBUG"), pytest.raises(handed_in.CantTake):
        handed_in.fetch(secret)
    assert "secret" not in caplog.text + "".join(capsys.readouterr())
