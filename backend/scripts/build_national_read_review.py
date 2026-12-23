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


def build(published, pages, sha256):
    result = bb.parse_blue_book(bb._represent_clipped_titles(pages, sha256), "")
    if result.missing_paragraphs or result.skipped_votes or result.rejected_cid:
        raise SystemExit("the report was not read to its end")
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
