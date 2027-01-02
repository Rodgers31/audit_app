"""The signed request that has the website make its pages again. The website is made up."""
import hashlib
import hmac
import json
from pathlib import Path

import httpx
import pytest

from services import website_pages

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture
def asked(monkeypatch):
    """What was sent, and what comes back: every page, unless a test says something else."""
    sent = []
    sent_back = {"answer": lambda: (200, {"revalidated": list(website_pages.PAGES), "rejected": []})}

    def post(url, body, signature):
        sent.append((url, body, signature))
        return sent_back["answer"]()
    monkeypatch.setattr(website_pages, "post", post)
    monkeypatch.setenv("REVALIDATE_SECRET", "made-up-key")
    post.sent, post.back = sent, sent_back
    return post


def test_the_list_is_the_websites_own():
    assert list(website_pages.PAGES) == json.loads((ROOT / "frontend/lib/revalidation/paths.json").read_text())["paths"]


def test_it_asks_for_every_page_with_a_signature_the_website_can_check(asked):
    assert website_pages.refresh() is True
    [(url, body, signature)] = asked.sent
    assert url == "https://www.auditgava.com/api/revalidate" and json.loads(body)["paths"] == list(website_pages.PAGES)
    assert signature == hmac.new(b"made-up-key", body, hashlib.sha256).hexdigest() and b"made-up-key" not in body


def test_without_the_key_nobody_is_asked(asked, monkeypatch):
    monkeypatch.delenv("REVALIDATE_SECRET")
    assert website_pages.refresh() is False and asked.sent == []


@pytest.mark.parametrize("answer", [
    (503, {"error": "no"}), (200, {"revalidated": ["/"], "rejected": []}), (200, ["/"]), (200, {})])
def test_anything_but_every_page_is_not_done(asked, answer):
    asked.back["answer"] = lambda: answer
    assert website_pages.refresh() is False


@pytest.mark.parametrize("error", [httpx.ConnectTimeout("made-up-key"), ValueError("not json: made-up-key")])
def test_a_website_that_does_not_answer_is_not_an_error_and_says_nothing_secret(asked, error, caplog):
    def no():
        raise error
    asked.back["answer"] = no
    assert website_pages.refresh() is False and "made-up-key" not in caplog.text
