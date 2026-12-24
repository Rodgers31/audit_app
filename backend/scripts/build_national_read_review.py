"""Write the review that lets the seeding job replace the old national reading.

    python scripts/build_national_read_review.py PUBLISHED.json REPORT.pdf

PUBLISHED.json is the site's published findings (GET /api/v1/audit/findings,
every page); REPORT.pdf is the 2024/25 national report. Reads only those two.
"""
import json
import re
import sys
from pathlib import Path
from types import SimpleNamespace

if not __package__:  # run as a file, not loaded by a test
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from seeding.extractors import oag_blue_book as bb  # noqa: E402
from seeding.extractors import reviewed_proposals as rp  # noqa: E402
from seeding.pdf_artifact import file_identity  # noqa: E402

REFERENCE = re.compile(r"OAG-BB-2024/2025-V(\d+)-P(\d+)$")


def old_digests(published):
    out = []
    for row in published:
        match = REFERENCE.match(row.get("external_reference") or "")
        if match:
            payload = {"vote": match[1], "paragraph_no": match[2],
                       "finding_text": row["finding_text"],
                       "pdf_page": row["page_ref"].removeprefix("p.")}
            out.append(rp.row_digest({"payload": payload}, rp.OLD_FIELDS))
    return sorted(out)


def _squeezed(text):
    return re.sub(r"\s", "", text)


def _is_heading(line):
    printed = bb._PRINTED_HEADINGS.get(_squeezed(line), line)
    return bool(
        bb._HEADING_RE.match(printed) or bb._OPINION_RE.match(printed) or bb._APPENDIX_RE.match(printed)
        or (not re.search("[a-z]", re.sub(r"\bNOs\b", "", line)) and re.search("[A-Z]{3}", line)
            and not bb._CAPITALS_TABLE_ROW_RE.match(line)))


def wrong_ends(pages, result):
    """Paragraphs whose text stops early or runs on, compared with the raw lines.

    It does not follow the reader's own steps. It finds where each paragraph
    starts, takes the printed lines up to the next one, and asks two things.
    Is every line in the text, in order, until a heading? Is no heading in it?
    """
    lines = []
    for page in pages:
        printed = page.text.split("\n")
        if printed and printed[-1].strip().isdigit():
            printed = printed[:-1]
        lines += [(page.page_number, line.strip()) for line in printed
                  if line.strip() and not bb._STRAY_MARKS_RE.match(line.strip())]
    on_page = {}
    for i, (number, _line) in enumerate(lines):
        on_page.setdefault(number, []).append(i)
    placed = []
    for f in (*result.findings, *result.clean_statements, *result.prior_year_notes, *result.statements):
        opening = re.compile(rf"^{' *'.join(str(f.paragraph_no))}\s*\.")
        # Two paragraphs share a number and a page, so the title counts too.
        start = next(i for i in on_page[f.pdf_page] if opening.match(lines[i][1])
                     and _squeezed(lines[i][1]).endswith(_squeezed(f.title)))
        placed.append((start, f))
    placed.sort(key=lambda pair: pair[0])
    ends = [start for start, _f in placed[1:]] + [len(lines)]
    wrong = []
    for (start, f), end in zip(placed, ends):
        text, read = _squeezed(f.finding_text), len(_squeezed(f.title))
        after = None
        for _page, line in lines[start + 1:end]:
            if text.startswith(_squeezed(line), read) and not (
                    bb._PRINTED_HEADINGS.get(_squeezed(line))):
                read += len(_squeezed(line))
            else:
                after = line
                break
        if read != len(text) or (after is not None and not _is_heading(after)):
            wrong.append((f.pdf_page, f.paragraph_no, after))
    return wrong


def build(published, pages, sha256):
    pages = bb._represent_clipped_titles(pages, sha256)
    result = bb.parse_blue_book(pages, "")
    if result.missing_paragraphs or result.skipped_votes or result.rejected_cid:
        raise SystemExit("the report was not read to its end")
    wrong = wrong_ends(pages, result)
    if wrong:
        raise SystemExit(f"{len(wrong)} texts stop early or run on: {wrong[:5]}")
    rows = [SimpleNamespace(page_number=f.pdf_page, confidence=0.9,
                            extracted_json=bb.finding_to_extracted_json(f, "2024/2025"))
            for f in result.findings]
    old = old_digests(published)
    return {
        "source_sha256": sha256,
        "reason": (
            f"The first reading stopped at paragraph 999 of {result.paragraph_numbers[-1]}."
            f" It is replaced by all {len(rows)} findings in the report; the {len(old)}"
            " published rows it can touch are listed by the digest of their words."
        ),
        "candidate_count": len(rows),
        "candidate_sha256": rp.candidate_digest(rows),
        "reviewed_old_rows": old,
    }


if __name__ == "__main__":
    published = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    if isinstance(published, dict):
        published = next(v for v in published.values() if isinstance(v, list))
    pdf = Path(sys.argv[2])
    manifest = build(published, bb.read_pages(pdf), file_identity(pdf)["sha256"])
    out = Path(rp.__file__).parent / "reviews" / (rp.NATIONAL_FULL_READ + ".json")
    out.write_text(json.dumps(manifest, indent=1) + "\n", encoding="utf-8")
    print(manifest["reason"])
