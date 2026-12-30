"""Split a national audit report into the accounts it audits.

One vote's section holds several audited accounts: the State Department, its
revenue statements, and each lender- or donor-funded project. Each account has
its own title in capitals, its own "REPORT ON THE FINANCIAL STATEMENTS" and its
own opinion. Paragraph numbers run on from 1 to the end of the book, so the
range of numbers inside an account says which findings belong to it.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Dict, List, Optional, Sequence, Set, Tuple

from .oag_blue_book import (
    find_offset, parse_blue_book, parse_toc, prior_year_issues,
)
from .oag_verdicts import (
    ListedVerdict, VerdictListError, count_verdicts, parse_national_verdicts, verdict_code,
)

#: Matched with every space removed: the PDF prints "R EPORT ON" and
#: "FINANCIAL STATEM ENT S" in places.
_START = re.compile(
    r"^REPORTON(?:THE)?(?:AUDITOF)?(?:THE)?(?:FINAN?CIAL|REVENUE)", re.IGNORECASE
)
_REPORT_HEADING = re.compile(r"^REPORTON(?!.*PROJECT)")
_OPINION = re.compile(
    r"^(?:\d+\.)?(?:Basisfor)?(Unmodified|Unqualified|Qualified|Adverse|Disclaimer)"
    r"(?:of)?(?:Opinion)?$",
    re.IGNORECASE,
)
_PARAGRAPH = re.compile(r"^(\d(?: ?\d){0,3})\s*\.\s*(?=\S)")
#: Stricter than _PARAGRAPH: "1035.01.G - COUNTY GOVERNMENT" is a loan number.
_NUMBERED_LINE = re.compile(r"^\d(?: ?\d){0,3}\s*\.\s+\S")
_APPENDICES = re.compile(r"^APPENDICES\b")


@dataclass(frozen=True)
class AccountChapter:
    vote: str
    title: str
    #: What the chapter's own heading says, or None when it prints no opinion.
    verdict: Optional[str]
    pdf_page: int
    first_paragraph: Optional[int]
    last_paragraph: Optional[int]


def _tight(line: str) -> str:
    return re.sub(r"\s+", "", line)


def _in_capitals(line: str) -> bool:
    """A title line. "AfDB LOAN NO." and "CREDIT NOs." keep a few small letters."""
    letters = [c for c in line if c.isalpha()]
    if not letters:
        return True  # "05 527", the tail of a loan number
    return sum(c.isupper() for c in letters) / len(letters) >= 0.8


def _report_lines(pages: Sequence) -> List[Tuple[str, int, str]]:
    toc, offset = parse_toc(pages), find_offset(pages)
    out: List[Tuple[str, int, str]] = []
    for i, (vote, _title, start) in enumerate(toc):
        end = toc[i + 1][2] - 1 if i + 1 < len(toc) else len(pages) - offset
        for printed in range(start, end + 1):
            index = offset + printed - 1
            if index >= len(pages):
                return out
            lines = [line.strip() for line in pages[index].text.split("\n")]
            lines = [line for line in lines if line]
            if lines and lines[-1].isdigit():
                lines.pop()  # the page number
            if any(_APPENDICES.match(line) for line in lines[:3]):
                return out
            out += [(str(vote), pages[index].page_number, line) for line in lines]
    return out


def parse_account_chapters(pages: Sequence) -> List[AccountChapter]:
    lines = _report_lines(pages)
    starts: List[Tuple[int, str]] = []
    for i, (vote, _page, line) in enumerate(lines):
        opens = bool(_START.match(_tight(line))) and _in_capitals(line)
        if not opens and not _OPINION.match(_tight(line)):
            continue
        title: List[str] = []
        j = i - 1
        while j >= 0 and lines[j][0] == vote:
            above = lines[j][2]
            if not _in_capitals(above) or _NUMBERED_LINE.match(above):
                break
            if any(c.isalnum() for c in above):
                title.insert(0, above)
            j -= 1
        # Two accounts go straight from their title to their opinion, with no
        # "REPORT ON THE FINANCIAL STATEMENTS" line between them.
        if not opens and (not title or any(_REPORT_HEADING.match(_tight(t)) for t in title)):
            continue
        starts.append((i, " ".join(" ".join(title).split())))

    # Which paragraph numbers fall inside each account.
    begins = [i for i, _ in starts] + [len(lines)]
    ranges: List[List[int]] = [[] for _ in starts]
    expected, chapter = 1, -1
    for i, (_vote, _page, line) in enumerate(lines):
        while chapter + 1 < len(starts) and i >= begins[chapter + 1]:
            chapter += 1
        match = _PARAGRAPH.match(line)
        if match and int(match.group(1).replace(" ", "")) == expected:
            if chapter >= 0:
                ranges[chapter].append(expected)
            expected += 1

    out = []
    for n, (i, title) in enumerate(starts):
        verdict = None
        for _vote, _page, line in lines[i : i + 7]:
            match = _OPINION.match(_tight(line))
            if match:
                verdict = verdict_code(match.group(1))
                break
        numbers = ranges[n]
        out.append(
            AccountChapter(
                vote=lines[i][0], title=title, verdict=verdict, pdf_page=lines[i][1],
                first_paragraph=numbers[0] if numbers else None,
                last_paragraph=numbers[-1] if numbers else None,
            )
        )
    return out


# ── one account, one listed verdict ─────────────────────────────────
#: Words nearly every project title shares. They say little about which it is.
_COMMON = frozenset(
    "THE OF AND FOR NO NOS PROJECT PROJECTS GRANT CREDIT NUMBER IDA LOAN STATE DEPARTMENT "
    "KENYA NATIONAL VOTE IN KE TO DONOR FUNDED IMPLEMENTED BY AGENCIES AGENCY UNDER OTHER".split()
)


def plain_name(name: str) -> str:
    """The listed name without the PDF's drop-cap space or its drafting note."""
    name = re.sub(r"^([A-Z]) (?=[a-z])", r"\1", " ".join(name.split()))
    return re.sub(r"\s*-\s*TO CONFIRM PARENT MINISTRY\b", "", name)


def _words(name: str) -> Set[str]:
    return set(re.findall(r"[A-Z0-9]+", plain_name(name).upper()))


def _weight(words: Set[str]) -> float:
    return sum(0.1 if word in _COMMON else 1.0 for word in words)


def _best_pairs(scores: List[List[float]]) -> Dict[int, int]:
    """The one-to-one pairing with the highest total score (Hungarian method)."""
    rows, columns = len(scores), len(scores[0])
    infinity = float("inf")
    u, v = [0.0] * (rows + 1), [0.0] * (columns + 1)
    owner, way = [0] * (columns + 1), [0] * (columns + 1)
    for i in range(1, rows + 1):
        owner[0], j0 = i, 0
        least, used = [infinity] * (columns + 1), [False] * (columns + 1)
        while True:
            used[j0] = True
            i0, delta, j1 = owner[j0], infinity, 0
            for j in range(1, columns + 1):
                if used[j]:
                    continue
                cost = -scores[i0 - 1][j - 1] - u[i0] - v[j]
                if cost < least[j]:
                    least[j], way[j] = cost, j0
                if least[j] < delta:
                    delta, j1 = least[j], j
            for j in range(columns + 1):
                if used[j]:
                    u[owner[j]] += delta
                    v[j] -= delta
                else:
                    least[j] -= delta
            j0 = j1
            if owner[j0] == 0:
                break
        while j0:
            j1 = way[j0]
            owner[j0] = owner[j1]
            j0 = j1
    return {owner[j] - 1: j - 1 for j in range(1, columns + 1) if owner[j]}


def match_accounts(
    chapters: Sequence[AccountChapter], listed: Sequence[ListedVerdict]
) -> List[Tuple[AccountChapter, ListedVerdict]]:
    """Pair every account in the body with its row in Appendices A to D.

    Refused unless the two have the same number of accounts and every pair
    shares most of its distinctive words. The published verdict is the list's.
    """
    if len(chapters) != len(listed):
        raise VerdictListError(
            f"the report's body has {len(chapters)} accounts and its lists have {len(listed)}"
        )
    left = [_words(c.title) for c in chapters]
    right = [_words(row.name) for row in listed]
    scores = []
    for words, chapter in zip(left, chapters):
        line = []
        for other, row in zip(right, listed):
            shared = _weight(words & other)
            a, b = _weight(words) or 1.0, _weight(other) or 1.0
            agree = 0.15 if chapter.verdict == row.verdict else 0.0
            line.append(0.6 * shared / min(a, b) + 0.8 * shared / (a + b) + agree)
        scores.append(line)
    pairs = _best_pairs(scores)
    weak = [chapters[i].title[:80] for i, j in pairs.items() if scores[i][j] < 0.6]
    if weak:
        raise VerdictListError(f"accounts with no convincing match in the lists: {weak[:5]}")
    return [(chapters[i], listed[pairs[i]]) for i in range(len(chapters))]


# ── last year's issue, raised again ─────────────────────────────────
_FILLER = frozenset(
    "the of and for in to a an on by with from under its at is was not lack failure "
    "non compliance during over".split()
)


def _stem(word: str) -> str:
    for ending in ("ation", "ments", "ment", "ings", "ing", "ies", "ed", "es", "s", "y", "e"):
        if word.endswith(ending) and len(word) - len(ending) >= 4:
            return word[: -len(ending)]
    return word


def _stems(title: str) -> Set[str]:
    return {_stem(w) for w in re.findall(r"[a-z0-9]+", (title or "").lower()) if w not in _FILLER}


def same_issue(one: str, other: str) -> bool:
    """Do two headings name the same problem? Unsure is False."""
    a, b = _stems(one), _stems(other)
    shared = len(a & b)
    if shared < 2:
        return False
    return shared == min(len(a), len(b)) or shared / len(a | b) >= 0.5


def _kind(title: str) -> str:
    """``office`` (the ministry's or department's own accounts), ``project``
    (paid for by a lender or donor) or ``other`` (revenue, funds, schemes)."""
    if re.search(r"\bVOTE\b", title):
        return "office"
    if re.search(
        r"REVENUE|EXCHEQUER ACCOUNT|CONSOLIDATED FUND|STATEMENT|SCHEME|TRUSTEE|VISA FEE", title
    ) and not re.search(r"PROJECT|CREDIT", title):
        return "other"
    return "project"


def build_national_accounts(pages: Sequence, source_url: str, group_of: Dict[str, str]) -> dict:
    """Every audited account of one national report, ready to be stored.

    ``group_of`` maps a vote number to its ministry group.
    """
    listed = parse_national_verdicts(pages)
    pairs = match_accounts(parse_account_chapters(pages), listed)
    report = parse_blue_book(pages, source_url)
    if report.missing_paragraphs or report.skipped_votes:
        raise VerdictListError("the report was not read whole; no accounts built")
    offices = {str(code): name for code, name, _page in parse_toc(pages)}
    notes = {f.paragraph_no: f for f in report.prior_year_notes}
    seen: Dict[str, int] = {}
    accounts = []
    for chapter, row in pairs:
        numbers = range(chapter.first_paragraph, chapter.last_paragraph + 1)
        titles = [f.title for f in report.findings if f.paragraph_no in numbers]
        kind = _kind(chapter.title)
        seen[chapter.vote] = seen.get(chapter.vote, 0) + 1
        account = {
            "id": chapter.vote if kind == "office" else f"{chapter.vote}-{seen[chapter.vote]}",
            "vote": chapter.vote,
            "group": group_of[chapter.vote],
            "kind": kind,
            "name": offices[chapter.vote] if kind == "office" else plain_name(row.name),
            "verdict": row.verdict,
            "list_page": row.pdf_page,
            "page": chapter.pdf_page,
            "first_paragraph": chapter.first_paragraph,
            "last_paragraph": chapter.last_paragraph,
            "earlier": [],
        }
        if chapter.verdict != row.verdict:
            # The report disagrees with itself, or prints no opinion there.
            account["chapter_says"] = chapter.verdict
        for number in numbers:
            note = notes.get(number)
            if note is None:
                continue
            account["earlier"].append({
                "paragraph": number,
                "page": note.pdf_page,
                "text": " ".join(note.finding_text.split()),
                "issues": [
                    {**issue, "raised_again": any(same_issue(issue["title"], t) for t in titles) or None}
                    for issue in prior_year_issues(note.finding_text)
                ],
            })
        accounts.append(account)
    if len({a["id"] for a in accounts}) != len(accounts):
        raise VerdictListError("two accounts share an id")
    return {
        "counts": count_verdicts(listed),
        "list_pages": [min(r.pdf_page for r in listed), max(r.pdf_page for r in listed)],
        "last_paragraph": report.paragraph_numbers[-1],
        "findings": len(report.findings),
        "accounts": accounts,
    }


__all__ = [
    "AccountChapter", "build_national_accounts", "match_accounts", "parse_account_chapters",
    "plain_name", "same_issue",
]
