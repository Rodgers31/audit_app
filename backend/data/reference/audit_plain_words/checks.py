"""The checks every plain-words finding must pass before the site may show it.

A finding that fails is left out of its file, and the site then shows the
auditor's own words. Never loosen a check to let one through.

Run it on everything:  python backend/data/reference/audit_plain_words/checks.py
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
LOOKED_AT = HERE / "looked_at.json"
SECOND_LABELS = {"The rule", "What the auditor concluded", "Also in this finding"}
FIELDS = {
    "title",
    "happened",
    "second",
    "answer",
    "quote",
    "amount",
    "amount_label",
    "parts",
}
MAX_TITLE_CHARS = 90
MAX_HAPPENED_WORDS = 45
MAX_SECOND_WORDS = 40
MAX_ANSWER_WORDS = 30
MAX_LABEL_CHARS = 40

# Words that accuse someone, and office words a 14-year-old would not know.
BANNED = re.compile(
    r"\b(stol\w+|steal\w*|theft|thie\w+|corrupt\w*|scandal\w*|loot\w*|fraud\w*|"
    r"embezzl\w*|crook\w*|crimin\w*|ghost\w*|cartel\w*|brib\w*|plunder\w*|"
    r"squander\w*|siphon\w*|swindl\w*|"
    r"variances?|expenditures?|pursuant|remit\w*|remittance|procure\w*|"
    r"reconcil\w*|unreconciled|payables?|receivables?|accru\w*|imprests?|"
    r"unsupported|exchequer|statutory|disburse\w*|ascertain\w*|nugatory|"
    r"emoluments?|hitherto|thereof|therein|whereas|aforementioned|"
    r"mr|mrs|ms|dr|hon)\b",
    re.I,
)

UNITS = dict(
    zip(
        "zero one two three four five six seven eight nine ten eleven twelve thirteen "
        "fourteen fifteen sixteen seventeen eighteen nineteen".split(),
        range(20),
    )
)
TENS = dict(
    zip(
        "twenty thirty forty fifty sixty seventy eighty ninety".split(),
        range(20, 100, 10),
    )
)
MONTHS = (
    "January February March April May June July August September October "
    "November December"
).split()

# Capital-letter words that are not places and may be used in any finding.
KNOWN = set(
    """KES I Auditor Auditor-General Auditor-General’s Controller Budget Treasury
    Kenya Kenyan Kenya’s Parliament Senate Governor County Assembly""".split()
)
# Place names are looked for even at the start of a sentence.
PLACES = set(
    """Mombasa Kwale Kilifi Lamu Taita Taveta Garissa Wajir Mandera Marsabit Isiolo
    Meru Tharaka Nithi Embu Kitui Machakos Makueni Nyandarua Nyeri Kirinyaga Murang’a
    Muranga Kiambu Turkana Pokot Samburu Nzoia Uasin Gishu Elgeyo Marakwet Nandi
    Baringo Laikipia Nakuru Narok Kajiado Kericho Bomet Kakamega Vihiga Bungoma Busia
    Siaya Kisumu Homa Migori Kisii Nyamira Nairobi Eldoret Thika Naivasha Malindi
    Kitale Dubai London China India Uganda Tanzania Rwanda Arusha Kampala""".split()
)

_NUM = re.compile(r"\d[\d,]*(?:\.\d+)?")


def squash(s: str) -> str:
    return re.sub(r"\s+", "", s)


def words_to_numbers(s: str) -> set[float]:
    """Numbers written as words: "thirty-six", "one hundred and six"."""
    out: set[float] = set()
    total = cur = 0
    live = False
    for w in re.findall(r"[a-z]+|[^\sa-z-]", s.lower()) + ["."]:
        if w in UNITS:
            cur += UNITS[w]
            live = True
            out.add(UNITS[w])
        elif w in TENS:
            cur += TENS[w]
            live = True
        elif w == "hundred" and live:
            cur *= 100
        elif w == "thousand" and live:
            total += cur * 1000
            cur = 0
        elif w == "and" and live:
            continue
        else:
            if live:
                out.add(total + cur)
            total = cur = 0
            live = False
    return out


def numbers_in(text: str) -> set[float]:
    """Every number the auditor's text states, in digits or in words."""
    out: set[float] = set()
    for m in _NUM.finditer(text):
        try:
            v = float(m[0].replace(",", ""))
        except ValueError:
            continue
        out.add(v)
        tail = text[m.end() : m.end() + 10].lower()
        if re.match(r"\s*(million|m\b)", tail):
            out.add(round(v * 1e6, 2))
        elif re.match(r"\s*(billion|bn?\b)", tail):
            out.add(round(v * 1e9, 2))
    return out | words_to_numbers(text)


def percents_in(text: str) -> set[float]:
    """Only the numbers the text itself calls a percentage."""
    t = re.sub(r"[()]", " ", text.lower())
    out = {
        float(m[1].replace(",", ""))
        for m in re.finditer(r"(\d[\d,]*(?:\.\d+)?)\s*(?:%|per\s?cent)", t)
    }
    for m in re.finditer(r"((?:[a-z]+[\s-]+){1,3})(?:per\s?cent)", t):
        out |= words_to_numbers(m[1])
    return out


def close(v: float, step: float, have: set[float]) -> bool:
    """Is some number in the text equal to v once rounded to v's last digit?"""
    tol = step / 2 * 1.0000001 if step else 0.005
    return any(abs(h - v) <= tol for h in have)


def number_problems(words: str, text: str, have: set[float]) -> list[str]:
    bad = []
    rest = words
    # "KES 4.11B", "KES 662.0M", "KES 547,225"
    for m in re.finditer(r"KES (\d[\d,]*(?:\.\d+)?)([BM])?", words):
        raw = m[1].replace(",", "")
        dec = len(raw.split(".")[1]) if "." in raw else 0
        mult = {"B": 1e9, "M": 1e6, None: 1}[m[2]]
        step = mult * 10**-dec
        if not close(float(raw) * mult, step, have):
            bad.append(f"amount not in the text: {m[0]}")
        if m[2] is None and float(raw) >= 1e6:
            bad.append(f"write millions and billions short: {m[0]}")
        rest = rest.replace(m[0], " ", 1)
    # "2024/25"
    flat = squash(text)
    for m in re.finditer(r"\b(20\d\d)/(\d\d)\b", rest):
        if f"{m[1]}/20{m[2]}" not in flat and f"{m[1]}/{m[2]}" not in flat:
            bad.append(f"year not in the text: {m[0]}")
    rest = re.sub(r"\b20\d\d/\d\d\b", " ", rest)
    pct = percents_in(text)
    # "18 of every 100" may round a percentage; the 100 itself is just the scale
    for m in re.finditer(r"\b(\d+) of every 100\b", rest):
        if m[1] != "1" and not close(float(m[1]), 1, pct):
            bad.append(f"share not in the text: {m[0]}")
    rest = re.sub(r"\b\d+ of every 100\b", " ", rest)
    for m in re.finditer(r"(\d+(?:\.\d+)?)%", rest):
        dec = len(m[1].split(".")[1]) if "." in m[1] else 0
        if not close(float(m[1]), 10**-dec, pct):
            bad.append(f"percentage not in the text: {m[0]}")
    rest = re.sub(r"\d+(?:\.\d+)?%", " ", rest)
    for m in _NUM.finditer(rest):
        if float(m[0].replace(",", "")) not in have:
            bad.append(f"number not in the text: {m[0]}")
    low = rest.lower()
    for v in words_to_numbers(re.sub(r"\b(two|one)[ -]thirds?\b", " ", low)):
        if v != 1 and v not in have:
            bad.append(f"number not in the text: {v:g} (in words)")
    t = text.lower()
    if re.search(r"\bthirds?\b", low) and not re.search(r"third|1/3|2/3", t):
        bad.append("a third is not in the text")
    if re.search(r"\bhalf\b", low) and not re.search(r"half|\b50(\.0+)?\s?%", t):
        bad.append("half is not in the text")
    if re.search(r"\b(twice|double|quarter)\b", low) and not re.search(
        r"twice|double|quarter", t
    ):
        bad.append("twice, double or quarter is not in the text")
    return bad


def name_problems(words: str, text: str, place: str = "") -> list[str]:
    """Months, places and other names must be the auditor's."""
    bad = []
    low = text.lower().replace("'", "’")
    allowed = KNOWN | set(re.findall(r"[\w’]+", place)) | set(re.findall(r"[\w’]+", place.title()))
    # The B or M glued to a figure is part of the number, checked in number_problems.
    for m in re.finditer(r"(?<!\d)[A-Z][\w’-]*", words.replace("'", "’")):
        w = m[0].rstrip("’-")
        w = w[:-2] if w.endswith("’s") else w
        first = m.start() == 0 or re.search(r"[.:?] $", words[: m.start()])
        if w in allowed or w.lower() in low:
            continue
        if not first or w in PLACES or (w in MONTHS and w not in ("May", "March")):
            bad.append(f"name not in the text: {w}")
    return bad


# "In breach", "contrary to", "did not comply": the auditor says a rule was broken.
BREACH = re.compile(
    r"breach|contrary|contraven|violat|non-?\s?complian|not in (full )?complian|"
    r"(not|nor|fail\w*|without) (to )?(been )?(fully )?(compl|adher|conform|follow)|irregular",
    re.I,
)
SAYS_BREACH = re.compile(
    r"\b(laws?|rules?)\b[^.]{0,20}\b(was|were|is|are)( not| never)? (\w+ )?(broken|followed|met)|"
    r"\bbr(oke|eaks|eaking) (the |its |a )?(\w+ )?(laws?|rules?)|"
    r"\b(not|never) follow(ed)? (the |its )?(\w+ )?(laws?|rules?)|"
    r"\bagainst (the |its )?(\w+ )?(laws?|rules?)",
    re.I,
)
SAYS_LAW = re.compile(r"\blaws?\b", re.I)
# A circular, a manual or a loan agreement is not a law: the text must name one.
LAW = re.compile(
    r"\b[Ll]aws?\b|\bActs?\b|\bRegulations?\b|\bConstitution|\bLegal Notice\b|\bLevy Order\b"
)
# A flat "it did not", unless the sentence is about what was shown to the auditor.
FLAT = re.compile(
    r"\b(did|had|has|have|was|were|does|do|is|are)(n’t| not| never)\b|"
    r"\b(never|nobody|no one|nothing|none)\b",
    re.I,
)
SHOWN = re.compile(
    r"\b(show\w*|proof|prove\w*|papers?|records?|explain\w*|say|said|give|gave|given|"
    r"clear|possible|confirmed|list\w*|told|could)\b",
    re.I,
)
# What the auditor says about missing evidence, taken out before looking for a flat "not".
EVIDENCE = re.compile(
    r"\b(no|not|nor|without|lack of|absence of|did not|was not|were not|not been)\b"
    r"[^.;]{0,80}?\b(evidence\w*|provided?|availed?|demonstrat\w*|support\w*|"
    r"documentation|confirm\w*|ascertain\w*|explanation|explain\w*|justif\w*)\b",
    re.I,
)
NEGATIVE = re.compile(
    r"\b(no|not|nor|none|never|nil|without|neither|yet|only|lack\w*|fail\w*|omit\w*|"
    r"absence|absent|stall\w*|delay\w*|incomplete|outstanding|pending|idle|expired|"
    r"exclud\w*|missing|vacant|contrary|long|late|below|beyond|less|under|partial\w*|"
    r"(un|in|non)-?\w{4,}|declin\w*|zero|instead|despite|remain\w*)\b",
    re.I,
)


def claim_problems(p: dict, text: str) -> list[str]:
    """Say only what the auditor said: no invented breach, no flat "it did not"."""
    bad = []
    second = p["second"]
    said = [p["title"], *re.split(r"(?<=\.) ", p["happened"])]
    if second and second["label"] != "The rule":
        said += re.split(r"(?<=\.) ", second["text"])
    for s in said:
        if SAYS_BREACH.search(s) and not BREACH.search(text):
            bad.append(f"the text does not say a rule was broken: {s}")
        if SAYS_BREACH.search(s) and SAYS_LAW.search(s) and not LAW.search(text):
            bad.append(f"the text names a rule or a deal, not a law: {s}")
    flat = [
        x
        for x in re.split(r"(?<=[.;]) ", text)
        if not x.startswith("In the circumstances")
        and NEGATIVE.search(EVIDENCE.sub(" ", x.split("contrary to")[0]))
    ]
    if second and second["label"] == "What the auditor concluded":
        said = said[: len(said) - len(re.split(r"(?<=\.) ", second["text"]))]
    for s in said:
        if FLAT.search(s) and not SHOWN.search(s) and not flat:
            bad.append(f"the text only says no evidence was given: {s}")
    if second and second["label"] == "The rule" and re.search(
        r"could not be confirmed|was broken", second["text"]
    ):
        bad.append("a conclusion is labelled as the rule")
    return bad


# Papers an office can have, or can fail to show to the auditor.
_PAPER = (
    r"(?:papers?|paperwork|proof|lists?|records?|registers?|documents?|details|evidence|"
    r"minutes|contracts?|agreements?|deals?|deeds?|receipts?|invoices?|vouchers?|"
    r"breakdown|reports?|plans?|polic(?:y|ies)|approvals?|permission|permits?|letters?|"
    r"files?|logs?|statements?|certificates?|licen[cs]es?|tickets?|maps?|surveys?|"
    r"stud(?:y|ies)|designs?|valuations?|requests?|rules|guidelines|schedule|books)"
)
# "Had no papers", "with no list", "a file is missing": our words say it isn't there.
MISSING = re.compile(
    r"\b(?:no|without|lacks?|lacked|lacking|missing|neither)\b(?: [\w’-]+,?){0,6}? ?\b"
    + _PAPER
    + r"\b|\b"
    + _PAPER
    + r"\b[^.]{0,30}\bmissing\b|\bnothing to (?:show|back|prove|support)|"
    r"\b(?:did|do|does|had|has|have) not have\b[^.]*\b" + _PAPER + r"\b",
    re.I,
)
# "Showed no papers", "with no list shown": our words only say it wasn't shown.
NOT_SHOWN = re.compile(
    r"\bshown\b|\bhanded\b|\b(gave|gives?|showed|shows?|sent) (the auditors? )?"
    r"(no|only|nothing|neither|few)\b|\bnot (give|given|show|provided?|see|seen|say)\b|"
    r"\bno (reason|explanation)\b[^.]*\bgiven\b|\bcould not (see|find|say|show|give)\b|"
    r"\bauditor (got|saw|was given) no\b|\bwithout showing\b",
    re.I,
)
# The auditor says something was not provided, submitted or supported for the audit.
NOT_PROVIDED = re.compile(
    r"\b(not|no|nor|without|neither|fail\w*|lack\w*|absence|missing)\b[^.;]{0,160}?"
    r"\b(provid|avail|present|produc|submit|furnish|support|shar\w|seen|sighted)|"
    r"\bun(supported|availed)\b",
    re.I,
)

# "There was no evidence of a contract" does not say there was no contract.
NO_EVIDENCE = re.compile(r"\b(no|without)\b( [\w-]+,?){0,3} evidence\b", re.I)
# "No proof that" says the same as "no evidence", so it may stand on such a text.
NO_PROOF = re.compile(r"\bno( \w+)? (proof|evidence)\b", re.I)


def missing_claims(p: dict, text: str) -> list[str]:
    """Sentences that say a paper is missing where the text may not go that far.

    That is where the text says something wasn't provided, or that there was no evidence.

    The text may also say it doesn't exist. Only a person can tell, so each of these
    must say "not shown" or be listed in looked_at.json with the auditor's own words.
    """
    if not (NOT_PROVIDED.search(text) or NO_EVIDENCE.search(text)):
        return []
    said = [p["title"], *re.split(r"(?<=[.;]) ", p["happened"])]
    if p["second"] and p["second"]["label"] != "The rule":
        said += re.split(r"(?<=[.;]) ", p["second"]["text"])
    said += [p["amount_label"] or "", *(x["label"] for x in p["parts"] or [])]
    if not NOT_PROVIDED.search(text):
        said = [s for s in said if MISSING.search(NO_PROOF.sub(" ", s))]
    return [s for s in said if MISSING.search(s) and not NOT_SHOWN.search(s)]


def missing_problems(p: dict, text: str, looked_at: dict[str, str]) -> list[str]:
    """`looked_at` is {our sentence: the auditor's words that bear it out}."""
    claims = missing_claims(p, text)
    bad = [
        f"the text may only say it was not provided, or that there was no evidence: {s}"
        for s in claims
        if s not in looked_at
    ]
    for ours, auditor in looked_at.items():
        if ours not in claims:
            bad.append(f"looked_at.json lists words that are not here: {ours}")
        if len(squash(auditor)) < 12 or squash(auditor) not in squash(text):
            bad.append(f"looked_at.json quotes words the auditor did not write: {auditor}")
    return bad


def check(p: dict, text: str, place: str = "") -> list[str]:
    """Every problem with one plain-words finding. An empty list passes.

    `place` is the county, or the national office the report names above the finding.
    """
    bad: list[str] = []
    if set(p) != FIELDS:
        return [f"fields are {sorted(p)}"]
    for k in ("title", "happened", "quote"):
        if not isinstance(p[k], str) or not p[k].strip():
            return [f"{k} is empty"]
    second = p["second"]
    if second is not None:
        if set(second) != {"label", "text"} or second["label"] not in SECOND_LABELS:
            return ["second has the wrong shape or label"]
        if len(second["text"].split()) > MAX_SECOND_WORDS:
            bad.append("second is too long")
    if len(p["title"]) > MAX_TITLE_CHARS:
        bad.append(f"title is {len(p['title'])} characters")
    if p["title"].endswith("."):
        bad.append("title ends with a full stop")
    n = len(p["happened"].split())
    if n > MAX_HAPPENED_WORDS:
        bad.append(f"happened is {n} words")
    have = numbers_in(text)
    said = [p["title"], p["happened"]]
    if second:
        said.append(second["text"])
    if p["answer"]:
        said.append(p["answer"])
        if len(p["answer"].split()) > MAX_ANSWER_WORDS:
            bad.append("answer is too long")
        if not re.search(
            r"management|explan|explain|provid|justif|respon|reason|submit|"
            r"attribut|indicat|not been|evidence",
            text,
            re.I,
        ):
            bad.append("the text holds no answer")
        if re.search(
            r"no (good )?(reason|explanation|answer)|not (explain|say why)", p["answer"]
        ) and not re.search(r"expla|justif|reason|satisfactor|respon", text, re.I):
            bad.append("the text does not say that no reason was given")
    parts = p["parts"]
    if parts is not None:
        if not 2 <= len(parts) <= 4:
            bad.append("parts must be two to four")
        for x in parts:
            if set(x) != {"label", "kes", "wrong"} or not isinstance(x["wrong"], bool):
                return bad + ["a part has the wrong shape"]
            if x["kes"] <= 0 or not close(x["kes"], 0, have):
                bad.append(f"part not in the text: {x['kes']}")
            if len(x["label"]) > MAX_LABEL_CHARS:
                bad.append("a part's label is too long")
            said.append(x["label"])
        total = sum(x["kes"] for x in parts)
        if not any(abs(h - total) <= 2 for h in have):
            bad.append(f"parts add up to {total:,.2f}, which is not in the text")
    if (p["amount"] is None) != (p["amount_label"] is None):
        bad.append("amount and amount_label go together")
    if p["amount"] is not None:
        if p["amount"] <= 0 or not close(p["amount"], 0, have):
            bad.append(f"amount not in the text: {p['amount']}")
        if len(p["amount_label"]) > MAX_LABEL_CHARS:
            bad.append("amount_label is too long")
        said.append(p["amount_label"])
    for s in said:
        bad += number_problems(s, text, have) + name_problems(s, text, place)
        for m in BANNED.finditer(s):
            bad.append(f"word not allowed: {m[0]}")
        if re.search(r"\s{2}|^\s|\s$|Kshs|\bKsh\b", s):
            bad.append("untidy spacing or currency")
    bad += claim_problems(p, text)
    if squash(p["quote"]) not in squash(text):
        bad.append("the quote is not in the text")
    if re.search(r"[.;:]\s+\(?[ivx]{1,4}[.)]\s*$", p["quote"]):
        bad.append("the quote ends with the number of the next item")
    if len(squash(p["quote"])) < 25:
        bad.append("the quote is too short to carry the point")
    return bad


def load(year_dir: Path):
    """Yield (file, plain-words file, source file) for each file of one year."""
    for f in sorted(year_dir.glob("*.json")):
        yield (
            f,
            json.loads(f.read_text(encoding="utf-8")),
            json.loads((year_dir / "source" / f.name).read_text(encoding="utf-8")),
        )


def check_file(plain: dict, source: dict, looked_at: dict | None = None) -> list[str]:
    """Every problem in one file, including a finding in neither list."""
    looked_at = looked_at or {}
    bad = []
    written, left = plain["findings"], plain["left_out"]
    texts = source["findings"]
    if plain["source_reports"] != source["source_reports"]:
        bad.append("the two files name different reports")
    if set(written) & set(left):
        bad.append(f"both written and left out: {sorted(set(written) & set(left))}")
    if set(written) | set(left) != set(texts):
        bad.append(f"unaccounted: {sorted(set(texts) ^ (set(written) | set(left)))}")
    shas = {r["sha256"][:12] for r in plain["source_reports"]}
    for k in texts:
        # The auditor used some paragraph numbers twice: the second ends in "b".
        if not re.fullmatch(r"oag:[0-9a-f]{12}:p\d+:\d+[a-z]?", k) or k.split(":")[1] not in shas:
            bad.append(f"{k}: not a key of these reports")
    for k, why in left.items():
        if not why.strip():
            bad.append(f"{k}: left out with no reason")
    for k, p in written.items():
        if k in texts:
            place = plain["county"] or texts[k]["office"]
            bad += [f"{k}: {x}" for x in check(p, texts[k]["text"], place)]
            bad += [
                f"{k}: {x}" for x in missing_problems(p, texts[k]["text"], looked_at.get(k, {}))
            ]
    return bad


def load_looked_at() -> dict[str, dict[str, str]]:
    """Findings a person has read, where the auditor does say the thing isn't there."""
    return json.loads(LOOKED_AT.read_text(encoding="utf-8"))["findings"]


# ── the names of earlier problems ───────────────────────────────────
ACCOUNTS = HERE.parent / "audit_accounts"
MAX_EARLIER_CHARS = 60
SAYS_ABSENT = re.compile(
    r"\b(lack|fail\w*|no|not|non|without|absence|unsupported|unconfirmed|"
    r"unapproved|unauthorized|unlicenced|incomplete)\b", re.I
)
SAYS_WRONG = re.compile(
    r"\b(irregular\w*|unlawful|unprocedural|un-procedural|non-?compliance|violation|"
    r"expired|limits?|banned|illegal\w*)\b", re.I
)
OURS_WRONG = re.compile(r"\bagainst the (rules|law)\b", re.I)


def earlier_name_problems(name: str, heading: str) -> list[str]:
    """The heading is all the auditor says here, so the name may say no more."""
    bad = []
    if not name or name != name.strip() or len(name) > MAX_EARLIER_CHARS:
        bad.append(f"must be 1 to {MAX_EARLIER_CHARS} characters")
    bad += [f"banned: {m[0]}" for m in BANNED.finditer(name)]
    # The report prints "Muranga".
    text = heading + (" Murang’a" if "Muranga" in heading else "")
    bad += name_problems(name, text) + number_problems(name, text, numbers_in(text))
    if re.search(r"\bunsupported\b", heading, re.I) and not NOT_SHOWN.search(name):
        bad.append("the heading only says unsupported: say no papers shown")
    if MISSING.search(name) and not SAYS_ABSENT.search(heading):
        bad.append("says something is missing, and the heading does not")
    if OURS_WRONG.search(name) and not SAYS_WRONG.search(heading):
        bad.append("says a rule was broken, and the heading does not")
    return bad


def check_earlier(words: dict, report: dict) -> list[str]:
    """Every heading has a name, or a reason it has none. Never both."""
    headings = {
        issue["title"]
        for account in report["accounts"]
        for note in account.get("earlier") or []
        for issue in note["issues"]
    }
    names, without = words["names"], words["no_plain_name"]
    bad = [f"no name and no reason: {h}" for h in sorted(headings - set(names) - set(without))]
    bad += [f"both a name and a reason: {h}" for h in sorted(set(names) & set(without))]
    bad += [f"not a heading in the report: {h}" for h in sorted((set(names) | set(without)) - headings)]
    bad += [f"no reason given: {h}" for h, why in without.items() if not why]
    for heading, name in names.items():
        bad += [f"{heading}: {b}" for b in earlier_name_problems(name, heading)]
    return bad


def load_earlier():
    """Each year's names, with the report they belong to."""
    for path in sorted(HERE.glob("earlier-*.json")):
        report = ACCOUNTS / path.name.replace("earlier-", "national-")
        yield path, *(json.loads(p.read_text(encoding="utf-8")) for p in (path, report))


def main() -> int:
    problems = n = out = 0
    looked_at, seen = load_looked_at(), set()
    for year in sorted(d for d in HERE.iterdir() if d.is_dir() and d.name[:2] == "20"):
        for f, plain, source in load(year):
            n += len(plain["findings"])
            out += len(plain["left_out"])
            seen |= set(plain["findings"])
            for b in check_file(plain, source, looked_at):
                problems += 1
                print(f"{year.name}/{f.name}: {b}")
    for k in sorted(set(looked_at) - seen):
        problems += 1
        print(f"looked_at.json: {k}: no such finding")
    for path, words, report in load_earlier():
        print(f"{path.name}: {len(words['names'])} named, {len(words['no_plain_name'])} without a name")
        for b in check_earlier(words, report):
            problems += 1
            print(f"{path.name}: {b}")
    print(f"{n} written, {out} left out, {problems} problems")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
