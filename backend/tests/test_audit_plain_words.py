"""Plain words for audit findings: the same checks that decided what was kept.

The files under data/reference/audit_plain_words/ are read by the site. Every
finding in them must pass every check, and every finding of a county must be
written or listed with the reason it isn't.
"""

import copy
import importlib.util
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1] / "data/reference/audit_plain_words"
_spec = importlib.util.spec_from_file_location("plain_words_checks", ROOT / "checks.py")
checks = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(checks)

COUNTY_FILES = 47
COUNTY_FINDINGS_2024_25 = 1851
YEARS = sorted(d for d in ROOT.iterdir() if d.is_dir() and d.name.startswith("20"))
FILES = [f for y in YEARS for f in sorted(y.glob("*.json"))]


@pytest.mark.parametrize("path", FILES, ids=lambda p: f"{p.parent.name}/{p.stem}")
def test_every_finding_passes_every_check(path):
    import json

    plain = json.loads(path.read_text(encoding="utf-8"))
    source = json.loads((path.parent / "source" / path.name).read_text(encoding="utf-8"))
    assert checks.check_file(plain, source) == []


def test_every_county_finding_of_2024_25_is_accounted_for():
    county = [p for _, p, _ in checks.load(ROOT / "2024-25") if p["scope"] == "county"]
    assert len({p["county"] for p in county}) == COUNTY_FILES
    assert (
        sum(len(p["findings"]) + len(p["left_out"]) for p in county)
        == COUNTY_FINDINGS_2024_25
    )


TEXT = (
    "Unsupported Grants The statement reflects transfers of Kshs.734,205,021. "
    "However, payments amounting to Kshs.662,012,881 were made to one hundred and "
    "six (106) schools in Hola on 12 March, 2025 which were not on the approved list. "
    "The balance of Kshs.72,192,140 or 9.8% was supported. "
    "Management did not provide an explanation."
)
GOOD = {
    "title": "Grant money went to 106 schools that were not on the list",
    "happened": "The county paid KES 662.0M to 106 schools in Hola in March 2025.",
    "second": {"label": "Also in this finding", "text": "10 of every 100 shillings had papers."},
    "answer": "It gave no explanation.",
    "quote": "were made to one hundred and six (106) schools in Hola",
    "amount": 662012881,
    "amount_label": "Paid to them",
    "parts": [
        {"label": "Not on the list", "kes": 662012881, "wrong": True},
        {"label": "On the list", "kes": 72192140, "wrong": False},
    ],
}


def test_a_good_finding_passes():
    assert checks.check(GOOD, TEXT) == []


@pytest.mark.parametrize(
    "field, value, says",
    [
        ("title", "Grant money went to 107 schools that were not on the list", "number"),
        ("title", "x" * 91, "characters"),
        ("title", "Grant money was stolen", "not allowed"),
        ("happened", "The county paid KES 663.0M to schools.", "amount not"),
        ("happened", "The county paid KES 6.62B to schools.", "amount not"),
        ("happened", "The county paid seven schools.", "in words"),
        ("happened", "The county paid schools in April.", "name not"),
        ("happened", "Kisumu paid the schools.", "name not"),
        ("happened", "Schools near Wenje got money.", "name not"),
        ("happened", "The county paid 12% of it.", "percentage"),
        ("happened", "The county paid half of it.", "half"),
        ("happened", "word " * 46, "words"),
        ("happened", "There was a variance in the grants.", "not allowed"),
        ("quote", "were made to one hundred and seven (107) schools in Hola", "quote"),
        ("quote", "Hola", "quote"),
        ("amount", 662012880, "amount not"),
        ("amount", None, "go together"),
        ("second", {"label": "Our view", "text": "It is bad."}, "label"),
    ],
)
def test_each_check_catches_what_it_is_for(field, value, says):
    bad = copy.deepcopy(GOOD)
    bad[field] = value
    found = checks.check(bad, TEXT)
    assert any(says in x for x in found), found


def test_parts_must_add_up_to_a_number_in_the_text():
    bad = copy.deepcopy(GOOD)
    bad["parts"][1] = {"label": "In March", "kes": 2025, "wrong": False}
    assert any("add up" in x for x in checks.check(bad, TEXT))


def test_no_answer_may_be_claimed_when_the_report_is_silent():
    silent = TEXT.replace("Management did not provide an explanation.", "")
    assert any("no reason was given" in x for x in checks.check(GOOD, silent))


def test_a_finding_in_neither_list_is_caught():
    src = {
        "source_reports": [{"sha256": "a" * 64}],
        "findings": {"oag:aaaaaaaaaaaa:p1:2": {"text": TEXT}},
    }
    plain = {
        "county": "tana-river",
        "source_reports": src["source_reports"],
        "findings": {},
        "left_out": {},
    }
    assert any("unaccounted" in x for x in checks.check_file(plain, src))
