"""One press changes every public budget answer together, and one brings every old one back, byte for byte."""
import pytest

from services import budget_records as records
from tests.new_reports_site import ALL_FILES, every_answer, site, those_that_differ
from tests.test_new_reports import report
from tests.test_new_reports_at_night import whole  # noqa: F401

NEWER = ("county_2025_26", "national_2025_26", "county_2026_27_first_3_months", "national_2026_27_first_3_months")


@pytest.fixture
def server(whole, monkeypatch):  # noqa: F811
    return site(whole, monkeypatch, files=("county_2024_25", "national_2024_25"))


def put_up(server, mine):
    answer = server.press("put-up", mine)
    assert answer.status_code == 200, answer.text
    return answer.json()


def ready_to_go_up(server, key):
    """In the table as the night leaves it, and with the owner's word where a national report needs one."""
    record = report(key, page_count=900, printed_month="2026-08", **({"promises_kept": []} if key.startswith("national") else {}))
    mine = server.add(record, body=record)
    for one in server.look(mine)["to_confirm"]:
        assert server.ask("PUT", f"/{mine}/confirm", json={"what": one["what"], "answer": "right"}).status_code == 200
    return mine


def test_a_report_from_the_table_answers_exactly_like_the_same_report_from_a_file(server, whole, monkeypatch):  # noqa: F811
    old = every_answer(server)
    waiting = [ready_to_go_up(server, key) for key in NEWER]
    assert those_that_differ(old, every_answer(server)) == [], "nothing changes while they wait"
    for mine in waiting:
        put_up(server, mine)
    from_the_table = every_answer(server)
    for mine in reversed(waiting):
        assert server.press("put-back", mine).status_code == 200
    assert those_that_differ(old, every_answer(server)) == []
    from_files = every_answer(site(whole, monkeypatch, files=ALL_FILES))
    assert those_that_differ(from_files, from_the_table) == []
    assert sum(status == 200 for status, _ in from_files.values()) == 148


# ── Into the files of the next release ───────────────────────────────────────

def test_a_release_with_their_files_answers_what_readers_see_now(server, whole, monkeypatch, tmp_path):  # noqa: F811
    from sqlalchemy.orm import Session

    from scripts.reports_up_into_files import write

    county, nation = (ready_to_go_up(server, key) for key in NEWER[:2])
    note = {"county": "mombasa", "what": "spent", "words": "Made up by the owner.", "page": 3}
    assert server.ask("PUT", f"/{county}/notes", json=note).status_code == 200
    assert server.ask("PUT", f"/{nation}/confirm", json={"what": "unpaid_bills", "answer": "left_out"}).status_code == 200
    put_up(server, county), put_up(server, nation)
    ready_to_go_up(server, NEWER[2])  # waits, so no file
    now = every_answer(server)
    for key in ("county_2024_25", "national_2024_25"):
        (tmp_path / f"{key}.json").write_bytes((records.FOLDER / f"{key}.json").read_bytes())
    with Session(whole) as db:
        assert write(db, tmp_path, really=False) == ["county_2025_26.json: new", "national_2025_26.json: new"]
        assert len(list(tmp_path.iterdir())) == 2, "it only said what it would do"
        write(db, tmp_path, really=True)
        assert write(db, tmp_path, really=True) == ["county_2025_26.json: the same already", "national_2025_26.json: the same already"]
    assert sorted(path.stem for path in tmp_path.iterdir()) == ["county_2024_25", "county_2025_26", "national_2024_25", "national_2025_26"]
    import json
    files = [json.loads(path.read_text()) for path in sorted(tmp_path.iterdir())]
    assert not any("page_count" in file or "promises_kept" in file for file in files)
    fresh = site(whole, monkeypatch)
    monkeypatch.setattr(records, "released", lambda level: [file for file in files if file["level"] == level])
    fresh.started()
    assert those_that_differ(now, every_answer(fresh)) == [], "with the files alone, and nothing in the table"


def test_a_report_nobody_touched_is_written_as_the_very_file(server, whole, tmp_path):  # noqa: F811
    from sqlalchemy.orm import Session

    from scripts.reports_up_into_files import write

    put_up(server, ready_to_go_up(server, "county_2025_26"))
    with Session(whole) as db:
        write(db, tmp_path, really=True)
    assert (tmp_path / "county_2025_26.json").read_bytes() == (records.FOLDER / "county_2025_26.json").read_bytes()


def test_a_report_put_back_stays_away_when_a_later_release_carries_its_file(server):
    mine = ready_to_go_up(server, "county_2025_26")
    old = every_answer(server)
    put_up(server, mine)
    assert server.press("put-back", mine).status_code == 200
    server.release.append("county_2025_26")
    server.started()
    assert those_that_differ(old, every_answer(server)) == []
