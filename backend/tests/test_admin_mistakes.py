"""The owner works through what readers reported. Nothing goes out that they didn't write and confirm."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

import database
from routers import admin_mistakes
from services import email_service
from tests.reported_mistakes_database import OWNER, READER, WORDS, mistakes, newest_database  # noqa: F401

MAIL = "amina@example.com"
SUMMARY, ANSWER = "We had the wrong year on this page.", "Thank you. You are right, and we put it right today."
RIGHT = {"verdict": "they_right", "public_summary": SUMMARY}


def finish(site, identity, revision=1, **work):
    return site.ask("POST", f"/{identity}/finish", json={"revision": revision, "work": work})


@pytest.mark.parametrize("who, status", [(None, 401), ("x", 401), (READER, 403), (OWNER, 200)])
def test_who_gets_in(mistakes, who, status):  # noqa: F811
    identity = mistakes.reported(email=MAIL)
    asked = [("GET", "", {}), ("GET", f"/{identity}", {}), ("POST", f"/{identity}/email", {}),
             ("PUT", f"/{identity}", {"json": {"revision": 1, "work": {"verdict": "we_right"}}}),
             ("POST", f"/{identity}/finish", {"json": {"revision": 2, "work": {"verdict": "we_right"}}})]
    for method, path, more in asked:
        answer = mistakes.ask(method, path, who, **more)
        assert answer.status_code == status, answer.text
        assert answer.headers["cache-control"] == "private, no-store"
        if status != 200:
            assert set(answer.json()) == {"detail"} and WORDS not in answer.text
    assert len(mistakes.history()) == (3 if status == 200 else 0)


def test_the_list_is_newest_first_and_says_who_wrote(mistakes):  # noqa: F811
    first = mistakes.reported()
    second = mistakes.reported(kind="reply", organisation="Made-up Treasury", email=MAIL, page="/budget")
    answer = mistakes.ask("GET")
    body = answer.json()
    assert [(row["id"], row["title"], row["sender"], row["state"]) for row in body["mistakes"]] == [
        (second, "Budget", "office", "new"), (first, "National debt", "reader", "new")]
    assert body["total"] == 2 and body["setup"] == {"tables": True, "email": True, "server": True, "kept_days": 90}
    assert MAIL not in answer.text
    assert finish(mistakes, first, verdict="no_figure").status_code == 200
    assert [row["id"] for row in mistakes.ask("GET").json()["mistakes"]] == [second]
    done = mistakes.ask("GET", "?done=true").json()
    assert done["total"] == 1 and done["mistakes"][0]["state"] == "no_figure"


def test_before_it_is_switched_on_the_page_says_what_is_missing(mistakes, monkeypatch):  # noqa: F811
    def nowhere():
        with Session(create_engine("sqlite://")) as db:
            yield db

    monkeypatch.delenv("AUDITGAVA_CORRECTIONS_ENABLED")
    mistakes.app.dependency_overrides[database.get_db] = nowhere
    mistakes.app.dependency_overrides[admin_mistakes.email_ready] = lambda: False
    assert mistakes.ask("GET").json() == {
        "setup": {"tables": False, "email": False, "server": False, "kept_days": 90}, "total": None, "mistakes": []}
    answer = mistakes.ask("GET", f"/{uuid4()}")
    assert answer.status_code == 404 and answer.json() == {"detail": "no_tables"}


def test_one_mistake_shows_our_own_figure_and_hides_the_address(mistakes):  # noqa: F811
    identity = mistakes.reported(email=MAIL, evidence="https://example.invalid/receipt")
    answer = mistakes.ask("GET", f"/{identity}")
    body = answer.json()
    assert MAIL not in answer.text and body["left_email"] is True and body["done"] is None
    assert (body["title"], body["page"], body["message"], body["link"]) == ("National debt", "/debt", WORDS, "https://example.invalid/receipt")
    assert body["on_the_site"] and all(one["says"] and one["report_url"] for one in body["on_the_site"])
    assert body["email"]["before"] == "You told AuditGava about a mistake on this page: National debt."


def test_a_page_that_cannot_be_read_does_not_hide_the_report(mistakes, monkeypatch, caplog):  # noqa: F811
    identity = mistakes.reported()
    monkeypatch.setattr(admin_mistakes.pages, "on_the_site", lambda *_: 1 / 0)
    monkeypatch.setattr(admin_mistakes.pages, "page_title", lambda *_: 1 / 0)
    body = mistakes.ask("GET", f"/{identity}").json()
    assert body["on_the_site"] is None and body["title"] == "/debt" and body["message"] == WORDS
    assert "ZeroDivisionError" in caplog.text


def test_opening_the_address_is_written_down_first(mistakes, monkeypatch):  # noqa: F811
    with_mail, without = mistakes.reported(email=MAIL), mistakes.reported(message="No address")
    assert mistakes.ask("POST", f"/{with_mail}/email").json() == {"email": MAIL}
    assert mistakes.history() == [("mistakes.email_opened", with_mail, {})]
    assert mistakes.ask("POST", f"/{without}/email").json() == {"detail": "no_email"}
    monkeypatch.setattr(admin_mistakes, "record_admin_action", lambda *args, **more: False)
    refused = mistakes.ask("POST", f"/{with_mail}/email")
    assert refused.status_code == 503 and MAIL not in refused.text
    assert MAIL not in str(mistakes.history())


def test_saving_keeps_it_for_later_and_shows_it_to_nobody(mistakes):  # noqa: F811
    identity = mistakes.reported(email=MAIL)
    figure = mistakes.ask("GET", f"/{identity}").json()["on_the_site"][0]["name"]
    work = {**RIGHT, "figure": figure, "report_says": "KSh 1.2 billion", "named_body": None, "answer": ANSWER}
    saved = mistakes.ask("PUT", f"/{identity}", json={"revision": 1, "work": work}).json()
    assert saved["work"] == work and saved["revision"] == 2 and saved["saved_at"] and saved["done"] is None
    assert mistakes.public() == [] and mistakes.box == []
    assert mistakes.ask("GET").json()["mistakes"][0]["started"] is True
    entry = mistakes.history()[-1]
    assert entry[0] == "mistakes.saved" and not any(words in str(entry) for words in (SUMMARY, ANSWER, WORDS, MAIL))


def test_two_admins_at_once_lose_nothing(mistakes):  # noqa: F811
    identity = mistakes.reported()
    assert mistakes.ask("PUT", f"/{identity}", json={"revision": 1, "work": {"verdict": "we_right"}}).status_code == 200
    for late in (mistakes.ask("PUT", f"/{identity}", json={"revision": 1, "work": {}}), finish(mistakes, identity, **RIGHT)):
        assert late.status_code == 409 and late.json() == {"detail": "changed"}
    assert mistakes.ask("GET", f"/{identity}").json()["work"]["verdict"] == "we_right" and mistakes.public() == []


def test_from_the_form_to_the_answer_and_the_public_line(mistakes):  # noqa: F811
    identity = mistakes.reported(email=MAIL)
    figure = mistakes.ask("GET", f"/{identity}").json()["on_the_site"][0]
    body = finish(mistakes, identity, **RIGHT, answer=ANSWER, figure=figure["name"]).json()
    assert (body["state"], body["done"]["published"], body["done"]["answer"], body["done"]["site_says"]) == (
        "they_right", True, "sent", figure["says"])
    (to, subject, text), = mistakes.box
    assert (to, subject) == (MAIL, "About the mistake you reported to AuditGava")
    assert text == (f"You told AuditGava about a mistake on this page: National debt.\n\n{ANSWER}\n\n"
                    "AuditGava\nhttps://www.auditgava.com/corrections\n")
    line, = mistakes.public()
    assert (line["path"], line["summary"], line["kind"]) == ("/debt", SUMMARY, "error")
    assert not any(private in str(line) for private in (WORDS, MAIL, ANSWER))
    assert mistakes.history() == [("mistakes.done", identity, {"verdict": "they_right", "published": True, "answered": True})]
    # Done is done: a second click changes and sends nothing.
    assert finish(mistakes, identity, 2, **RIGHT, answer=ANSWER).json() == {"detail": "changed"} and len(mistakes.box) == 1


def test_two_admins_press_at_the_same_moment_and_one_email_goes(mistakes):  # noqa: F811
    identity, both = mistakes.reported(email=MAIL), Barrier(2)

    def press():
        both.wait(5)
        return finish(mistakes, identity, **RIGHT, answer=ANSWER).status_code

    with ThreadPoolExecutor(2) as pool:
        assert sorted(job.result() for job in [pool.submit(press), pool.submit(press)]) == [200, 409]
    assert len(mistakes.box) == 1 and len(mistakes.public()) == 1


def test_the_real_sender_says_no_without_writing_the_address_down(monkeypatch, caplog):
    def refuse(message):
        raise RuntimeError(f"Refused {message['To']}")

    monkeypatch.setattr(email_service, "_smtp_configured", lambda: True)
    monkeypatch.setattr(email_service, "_send_message", refuse)
    assert admin_mistakes.mail_sender()(MAIL, "A subject", ANSWER) is False
    assert MAIL not in caplog.text and ANSWER not in caplog.text


def test_a_reader_without_an_email_gets_no_answer_and_still_a_public_line(mistakes):  # noqa: F811
    identity = mistakes.reported()
    refused = finish(mistakes, identity, **RIGHT, answer=ANSWER)
    assert refused.status_code == 422 and refused.json() == {"detail": "no_email"}
    body = finish(mistakes, identity, **RIGHT).json()
    assert body["done"]["answer"] == "none" and body["done"]["published"] is True and mistakes.box == [] and len(mistakes.public()) == 1


def test_we_were_right_is_answered_and_not_published(mistakes):  # noqa: F811
    identity = mistakes.reported(email=MAIL)
    assert finish(mistakes, identity, verdict="we_right", public_summary=SUMMARY).json() == {"detail": "not_for_readers"}
    body = finish(mistakes, identity, verdict="we_right", answer="The report says the same.").json()
    assert body["done"]["answer"] == "sent" and mistakes.public() == [] and len(mistakes.box) == 1


@pytest.mark.parametrize("arrives", [False, None, RuntimeError(f"refused {MAIL}")])
def test_an_answer_nobody_confirmed_is_not_called_sent_and_never_goes_twice(mistakes, arrives, caplog):  # noqa: F811
    mistakes.box.arrives = arrives
    identity = mistakes.reported(email=MAIL)
    body = finish(mistakes, identity, **RIGHT, answer=ANSWER).json()
    assert body["done"]["answer"] == "unconfirmed" and body["done"]["published"] is True
    assert finish(mistakes, identity, body["revision"], **RIGHT, answer=ANSWER).status_code == 409
    assert len(mistakes.box) == 1 and MAIL not in caplog.text


@pytest.mark.parametrize("work, why", [
    ({}, "no_verdict"), ({"verdict": "they_right"}, "nothing_for_readers"),
    ({**RIGHT, "public_summary": f"A reader wrote: {WORDS.upper()}"}, "private_words"),
    ({**RIGHT, "public_summary": f"Ask {MAIL} about it."}, "private_words"),
    ({**RIGHT, "public_summary": "See https://example.invalid/receipt for it."}, "private_words"),
    ({**RIGHT, "named_body": "Some office"}, "whose_reply"),
])
def test_what_cannot_go_out(mistakes, work, why):  # noqa: F811
    identity = mistakes.reported(email=MAIL, evidence="https://example.invalid/receipt")
    answer = finish(mistakes, identity, **work)
    assert answer.status_code == 422 and answer.json() == {"detail": why}
    assert mistakes.public() == [] and mistakes.box == [] and mistakes.history() == []
    assert mistakes.ask("GET", f"/{identity}").json()["state"] == "new"


#: The example in the drawing of this page.
DRAWN = ("The year on this finding says 2024/25. The report I opened is for 2023/24.",
         "We had the wrong year on an Example County finding. It now says 2023/24. Thank you to the reader who told us.")
TREASURY = "I work at the county treasury in Kisumu. The bill is KES 4 million and not 40 million."
LEFT_OUT = "The total on this page leaves out the county bills."


@pytest.mark.parametrize("they_wrote, we_write, goes_out", [
    pytest.param("wrong", "The amount was wrong. It is KES 4 million.", True, id="one-word"),
    pytest.param("2023/24", "The figure for 2023/24 is now KES 4 million.", True, id="only-a-year"),
    pytest.param(TREASURY, "The bill is KES 4 million and not 40 million.", False, id="one-sentence-of-two"),
    pytest.param("My name is A. Reader. The bill is wrong.", "My name is A. Reader. The bill is wrong", False, id="all-but-the-last-stop"),
    pytest.param(LEFT_OUT, "The total on this page leaves out loans.", True, id="seven-in-a-row"),
    pytest.param(LEFT_OUT, "We looked. THE total -- on this\npage, leaves out the loans.", False, id="eight-in-a-row"),
    pytest.param("This total leaves out the county bills", "This total leaves out the county bills.", True, id="a-message-of-seven"),
    pytest.param("The pending bill is KES 4,000,000 this year.", "The pending bill is KES 4,000,000.", True, id="an-amount-is-one-word"),
    pytest.param(*DRAWN, True, id="the-drawing"),
])
def test_eight_of_their_words_in_a_row_never_go_out(mistakes, they_wrote, we_write, goes_out):  # noqa: F811
    identity = mistakes.reported(message=they_wrote)
    answer = finish(mistakes, identity, verdict="they_right", public_summary=we_write)
    if goes_out:
        assert answer.status_code == 200, answer.text
        assert [line["summary"] for line in mistakes.public()] == [we_write]
    else:
        assert answer.status_code == 422 and answer.json() == {"detail": "private_words"}
        assert mistakes.public() == [] and mistakes.history() == []


def test_an_offices_reply_stays_theirs(mistakes):  # noqa: F811
    identity = mistakes.reported(kind="reply", organisation="Made-up Treasury", email=MAIL)
    assert finish(mistakes, identity, verdict="we_right", public_summary=SUMMARY).json() == {"detail": "whose_reply"}
    assert finish(mistakes, identity, verdict="we_right", public_summary=SUMMARY, named_body="Made-up Treasury").status_code == 200
    line, = mistakes.public()
    assert (line["kind"], line["namedBody"]) == ("reply", "Made-up Treasury")


def test_nothing_goes_out_while_it_is_off_or_email_is_not_set_up(mistakes, monkeypatch):  # noqa: F811
    identity = mistakes.reported(email=MAIL)
    mistakes.app.dependency_overrides[admin_mistakes.email_ready] = lambda: False
    assert finish(mistakes, identity, **RIGHT, answer=ANSWER).json() == {"detail": "email_not_set_up"}
    monkeypatch.delenv("AUDITGAVA_CORRECTIONS_ENABLED")
    assert finish(mistakes, identity, **RIGHT).json() == {"detail": "switched_off"}
    assert mistakes.box == [] and mistakes.history() == []


def test_no_entry_in_the_history_no_change(mistakes, monkeypatch):  # noqa: F811
    identity = mistakes.reported(email=MAIL)
    monkeypatch.setattr(admin_mistakes, "record_admin_action", lambda *args, **more: False)
    assert finish(mistakes, identity, **RIGHT, answer=ANSWER).status_code == 503
    assert mistakes.ask("PUT", f"/{identity}", json={"revision": 1, "work": RIGHT}).status_code == 503
    assert mistakes.box == [] and mistakes.public() == []
    body = mistakes.ask("GET", f"/{identity}").json()
    assert body["revision"] == 1 and body["work"]["verdict"] is None


@pytest.mark.parametrize("sent", [
    {"revision": 1}, {"revision": "1", "work": {}}, {"revision": 0, "work": {}}, {"revision": 1, "work": {"verdict": "maybe"}},
    {"revision": 1, "work": {"site_says": "KSh 1"}}, {"revision": 1, "work": {"answer": "x" * 3001}}, {"revision": 1, "work": {"answer": ""}},
])
def test_it_takes_nothing_else(mistakes, sent):  # noqa: F811
    """"On the site" is read, never typed."""
    identity = mistakes.reported()
    assert mistakes.ask("PUT", f"/{identity}", json=sent).status_code == 422


def test_one_that_is_gone(mistakes):  # noqa: F811
    answer = mistakes.ask("GET", f"/{uuid4()}")
    assert answer.status_code == 404 and answer.json() == {"detail": "gone"}
