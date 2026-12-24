"""Plain words for audit findings: the same checks that decided what was kept.

The files under data/reference/audit_plain_words/ are read by the site. Every
finding in them must pass every check, and every finding of a county or a national
office must be written or listed with the reason it isn't.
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
NATIONAL_FINDINGS_2024_25 = {
    "public-administration": 297,
    "environment-water": 261,
    "energy-roads-ict": 240,
    "agriculture": 146,
    "health": 135,
    "education": 123,
    "justice-law-order": 121,
    "social-protection": 55,
    "trade-economy": 49,
    "national-security": 7,
}
YEARS = sorted(d for d in ROOT.iterdir() if d.is_dir() and d.name.startswith("20"))
FILES = [f for y in YEARS for f in sorted(y.glob("*.json"))]


@pytest.mark.parametrize("path", FILES, ids=lambda p: f"{p.parent.name}/{p.stem}")
def test_every_finding_passes_every_check(path):
    import json

    plain = json.loads(path.read_text(encoding="utf-8"))
    source = json.loads((path.parent / "source" / path.name).read_text(encoding="utf-8"))
    assert checks.check_file(plain, source, checks.load_looked_at()) == []


def test_every_county_finding_of_2024_25_is_accounted_for():
    county = [p for _, p, _ in checks.load(ROOT / "2024-25") if p["scope"] == "county"]
    assert len({p["county"] for p in county}) == COUNTY_FILES
    assert (
        sum(len(p["findings"]) + len(p["left_out"]) for p in county)
        == COUNTY_FINDINGS_2024_25
    )


def test_every_national_finding_of_2024_25_is_accounted_for():
    national = {
        f.stem.removeprefix("national-"): len(p["findings"]) + len(p["left_out"])
        for f, p, _ in checks.load(ROOT / "2024-25")
        if p["scope"] == "national"
    }
    assert national == NATIONAL_FINDINGS_2024_25
    assert sum(national.values()) == 1434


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


def test_the_second_use_of_a_paragraph_number_has_its_own_key():
    _, plain, source = next(
        x for x in checks.load(ROOT / "2024-25") if x[0].stem == "national-agriculture"
    )
    first, second_use = "oag:d8c72b4fbda2:p667:2081", "oag:d8c72b4fbda2:p667:2081b"
    assert plain["findings"][first]["title"] != plain["findings"][second_use]["title"]
    assert source["findings"][second_use]["text"].startswith("Delayed Approval")


def second(text, label="What the auditor concluded"):
    return {"label": label, "text": text}


BROKEN = "Management was in breach of the law."


@pytest.mark.parametrize(
    "words, text, says",
    [
        # The auditor never said a rule was broken.
        ({"second": second("The law was broken.")}, TEXT, "a rule was broken"),
        ({"second": second("The rules were broken.")}, TEXT, "a rule was broken"),
        # The auditor named a circular or a loan agreement, not a law.
        (
            {"second": second("The law was broken.")},
            TEXT + " Management was in breach of the Financing Agreement.",
            "not a law",
        ),
        # A conclusion shown as if it were the rule itself.
        ({"second": second("The law was broken.", "The rule")}, TEXT + BROKEN, "as the rule"),
        # "It did not" where the auditor only said no evidence was given.
        (
            {"happened": "The county did not pay the schools."},
            "Grants No evidence was provided for audit to confirm payments of "
            "Kshs.662,012,881 to schools. Management did not provide an explanation.",
            "only says no evidence",
        ),
    ],
)
def test_the_words_may_not_go_further_than_the_auditor(words, text, says):
    found = checks.claim_problems({**copy.deepcopy(GOOD), **words}, text)
    assert any(says in x for x in found), found


@pytest.mark.parametrize(
    "words, text",
    [
        ({"second": second("The law was broken.")}, TEXT + " " + BROKEN),
        (
            {"second": second("The rules were broken.")},
            TEXT + " Management was in breach of the Treasury Circular.",
        ),
        (
            {"happened": "Nothing showed that the schools were paid."},
            "Grants No evidence was provided for audit to confirm payments to schools.",
        ),
        (
            {"happened": "The county did not pay the schools."},
            "Grants The County Executive did not pay the schools.",
        ),
    ],
)
def test_the_same_words_pass_when_the_auditor_said_so(words, text):
    p = {**copy.deepcopy(GOOD), "title": "Grant money for schools", **words}
    assert checks.claim_problems(p, text) == []


NOT_GIVEN = TEXT + " The supporting documents were not provided for audit."


@pytest.mark.parametrize(
    "field, words",
    [
        ("title", "School grants paid with no papers"),
        ("title", "School grants paid, with papers missing"),
        ("happened", "It had no list to back this up."),
        ("happened", "There were no records of the grants."),
        ("happened", "The county did not have a list of the schools."),
        ("amount_label", "No proof"),
    ],
)
def test_not_provided_may_not_become_missing(field, words):
    p = {**copy.deepcopy(GOOD), "title": "Grant money for schools", field: words}
    found = checks.missing_problems(p, NOT_GIVEN, {})
    assert any(words in x for x in found), found


@pytest.mark.parametrize(
    "words",
    [
        "The grants were paid with no papers shown.",
        "It showed no list to back this up.",
        "No records were shown for the grants.",
    ],
)
def test_saying_it_was_not_shown_passes(words):
    p = {**copy.deepcopy(GOOD), "title": "Grant money for schools", "happened": words}
    assert checks.missing_problems(p, NOT_GIVEN, {}) == []


@pytest.mark.parametrize(
    "words, auditor",
    [
        ("There was no written contract.", "there was no evidence of a written contract."),
        ("It made no reports on the plan.", "there was no evidence of preparation of reports."),
        ("There were no papers for it.", "there was no evidence of transfer of ownership."),
        ("There was no record of who came.", "there was no evidence such as the minutes."),
        ("There was no plan for it.", "it began without evidence of any work plans."),
    ],
)
def test_no_evidence_may_not_become_missing(words, auditor):
    text = "Grants The county paid grants to schools. However, " + auditor
    assert not checks.NOT_PROVIDED.search(text)
    p = {**copy.deepcopy(GOOD), "title": "Grant money for schools", "second": None}
    assert checks.missing_problems({**p, "happened": words}, text, {})
    # "No proof" says the same as "no evidence".
    assert checks.missing_problems({**p, "happened": "There was no proof of it."}, text, {}) == []


def test_missing_passes_once_a_person_lists_the_auditors_words():
    ours = "The county kept no list of the schools."
    p = {**copy.deepcopy(GOOD), "title": "Grant money for schools", "happened": ours}
    text = NOT_GIVEN + " Management did not maintain a register of schools."
    assert checks.missing_problems(p, text, {})
    assert checks.missing_problems(p, text, {ours: "did not maintain a register"}) == []
    # The words must be the auditor's, and the listing must match what we say now.
    assert checks.missing_problems(p, text, {ours: "never kept any register"})
    p["happened"] = "The county showed no list of the schools."
    assert checks.missing_problems(p, text, {ours: "did not maintain a register"})


def test_the_looked_at_list_names_only_findings_that_exist():
    keys = {k for _, p, _ in checks.load(ROOT / "2024-25") for k in p["findings"]}
    assert set(checks.load_looked_at()) <= keys


def test_the_name_of_the_office_may_be_used_but_no_other():
    words = "The Huduma project paid the schools."
    assert any("Huduma" in x for x in checks.name_problems(words, TEXT))
    assert checks.name_problems(words, TEXT, "Huduma Kenya Secretariat") == []
    assert any("Kisumu" in x for x in checks.name_problems("Kisumu paid.", TEXT, "Huduma"))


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


def test_every_earlier_problem_has_a_plain_name_or_a_reason():
    files = list(checks.load_earlier())
    assert [p.name for p, _, _ in files] == ["earlier-2024-25.json"]
    for _, words, report in files:
        assert checks.check_earlier(words, report) == []
        issues = [i for a in report["accounts"] for n in a.get("earlier") or [] for i in n["issues"]]
        assert len(issues) == 700
        assert (len(words["names"]), len(words["no_plain_name"])) == (604, 4)


def test_an_earlier_problem_in_neither_list_is_caught():
    _, words, report = next(checks.load_earlier())
    heading = "Pending Bills"
    name = words["names"].pop(heading)
    assert checks.check_earlier(words, report) == [f"no name and no reason: {heading}"]
    words["no_plain_name"][heading] = ""
    assert checks.check_earlier(words, report) == [f"no reason given: {heading}"]
    words["names"][heading], words["no_plain_name"][heading] = name, "can't tell"
    assert checks.check_earlier(words, report) == [f"both a name and a reason: {heading}"]
    del words["no_plain_name"][heading]
    words["names"]["Not a heading"] = "Bills"
    assert checks.check_earlier(words, report) == ["not a heading in the report: Not a heading"]


@pytest.mark.parametrize(
    "name, heading, why",
    [
        ("Money stolen", "Cash Balances", "banned"),
        ("Cash balances with no papers", "Unsupported Cash Balances", "only says unsupported"),
        ("No records of cash", "Cash Balances", "missing"),
        ("Staff hired against the rules", "Recruitment of Staff", "rule was broken"),
        ("Late work in Kisumu", "Delayed Works", "Kisumu"),
        ("3 late roads", "Delayed Roads", "number not in the text"),
        ("Bills not paid " * 5, "Pending Bills", "characters"),
    ],
)
def test_a_name_that_says_more_than_the_heading_is_refused(name, heading, why):
    assert any(why in b for b in checks.earlier_name_problems(name, heading))
    assert checks.earlier_name_problems("Cash with no papers shown", "Unsupported Cash") == []
