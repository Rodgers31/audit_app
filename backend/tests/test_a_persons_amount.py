"""A person's amount is used only when the finding's own text prints that sum.

The words are made up here, so these tests pass whatever files the folder holds.
"""
import json
from decimal import Decimal

import pytest

from services import audit_plain_words as words

KEY = "oag:000000000000:p14:2"
DISPUTED = "The amount includes payments of Kshs.16,525,845 that were not supported with invoices."


@pytest.fixture()
def entry(monkeypatch, tmp_path):
    """Write one entry, as session files do, and read it back through the module."""
    def write(**fields):
        folder = tmp_path / "2024-25"
        folder.mkdir(exist_ok=True)
        (folder / "national-test.json").write_text(json.dumps({"findings": {KEY: fields}}))
        monkeypatch.setattr(words, "FOLDER", tmp_path)
        words._entries.cache_clear()
    yield write
    words._entries.cache_clear()


def amount(text):
    return words.finding_amount("Unsupported Expenditure", text, county=False, key=KEY)


def test_a_sum_the_text_does_not_print_is_not_used(entry):
    entry(amount=8443652216)
    assert amount("The statement reflects a balance of Kshs.20,811,926,257.") is None
    assert amount(DISPUTED) == 16525845  # the rule's own answer


@pytest.mark.parametrize("value, printed", [
    (8443652216, "resulting in under-funding of Kshs.8,443,652,216. Similarly, it spent more."),
    (8443652216, "a gap of Kshs.8,443,652,216.00 was not explained"),
    (Decimal("1436660.50"), "a price of Kshs.1,436,660.50 was paid"),
    (2229709903, "includes a balance of Kshs.2,229709,903 relating to old bills"),  # as printed, p.356
    (19100000000, "loans totalling Kshs.19.1 billion from the register"),  # as printed, Nairobi p.635
    (3500000, "a grant of Kshs. 3.5 million was not received"),
    (717435922, "Kwale County 717,452,627 16,705 717,435,922"),
])
def test_a_sum_the_text_prints_wins_over_the_rule(entry, value, printed):
    entry(amount=float(value) if value != int(value) else int(value))
    assert amount(printed) == value


@pytest.mark.parametrize("value, printed", [
    (443652216, "a gap of Kshs.8,443,652,216 was not explained"),  # the end of a longer sum
    (8443652, "a gap of Kshs.8,443,652,216 was not explained"),  # its beginning
    (19, "loans totalling Kshs.19.1 billion"),
])
def test_part_of_a_longer_sum_is_not_that_sum(entry, value, printed):
    entry(amount=value)
    assert amount(printed) != value


def test_a_person_who_says_there_is_no_amount_still_wins(entry):
    entry(amount=None)
    assert amount(DISPUTED) is None


def test_the_label_goes_with_the_persons_amount_only(entry):
    entry(amount=8443652216, amount_label="Never received")
    text = "resulting in under-funding of Kshs.8,443,652,216."
    assert words.finding_amount_label(KEY, text) == "Never received"
    assert words.finding_amount_label(KEY, DISPUTED) == words.AMOUNT_LABEL
    assert words.finding_amount_label(None, text) == words.AMOUNT_LABEL
