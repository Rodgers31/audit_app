"""What comes in through "Report a mistake", who hears of it, and when it is deleted."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from threading import Barrier, Event
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, func, select, update
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, sessionmaker

import database
from scripts.corrections_operations import main as by_hand
from services import admin_alerts, mistake_keeper
from services import corrections as store
from services.admin_waiting import _mistakes
from tests.reported_mistakes_database import WORDS, mistakes, newest_database  # noqa: F401

ROOT = "/api/v1/corrections"
MAIL = "amina@example.com"
REPLY = {"kind": "reply", "organisation": "Made-up County Treasury", "page": "/counties/compare"}


def rows(site, table=store.corrections):
    with Session(site.engine) as db:
        return db.execute(select(table)).mappings().all()


def test_a_reader_who_leaves_no_email_is_heard_too(mistakes):  # noqa: F811
    answer = mistakes.report()
    assert answer.status_code == 201 and set(answer.json()) == {"receiptId", "outcome"}
    assert WORDS not in answer.text and answer.headers["cache-control"] == "private, no-store"
    row, = rows(mistakes)
    assert (row["page"], row["message"], row["email"], row["done_at"]) == ("/debt", WORDS, None, None)
    assert mistakes.box == [] and mistakes.public() == []


def test_the_form_learns_how_long_details_are_kept(mistakes):  # noqa: F811
    assert mistakes.client.get(f"{ROOT}/availability").json() == {"available": True, "kept_days": store.DAYS_WE_KEEP_DETAILS}


@pytest.mark.parametrize("said, status", [
    ({"page": "/admin/readers"}, 422), ({"page": "/gone"}, 422), ({"page": "/debt?token=x"}, 422),
    ({"message": ""}, 422), ({"message": "  "}, 422), ({"message": "x" * 5001}, 422), ({"message": "x" * 40_000}, 413),
    ({"email": "not an address"}, 422), ({"email": ""}, 422), ({"evidence": "javascript:alert(1)"}, 422),
    ({"evidence": "https://name:word@example.invalid/"}, 422), ({"kind": "reply"}, 422), ({"organisation": "An office"}, 422),
    ({"name": "Somebody"}, 422), ({"website": "https://robot.example"}, 422), ({"kind": "other"}, 422),
])
def test_what_the_form_does_not_take(mistakes, said, status):  # noqa: F811
    answer = mistakes.report(**said)
    assert answer.status_code == status and rows(mistakes) == [] and rows(mistakes, store.rate_buckets) == []
    assert set(answer.json()) == {"detail"} and WORDS not in answer.text


def test_an_office_can_reply_and_says_which_it_is(mistakes):  # noqa: F811
    mistakes.reported(**REPLY)
    assert rows(mistakes)[0]["organisation"] == "Made-up County Treasury"


def test_the_same_report_twice_is_kept_once(mistakes):  # noqa: F811
    key, both = uuid4().hex * 2, Barrier(2)

    def send():
        both.wait(5)
        return mistakes.report(key)

    with ThreadPoolExecutor(2) as pool:
        first, second = [job.result() for job in [pool.submit(send), pool.submit(send)]]
    assert {first.status_code, second.status_code} == {201, 409} and first.json()["receiptId"] == second.json()["receiptId"]
    assert len(rows(mistakes)) == 1
    other = mistakes.report(key, message="Other words")
    assert other.status_code == 409 and "receiptId" not in other.json() and len(rows(mistakes)) == 1


def test_six_an_hour_from_one_place_also_without_an_email(mistakes):  # noqa: F811
    assert [mistakes.report(message=f"Mistake {n}").status_code for n in range(7)] == [201] * 6 + [429]
    assert len(rows(mistakes)) == 6
    assert 0 < int(mistakes.report(message="One more").headers["retry-after"]) <= 3600


def test_three_an_hour_for_one_address_however_it_is_written(mistakes):  # noqa: F811
    addresses = [MAIL, MAIL, MAIL.replace("amina", "AMINA"), MAIL]
    assert [mistakes.report(email=to, message=f"{n}").status_code for n, to in enumerate(addresses)] == [201, 201, 201, 429]
    assert all(MAIL not in str(dict(bucket)) for bucket in rows(mistakes, store.rate_buckets))


def test_only_what_is_kept_counts(mistakes):  # noqa: F811
    """A repeat, and one that another limit turned away, leave the other readers their turns."""
    key = uuid4().hex * 2
    assert [mistakes.report(key, email=MAIL).status_code for _ in range(3)] == [201, 409, 409]
    assert [mistakes.report(email=MAIL, message=f"{n}").status_code for n in range(4)] == [201, 201, 429, 429]
    assert [mistakes.report(message=f"No address {n}").status_code for n in range(4)] == [201, 201, 201, 429]


def test_one_that_could_not_be_saved_can_be_sent_again(mistakes):  # noqa: F811
    key = uuid4().hex * 2

    def lost(db):
        raise OperationalError("commit", {}, Exception(WORDS))

    event.listen(Session, "before_commit", lost)
    try:
        failed = mistakes.report(key)
    finally:
        event.remove(Session, "before_commit", lost)
    assert failed.status_code == 503 and WORDS not in failed.text
    assert rows(mistakes) == [] and rows(mistakes, store.rate_buckets) == []
    assert mistakes.report(key).status_code == 201


def test_sixty_an_hour_from_everybody(mistakes):  # noqa: F811
    with Session(mistakes.engine) as db, db.begin():
        for n in range(60):
            store.admit_new_submission(db, datetime.now(timezone.utc), "key", f"place {n}", None)
        with pytest.raises(store.CorrectionRateLimited):
            store.admit_new_submission(db, datetime.now(timezone.utc), "key", "place 61", None)


def test_switched_off_there_is_no_form_and_nothing_is_counted(mistakes, monkeypatch):  # noqa: F811
    mistakes.reported()
    monkeypatch.delenv("AUDITGAVA_CORRECTIONS_ENABLED")
    assert mistakes.report().status_code == 404
    assert [mistakes.client.get(f"{ROOT}/{part}").status_code for part in ("availability", "log")] == [404, 404]
    with Session(mistakes.engine) as db:
        assert _mistakes(db) == {"on": False, "count": None}


def test_without_the_tables_it_is_unavailable_and_says_nothing_else(mistakes, caplog):  # noqa: F811
    def nowhere():
        with Session(create_engine("sqlite://")) as db:
            yield db

    mistakes.app.dependency_overrides[database.get_db] = nowhere
    for answer in (mistakes.client.get(f"{ROOT}/availability"), mistakes.report()):
        assert answer.status_code == 503 and answer.json() == {"detail": "Corrections is temporarily unavailable."}
    assert WORDS not in caplog.text


# ── The email to the admins ──────────────────────────────────────────────────

@pytest.fixture
def look(mistakes, monkeypatch):  # noqa: F811
    """One round of the alerts, now. Only the email about mistakes: the rest has its own tests."""
    monkeypatch.setenv("ADMIN_ALERTS_ENABLED", "true")
    monkeypatch.setattr(admin_alerts, "_smtp_configured", lambda: True)
    make = sessionmaker(mistakes.engine, autoflush=False)
    alerts = admin_alerts.Alerts(make, people=lambda: ["one@example.invalid"], send=mistakes.box, website=dict, nights=dict)

    def once(now=None, **choices):
        with make() as db:
            ticked = {**admin_alerts.read_choices(db), **choices}
        alerts._mistakes(ticked, [], {}, ZoneInfo("UTC"), now or datetime.now(timezone.utc))
        return [(subject, body) for _, subject, body in mistakes.box]
    return once


def test_the_email_names_the_page_and_nothing_of_the_reader(mistakes, look):  # noqa: F811
    mistakes.reported(email=MAIL, evidence="https://example.invalid/their-link")
    mistakes.reported(**REPLY, email=MAIL)
    (subject, body), = look()
    assert subject == "Readers reported 2 mistakes" and body.startswith("They are about National debt and Counties side by side.\n")
    assert not any(private in subject + body for private in (WORDS, MAIL, "their-link", "Made-up County Treasury"))
    assert mistakes.box[0][0] == "one@example.invalid"


def test_each_report_is_told_once_and_only_while_it_is_news(mistakes, look):  # noqa: F811
    mistakes.reported()
    assert [subject for subject, _ in look()] == ["A reader reported a mistake"]
    assert len(look()) == 1
    mistakes.reported(message="Another one", page="/budget")
    assert look()[1][1].startswith("It is about Budget.\n")
    mistakes.reported(message="Found much later")
    assert len(look(datetime.now(timezone.utc) + timedelta(days=3))) == 2
    assert all(WORDS not in str(entry) for entry in mistakes.history())


def test_unticked_switched_off_or_without_tables_nobody_is_written_to(mistakes, look, monkeypatch):  # noqa: F811
    mistakes.reported()
    assert look(mistake_reported=False) == []
    monkeypatch.setattr(admin_alerts, "tables_ready", lambda db: False)
    assert look() == []
    monkeypatch.undo()
    assert look() == []                      # the setting is gone with it


# ── Deleted on time ──────────────────────────────────────────────────────────

def made_older(site, days):
    with site.engine.begin() as db:
        db.execute(update(store.corrections).values(received_at=datetime.now(timezone.utc) - timedelta(days=days)))


def finished(site, **work):
    identity = site.reported(email=MAIL, message=f"Words {work}")
    answer = site.ask("POST", f"/{identity}/finish", json={"revision": 1, "work": work})
    assert answer.status_code == 200, answer.text
    return identity


def test_after_ninety_days_only_our_own_line_is_left(mistakes):  # noqa: F811
    mistakes.reported(email=MAIL)
    published = finished(mistakes, verdict="they_right", public_summary="We had the wrong year.", answer="Thank you.")
    finished(mistakes, verdict="we_right", answer="The report says the same.")
    with Session(mistakes.engine) as db:
        made_older(mistakes, 89.9)
        assert mistake_keeper.delete_old_details(db) == 0 and len(rows(mistakes)) == 3
        made_older(mistakes, 90.1)
        assert mistake_keeper.delete_old_details(db) == 3
        assert mistake_keeper.delete_old_details(db) == 0
    row, = rows(mistakes)
    assert row["id"] == published and row["public_summary"] == "We had the wrong year."
    assert all(row[name] is None for name in ("email", "organisation", "message", "evidence", "answer", "request_key", "request_digest"))
    assert rows(mistakes, store.answers) == []
    assert [line["summary"] for line in mistakes.public()] == ["We had the wrong year."]
    assert mistakes.history()[-1] == ("mistakes.details_deleted", None, {"reports": 3})
    shown = mistakes.ask("GET", f"/{published}").json()
    assert shown["message"] is None and shown["left_email"] is False and shown["done"]["published"] is True


def test_old_counts_go_too(mistakes):  # noqa: F811
    mistakes.reported()
    with Session(mistakes.engine) as db:
        mistake_keeper.delete_old_details(db, datetime.now(timezone.utc) + timedelta(days=2))
        assert db.scalar(select(func.count()).select_from(store.rate_buckets)) == 0


def test_the_server_deletes_by_itself_also_when_the_form_is_off(mistakes, monkeypatch):  # noqa: F811
    """Through the admin's one router, which is how ``main.py`` takes it up."""
    mistakes.reported()
    made_older(mistakes, 91)
    monkeypatch.delenv("AUDITGAVA_CORRECTIONS_ENABLED")
    monkeypatch.setattr(database, "SessionLocal", sessionmaker(mistakes.engine))
    monkeypatch.setattr(mistake_keeper, "FIRST", timedelta(0))
    done, real = Event(), mistake_keeper.delete_old_details
    monkeypatch.setattr(mistake_keeper, "delete_old_details", lambda db: (real(db), done.set()))
    with TestClient(mistakes.app):
        assert done.wait(10)
    assert rows(mistakes) == []


def test_it_goes_on_after_a_round_that_failed(monkeypatch, caplog):
    rounds, stopped = [], Event()

    def fails(db):
        rounds.append(1)
        if len(rounds) == 2:
            stopped.set()
        raise RuntimeError(f"secret {WORDS}")

    monkeypatch.setattr(mistake_keeper, "delete_old_details", fails)
    monkeypatch.setattr(mistake_keeper, "FIRST", timedelta(0))
    monkeypatch.setattr(mistake_keeper, "EVERY", timedelta(0))
    mistake_keeper._run(lambda: Session(), stopped)
    assert len(rounds) == 2 and WORDS not in caplog.text


def test_by_hand(mistakes, capsys):  # noqa: F811
    mistakes.reported()
    made_older(mistakes, 91)
    assert by_hand(["--apply"], session_factory=sessionmaker(mistakes.engine)) == 0
    assert by_hand(["--apply"], session_factory=sessionmaker(create_engine("sqlite://"))) == 0
    said = capsys.readouterr().out.splitlines()
    assert said == ["Details deleted from 1 report.", "The tables aren't there yet, so there is nothing to delete."]
